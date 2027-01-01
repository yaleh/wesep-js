#!/usr/bin/env python3
"""Pinned official MossFormer2 graph, strict safe checkpoint loading, local CPU only.

Run from the worker cwd with python -I. Downloaded sources live separately from this
adapter; only their explicitly admitted model package is added to the import path.
No labels, source stems, natural recordings, network clients or fallback models.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
import time

os.environ['OMP_NUM_THREADS'] = '1'
os.environ['OPENBLAS_NUM_THREADS'] = '1'
os.environ['MKL_NUM_THREADS'] = '1'
os.environ['CUDA_VISIBLE_DEVICES'] = ''
sys.dont_write_bytecode = True


def read_json(path):
    return json.loads(Path(path).read_text())


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def put(path, obj):
    with open(path, 'x', opener=lambda p, flags: os.open(p, flags, 0o600)) as f:
        json.dump(obj, f, allow_nan=False)
        f.write('\n')


def save(path, array):
    data = array.astype('<f4').tobytes()
    with open(path, 'xb', opener=lambda p, flags: os.open(p, flags, 0o600)) as f:
        f.write(data)
    return hashlib.sha256(data).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    group = ap.add_mutually_exclusive_group(required=True)
    group.add_argument('--request')
    group.add_argument('--verify-embeddings')
    args = ap.parse_args()
    request = read_json(args.request or args.verify_embeddings)
    policy = request['policy']
    if policy['blockSamples'] != 32000 or policy['threshold'] != .35 or policy['selection'] != 'campp-cosine':
        raise ValueError('policy')
    registry = request['model']
    acquisition = read_json(registry['acquisition'])
    if acquisition['model']['weightSha256'] != '00a3a48bda492db1e829b85dd443f8f43a43039a3e90f1a24962ea9caf14a11a':
        raise ValueError('weight-identity')
    for f in acquisition['files']:
        if sha(Path(acquisition['root']) / f['name']) != f['sha256']:
            raise ValueError('asset-drift')
    # Bind consumed locators, not just unrelated entries in an acquisition inventory.
    admitted = {(Path(acquisition['root']) / f['name']).resolve(): f['sha256'] for f in acquisition['files']}
    checkpoint = Path(registry['checkpoint']).resolve()
    if admitted.get(checkpoint) != acquisition['model']['weightSha256'] or sha(checkpoint) != acquisition['model']['weightSha256']:
        raise ValueError('consumed-checkpoint-identity')
    source = Path(registry['sourceRoot']).resolve() / 'mossformer2_ss'
    for name in ['__init__.py', 'mossformer2.py', 'mossformer2_block.py', 'conv_module.py', 'fsmn.py', 'layer_norm.py']:
        path = (source / name).resolve()
        if path not in admitted or sha(path) != admitted[path]:
            raise ValueError('consumed-source-identity')
    dependencies = Path(registry['dependencies']).resolve()
    for path in dependencies.rglob('*'):
        if path.is_file() and path.suffix != '.pyc' and (path.resolve() not in admitted or sha(path) != admitted[path.resolve()]):
            raise ValueError('consumed-dependency-identity')
    sys.path.insert(0, str(dependencies))
    import numpy as np
    import soundfile as sf
    import sherpa_onnx as so

    if sha(request['sv']['path']) != request['sv']['sha256']:
        raise ValueError('sv-model')
    extractor = so.SpeakerEmbeddingExtractor(so.SpeakerEmbeddingExtractorConfig(
        model=request['sv']['path'], num_threads=1, provider='cpu'))

    def embedding(audio):
        if not np.isfinite(audio).all():
            raise ValueError('audio-finite')
        if np.sqrt(np.mean(audio.astype(np.float64) ** 2)) < .01:
            return None
        stream = extractor.create_stream()
        stream.accept_waveform(16000, audio)
        stream.input_finished()
        if not extractor.is_ready(stream):
            raise ValueError('embedding-not-ready')
        e = np.asarray(extractor.compute(stream), dtype=np.float64).reshape(-1)
        if len(e) != 192 or not np.isfinite(e).all() or np.linalg.norm(e) == 0:
            raise ValueError('embedding-invalid')
        return (e / np.linalg.norm(e)).tolist()

    def wav(path, expected):
        if sha(path) != expected:
            raise ValueError('input-drift')
        x, sr = sf.read(path, dtype='float32')
        if sr != 16000 or x.ndim != 1 or not np.isfinite(x).all():
            raise ValueError('audio-format')
        return x

    ref = embedding(wav(request['referencePath'], request['referenceSha256']))
    if ref is None:
        raise ValueError('reference-silent')
    dest = Path(request['privateOut'])
    if args.verify_embeddings:
        receipt = read_json(dest / 'receipt.json')
        if not np.allclose(ref, receipt['referenceEmbedding'], atol=1e-12, rtol=0):
            raise ValueError('reference-embedding')
        for i, record in enumerate(receipt['records']):
            for j, block in enumerate(record['blocks']):
                for k in range(2):
                    path = dest / f'{i}-{j}-{k}.f32'
                    if sha(path) != block['hashes'][k]:
                        raise ValueError('track-hash')
                    audio = np.fromfile(path, dtype='<f4')[:block['validSamples']].copy()
                    actual = embedding(audio)
                    stored = block['embeddings'][k]
                    if (actual is None) != (stored is None) or (actual is not None and not np.allclose(actual, stored, atol=1e-12, rtol=0)):
                        raise ValueError('track-embedding')
        print('verified actual CAM++ embeddings; no separator invoked')
        return

    import torch
    torch.set_num_threads(1)
    torch.set_num_interop_threads(1)
    # Import the small reviewed upstream package, not its broad auto-downloading pipeline.
    sys.path.insert(0, registry['sourceRoot'])
    from mossformer2_ss.mossformer2 import MossFormer
    model = MossFormer(in_channels=512, out_channels=512, num_blocks=24,
                       kernel_size=16, num_spks=2)
    state = torch.load(registry['checkpoint'], map_location='cpu', weights_only=True)['model']
    # The official published checkpoint has unwrapped keys. No partial-load/random-weight fallback.
    model.load_state_dict(state, strict=True)
    model.eval()
    del state
    receipt = {'modelId': acquisition['model']['id'], 'startedNs': str(time.time_ns()),
               'referenceEmbedding': ref, 'separationCalls': 0, 'records': [],
               'runtime': {'torch': torch.__version__, 'sherpa': so.__version__, 'threads': torch.get_num_threads(),
                           'device': 'cpu', 'strictCheckpointKeys': len(model.state_dict())}}
    with torch.inference_mode():
        for i, row in enumerate(request['records']):
            if row['id'] not in ['overlap-snr--5', 'overlap-snr-0', 'overlap-snr-5', 'overlap-snr-10']:
                raise ValueError('scope')
            x = wav(row['path'], row['sha256'])
            if len(x) != row['frames'] or len(x) != 80000:
                raise ValueError('timeline')
            started = time.perf_counter()
            result = np.zeros(len(x), dtype=np.float32)
            blocks = []
            for j, start in enumerate(range(0, len(x), 32000)):
                valid = min(32000, len(x) - start)
                block = np.zeros(32000, dtype=np.float32)
                block[:valid] = x[start:start + valid]
                outputs = model(torch.from_numpy(block[None, :]))
                receipt['separationCalls'] += 1
                if len(outputs) != 2:
                    raise ValueError('two-tracks')
                tracks = [v.detach().cpu().numpy().reshape(-1) for v in outputs]
                if any(len(v) != 32000 or not np.isfinite(v).all() for v in tracks):
                    raise ValueError('track-output')
                embeddings = [embedding(v[:valid].copy()) for v in tracks]
                cosines = [float(np.dot(e, ref)) if e is not None else -2 for e in embeddings]
                winner = 0 if cosines[0] >= cosines[1] else 1
                selected = winner if cosines[winner] > policy['threshold'] else None
                if selected is not None:
                    result[start:start + valid] = tracks[selected][:valid]
                names = [f'{i}-{j}-{k}.f32' for k in range(2)]
                hashes = [save(dest / name, v) for name, v in zip(names, tracks)]
                blocks.append({'start': start, 'validSamples': valid, 'files': names, 'hashes': hashes,
                               'embeddings': embeddings, 'selected': selected, 'selectionBasis': 'campp-cosine'})
            seconds = time.perf_counter() - started
            output_sha = save(dest / f'{i}-selected.f32', result)
            receipt['records'].append({'id': row['id'], 'inputSha256': row['sha256'], 'blocks': blocks,
                                       'outputSha256': output_sha, 'seconds': seconds})
            put(dest / f'{i}-receipt.json', receipt['records'][-1])
            print(f'pit record={i + 1}/4 seconds={seconds:.3f}', flush=True)
    receipt['finishedNs'] = str(time.time_ns())
    put(dest / 'receipt.json', receipt)


if __name__ == '__main__':
    main()
