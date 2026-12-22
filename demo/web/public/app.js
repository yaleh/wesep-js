/**
 * WeSep local demo page logic — plain ES modules, no framework, no build step.
 *
 * It only talks to the local server: `GET /api/info` for identity, then
 * `POST /api/extract` with the two files. Errors are shown verbatim from the
 * server's `{ ok: false, code, message }` body; nothing is played on failure.
 */

const modelStatus = document.querySelector('#model-status');
const modelInfo = document.querySelector('#model-info');
const form = document.querySelector('#extract-form');
const mixtureInput = document.querySelector('#mixture');
const referenceInput = document.querySelector('#reference');
const button = document.querySelector('#extract-button');
const statusLine = document.querySelector('#status');
const result = document.querySelector('#result');
const player = document.querySelector('#player');
const download = document.querySelector('#download');
const resultMeta = document.querySelector('#result-meta');
const errorBox = document.querySelector('#error');

let objectUrl = null;

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

function clearError() {
  errorBox.textContent = '';
  errorBox.hidden = true;
}

function describeModel(info) {
  if (!info || info.ok !== true) return '模型信息不可用';
  const parts = [
    `family: ${info.family}`,
    `revision: ${info.modelRevision}`,
    `sha256: ${info.modelSha256}`,
    `threads: ${info.threads} (requested ${info.requestedThreads})`,
    `runtime: ${info.runtime?.name ?? 'unknown'}@${info.runtime?.version ?? 'unknown'}`,
    `limits: reference ${info.limits?.referenceMinSeconds}–${info.limits?.referenceMaxSeconds} s, ` +
      `mixture ≤ ${info.limits?.maxInputSeconds} s`,
  ];
  return parts.join(' · ');
}

async function loadInfo() {
  try {
    const response = await fetch('/api/info', { headers: { accept: 'application/json' } });
    const body = await response.json();
    if (!response.ok || body.ok !== true) {
      throw new Error(body?.message ?? `HTTP ${response.status}`);
    }
    modelStatus.textContent = `${body.family} @ ${body.modelRevision}`;
    modelInfo.innerHTML = '';
    for (const [label, value] of [
      ['模型哈希', body.modelSha256],
      ['线程', `${body.threads}（请求 ${body.requestedThreads}）`],
      ['运行时', `${body.runtime?.name ?? 'unknown'}@${body.runtime?.version ?? 'unknown'}`],
      [
        '长度限制',
        `reference ${body.limits?.referenceMinSeconds}–${body.limits?.referenceMaxSeconds} s；` +
          `mixture ≤ ${body.limits?.maxInputSeconds} s`,
      ],
    ]) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = String(value);
      modelInfo.append(dt, dd);
    }
  } catch (error) {
    modelStatus.textContent = `读取失败：${error instanceof Error ? error.message : String(error)}`;
  }
}

async function readError(response) {
  try {
    const body = await response.json();
    const code = typeof body?.code === 'string' ? body.code : 'UNKNOWN';
    return `${code}: ${body?.message ?? `HTTP ${response.status}`}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError();
  result.hidden = true;
  player.removeAttribute('src');
  download.removeAttribute('href');
  if (objectUrl !== null) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }

  const mixture = mixtureInput.files?.[0];
  const reference = referenceInput.files?.[0];
  if (!mixture || !reference) {
    showError('请选择 mixture 与 reference 两个 WAV 文件。');
    return;
  }

  const body = new FormData();
  body.append('mixture', mixture);
  body.append('reference', reference);

  button.disabled = true;
  statusLine.textContent = '提取中…（首次推理会加载模型，稍慢）';
  const startedAt = performance.now();
  try {
    const response = await fetch('/api/extract', { method: 'POST', body });
    if (!response.ok) {
      showError(await readError(response));
      statusLine.textContent = `失败（HTTP ${response.status}）`;
      return;
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('audio/wav')) {
      showError(`服务返回了非音频内容（${contentType || '无 content-type'}），已拒绝播放。`);
      statusLine.textContent = '失败（响应不是 WAV）';
      return;
    }
    const bytes = await response.blob();
    objectUrl = URL.createObjectURL(bytes);
    player.src = objectUrl;
    download.href = objectUrl;
    download.download = 'target.wav';
    result.hidden = false;
    const elapsed = Math.round(performance.now() - startedAt);
    resultMeta.textContent =
      `${(bytes.size / 1024).toFixed(1)} KiB · ${elapsed} ms · ` +
      `model ${response.headers.get('x-wesep-model-sha256')?.slice(0, 12) ?? 'unknown'}… · ` +
      `frames ${response.headers.get('x-wesep-frames') ?? '?'}`;
    statusLine.textContent = '完成';
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
    statusLine.textContent = '失败（请求未完成）';
  } finally {
    button.disabled = false;
  }
});

loadInfo();
