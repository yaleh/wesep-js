#!/usr/bin/env python3
"""Third-party license audit checker for wesep-js.

The audit record is ``docs/LICENSE-AUDIT.md``.  The original license/terms
texts live in ``third_party/licenses/`` and their SHA-256 values are recorded
in the audit document.  This tool has three modes:

    --report PATH   write the audit document (and print every component,
                    license and original-text path)
    --verify        re-hash the original texts and compare with the record
    --gate          --verify plus a release gate: fail if any component's
                    license is not confirmed

Only the Python standard library is used, so the checker runs in any checkout
without extra dependencies.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

SCHEMA = "license-audit/v1"
REVIEW_DATE = "2026-12-22"

# The component manifest is the single source of truth for the audit.  Each
# component pins the upstream revision/artifact, the license conclusion, and
# the original text(s) that back that conclusion.  Text files are stored in the
# repository so that --verify never needs network access.
COMPONENTS: List[Dict[str, Any]] = [
    {
        "key": "wesep",
        "name": "WeSep",
        "version": "wesep_2024 @ 4c899c49c300a83f9cfd0d06a4acde7894abae0c",
        "license": "Apache-2.0",
        "status": "confirmed",
        "source_url": "https://github.com/wenet-e2e/wesep/tree/wesep_2024",
        "notes": (
            "固定 revision 4c899c49c300a83f9cfd0d06a4acde7894abae0c（wesep_2024 分支）。"
            "该 revision 的树内没有 LICENSE 文件"
            "（git ls-tree -r --name-only 4c899c49c300a83f9cfd0d06a4acde7894abae0c | "
            "grep -iE 'licen|notice' 无输出）；原文取自同一仓库默认分支 master 的 LICENSE"
            "（commit f628dfb5cc7b3839bb0e7502fde51d23d9d2dd25），为 Apache-2.0。"
            "npm 包不包含 WeSep 源码或权重，此 revision 与默认分支的差异不构成代码再分发阻塞；"
            "升级 revision 时须重新核对。"
        ),
        "texts": [
            {
                "path": "third_party/licenses/wesep-LICENSE.txt",
                "url": (
                    "https://raw.githubusercontent.com/wenet-e2e/wesep/"
                    "f628dfb5cc7b3839bb0e7502fde51d23d9d2dd25/LICENSE"
                ),
                "role": "Apache License 2.0 原文（WeSep 仓库默认分支 master）",
            }
        ],
    },
    {
        "key": "ecapa-tdnn",
        "name": "ECAPA-TDNN speaker encoder (WeSpeaker)",
        "version": "wenet-e2e/wespeaker @ 58071902625ae6b072befda2932a38e9b38d5f26",
        "license": "Apache-2.0",
        "status": "confirmed",
        "source_url": (
            "https://github.com/wenet-e2e/wespeaker/tree/"
            "58071902625ae6b072befda2932a38e9b38d5f26"
        ),
        "notes": (
            "ECAPA-TDNN 实现位于 wespeaker/models/ecapa_tdnn.py，文件头显式声明 Apache-2.0。"
            "该文件注明 adapted from https://github.com/lawlict/ECAPA-TDNN；"
            "后者的 master/main 均无 LICENSE（404，克隆后仅有 ecapa_tdnn.py 与 README.md），"
            "作为来源缺口记录，但固定依赖 WeSpeaker 的许可原文明确。"
            "WeSpeaker docs/pretrained.md 声明预训练模型跟随其数据集许可；"
            "本任务使用的 voxceleb_ECAPA512 预训练权重因此与 VoxCeleb 数据集条款相关，"
            "其原文与未决点记录在 VoxCeleb1 checkpoint 组件。"
        ),
        "texts": [
            {
                "path": "third_party/licenses/wespeaker-LICENSE.txt",
                "url": (
                    "https://raw.githubusercontent.com/wenet-e2e/wespeaker/"
                    "58071902625ae6b072befda2932a38e9b38d5f26/LICENSE"
                ),
                "role": "Apache License 2.0 原文（WeSpeaker 固定 revision）",
            }
        ],
    },
    {
        "key": "voxceleb1-checkpoint",
        "name": "VoxCeleb1 checkpoint (WeSep bsrnn_ecapa_vox1)",
        "version": (
            "bsrnn_ecapa_vox1.tar.gz（ModelScope dataset revision "
            "b77ec86561b647a08717d4c27c9e0c971d694252）；"
            "avg_model.pt sha256="
            "3d0502171eab31b7cf25835f35d1969b415bb95f2ac52e2c5e2a743ebd8f90e5；"
            "config.yaml sha256="
            "3bd99d6029a837f9db4a6e57e2cd7bf2f9af226dc3be95ae9862d34af628530d"
        ),
        "license": (
            "Unconfirmed — 数据集卡仅声明 'Apache License 2.0'，归档内无 LICENSE 原文；"
            "上游 VoxCeleb1 条款：KAIST 镜像为研究用途 CC BY 4.0，"
            "VGG 官方页仅 metadata CC BY-SA 4.0 且音频已下架"
        ),
        "status": "unconfirmed",
        "blocker": (
            "出版方仅在 ModelScope 数据集卡 frontmatter 声明 license: Apache License 2.0，"
            "数据集与 checkpoint 归档内均无 LICENSE 原文；上游 VoxCeleb1 仅在研究/署名条件下"
            "提供（两处官方表述不一致），且 VGG 页面已下架音频。权重再分发许可需人/法务裁定；"
            "在裁定前按任务 DoD 阻止 B6 发布。"
        ),
        "source_url": "https://www.modelscope.cn/datasets/wenet/wesep_pretrained_models",
        "notes": (
            "checkpoint 由 WeSep 2024 CLI 从 ModelScope 数据集 "
            "wenet/wesep_pretrained_models 下载（见 wesep/cli/hub.py 的 Hub.ModelURLs）；"
            "归档 tar 仅含 ./avg_model.pt 与 ./config.yaml，无 LICENSE；"
            "config.yaml 显示训练数据为 train-vox1、"
            "spk_model_init=./wespeaker_models/voxceleb_ECAPA512/avg_model.pt。"
            "数据集卡 README 的 license 声明仅作为发布方声明记录，不当作原文；"
            "ModelScope 数据集文件列表只有 .gitattributes、README.md、bsrnn_ecapa_vox1.tar.gz。"
            "npm 包只含加载与校验代码、不含权重；但本任务 DoD 要求任一组件许可无法确认时"
            "阻止 B6 发布。"
        ),
        "texts": [
            {
                "path": "third_party/licenses/voxceleb1-checkpoint-modelscope-README.md",
                "url": (
                    "https://www.modelscope.cn/datasets/wenet/"
                    "wesep_pretrained_models/resolve/master/README.md"
                ),
                "role": "checkpoint 发布方数据集卡（license 声明，非许可证原文）",
            },
            {
                "path": "third_party/licenses/voxceleb1-dataset-terms.txt",
                "url": "https://www.robots.ox.ac.uk/~vgg/data/voxceleb/vox1.html",
                "role": "上游 VoxCeleb1 terms / license 原文快照（VGG + KAIST）",
            },
        ],
    },
]

JSON_BEGIN = "<!-- license-audit-json:begin -->"
JSON_END = "<!-- license-audit-json:end -->"


def repo_root_from_script() -> Path:
    """Return the repository root derived from this file's location."""
    # tools/export/license_check.py -> tools/export -> tools -> repo root
    return Path(__file__).resolve().parents[2]


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def component_records(
    root: Path, components: Iterable[Dict[str, Any]] = COMPONENTS
) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Build the report records, hashing every original text."""
    records: List[Dict[str, Any]] = []
    errors: List[str] = []
    for component in components:
        record: Dict[str, Any] = {
            key: component[key]
            for key in ("key", "name", "version", "license", "status", "source_url", "notes")
        }
        if component.get("blocker"):
            record["blocker"] = component["blocker"]
        record["texts"] = []
        for text in component["texts"]:
            path = root / text["path"]
            if not path.is_file():
                errors.append(
                    "missing original text for {}: {}".format(component["key"], text["path"])
                )
                continue
            record["texts"].append(
                {
                    "path": text["path"],
                    "url": text["url"],
                    "role": text["role"],
                    "sha256": sha256_file(path),
                }
            )
        records.append(record)
    return records, errors


def _table_cell(value: Any) -> str:
    return str(value).replace("|", "\\|").replace("\n", " ")


def render_report(records: List[Dict[str, Any]]) -> str:
    """Render the deterministic audit document."""
    blockers = [record for record in records if record["status"] != "confirmed"]
    lines: List[str] = []
    lines.append("# 第三方许可审计（WeSep / ECAPA / VoxCeleb1）")
    lines.append("")
    lines.append("- 状态: 已完成逐项核实（含 {} 项发布阻塞）".format(len(blockers)))
    lines.append("- 复核日期: {}".format(REVIEW_DATE))
    lines.append("- 审计对象: `wesep-js` 运行时库及其模型导出链的上游组件")
    lines.append(
        "- 生成方式: `python3 tools/export/license_check.py --report docs/LICENSE-AUDIT.md`"
    )
    lines.append("- 校验方式: `python3 tools/export/license_check.py --verify`")
    lines.append("- 发布门: `python3 tools/export/license_check.py --gate`")
    lines.append("")
    lines.append("## 范围与方法")
    lines.append("")
    lines.append(
        "逐项取得 WeSep 源码、ECAPA speaker encoder 上游、VoxCeleb1 checkpoint 的"
        "许可证/条款原文，保存于 `third_party/licenses/`，并记录原文 URL、原文 SHA-256、"
        "复核日期与结论。"
    )
    lines.append("")
    lines.append(
        "- **不默认继承**：WeSep、WeSpeaker/ECAPA、VoxCeleb1 checkpoint 分别核实；"
        "ECAPA 的许可不继承 WeSep；checkpoint 的许可不继承 WeSep 仓库的 Apache-2.0。"
    )
    lines.append(
        "- **不以模型卡口述代替原文**：ModelScope 数据集卡 frontmatter 的 "
        "`license: Apache License 2.0` 仅作为发布方声明记录，归档内没有 LICENSE 原文，"
        "因此该组件判 `unconfirmed`。"
    )
    lines.append("- **原文取得日期**: {}。".format(REVIEW_DATE))
    lines.append("")
    lines.append("原文取得与缺口证据：")
    lines.append("")
    lines.append(
        "- WeSep 固定 revision `4c899c49c300a83f9cfd0d06a4acde7894abae0c` 树内无 LICENSE"
        "（`git ls-tree -r --name-only 4c899c49… | grep -iE 'licen|notice'` 无输出）；"
        "LICENSE 原文取自默认分支 `master` commit "
        "`f628dfb5cc7b3839bb0e7502fde51d23d9d2dd25`。"
    )
    lines.append(
        "- WeSpeaker 固定 revision `58071902625ae6b072befda2932a38e9b38d5f26` 的 LICENSE "
        "为 Apache-2.0；`wespeaker/models/ecapa_tdnn.py` 文件头亦为 Apache-2.0。"
    )
    lines.append(
        "- checkpoint 归档 `tar tzvf bsrnn_ecapa_vox1.tar.gz` 仅列出 `./avg_model.pt` 与 "
        "`./config.yaml`；ModelScope 数据集文件列表仅 `.gitattributes`、`README.md`、"
        "`bsrnn_ecapa_vox1.tar.gz`，没有 LICENSE 文件。"
    )
    lines.append(
        "- VoxCeleb1 条款存在两个上游表述：VGG 官方页仅 metadata CC BY-SA 4.0 且音频下架；"
        "KAIST 镜像称研究用途 CC BY 4.0。两者均未授予 checkpoint 权重的再分发许可。"
    )
    lines.append("")
    lines.append("## 组件总表")
    lines.append("")
    lines.append("| 组件 | 版本 / revision | 许可证 | 原文路径 | 原文 SHA-256 | 状态 |")
    lines.append("| --- | --- | --- | --- | --- | --- |")
    for record in records:
        paths = "<br>".join("`{}`".format(text["path"]) for text in record["texts"])
        hashes = "<br>".join("`{}`".format(text["sha256"]) for text in record["texts"])
        status = record["status"]
        if status != "confirmed":
            status = "**{} (BLOCKED)**".format(status)
        lines.append(
            "| {} | {} | {} | {} | {} | {} |".format(
                _table_cell(record["name"]),
                _table_cell(record["version"]),
                _table_cell(record["license"]),
                paths,
                hashes,
                _table_cell(status),
            )
        )
    lines.append("")
    lines.append("## 逐项记录")
    lines.append("")
    for index, record in enumerate(records, 1):
        lines.append("### {}. {}".format(index, record["name"]))
        lines.append("")
        lines.append("- 版本 / revision: {}".format(record["version"]))
        lines.append("- 许可证: {}".format(record["license"]))
        lines.append("- 来源: {}".format(record["source_url"]))
        for text in record["texts"]:
            lines.append("- 原文 URL: {} ({})".format(text["url"], text["role"]))
            lines.append("- 原文路径: `{}`".format(text["path"]))
            lines.append("- 原文 SHA-256: `{}`".format(text["sha256"]))
        lines.append("- 复核日期: {}".format(REVIEW_DATE))
        lines.append("- 状态: `{}`".format(record["status"]))
        lines.append("- 备注: {}".format(record["notes"]))
        if record.get("blocker"):
            lines.append("- 阻塞: {}".format(record["blocker"]))
        lines.append("")
    lines.append("## 发布门")
    lines.append("")
    if blockers:
        lines.append("`release_blocked: true`")
        lines.append("")
        lines.append("阻塞项：")
        lines.append("")
        for record in blockers:
            lines.append(
                "- `{}`: {}".format(record["key"], record.get("blocker", record["license"]))
            )
        lines.append("")
        lines.append(
            "按任务 DoD，B6 必须保持 `todo`/`needs-human`，不得带疑发布。"
            "npm 包只含加载与校验代码、不含权重；即使如此，B6 仍须在权重组件的许可裁定后"
            "由人授权发布。"
        )
    else:
        lines.append("`release_blocked: false`")
        lines.append("")
        lines.append("所有组件许可均已确认；B6 可按其自身 AC/DoD 继续。")
    lines.append("")
    lines.append("## 复核命令与可复现性")
    lines.append("")
    lines.append("```sh")
    lines.append("python3 tools/export/license_check.py --report docs/LICENSE-AUDIT.md")
    lines.append("python3 tools/export/license_check.py --verify")
    lines.append("python3 tools/export/license_check.py --gate")
    lines.append("python3 -m pytest tools/export/tests/test_license_check.py -q")
    lines.append("```")
    lines.append("")
    lines.append(
        "`--verify` 只读取仓库内的原文快照并重算 SHA-256，不联网；"
        "原文路径均为仓库相对路径，可在任意 checkout/worktree 复核。"
    )
    lines.append("")
    lines.append("## 审计记录（机器可读）")
    lines.append("")
    lines.append(JSON_BEGIN)
    lines.append("```json")
    lines.append(
        json.dumps(_payload(records, blockers), ensure_ascii=False, indent=2, sort_keys=True)
    )
    lines.append("```")
    lines.append(JSON_END)
    lines.append("")
    return "\n".join(lines)


def _payload(
    records: List[Dict[str, Any]], blockers: List[Dict[str, Any]]
) -> Dict[str, Any]:
    return {
        "schema": SCHEMA,
        "review_date": REVIEW_DATE,
        "components": [
            {
                "key": record["key"],
                "name": record["name"],
                "version": record["version"],
                "license": record["license"],
                "status": record["status"],
                "source_url": record["source_url"],
                "notes": record["notes"],
                "blocker": record.get("blocker"),
                "texts": [
                    {
                        "path": text["path"],
                        "url": text["url"],
                        "role": text["role"],
                        "sha256": text["sha256"],
                    }
                    for text in record["texts"]
                ],
            }
            for record in records
        ],
        "release_gate": {
            "blocked": bool(blockers),
            "blockers": [
                "{}: {}".format(record["key"], record.get("blocker", record["license"]))
                for record in blockers
            ],
        },
    }


def extract_payload(document: str) -> Dict[str, Any]:
    start = document.find(JSON_BEGIN)
    end = document.find(JSON_END)
    if start < 0 or end <= start:
        raise ValueError("report does not contain the machine-readable audit block")
    block = document[start + len(JSON_BEGIN) : end].strip()
    if block.startswith("```"):
        first_newline = block.find("\n")
        block = block[first_newline + 1 :] if first_newline >= 0 else ""
    if block.rstrip().endswith("```"):
        block = block.rstrip()[: -len("```")].rstrip()
    return json.loads(block)


def write_report(
    root: Path,
    report_path: Path,
    components: Iterable[Dict[str, Any]] = COMPONENTS,
) -> int:
    records, errors = component_records(root, components)
    if errors:
        for error in errors:
            print("license-audit-report: FAIL — {}".format(error), file=sys.stderr)
        return 1
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(render_report(records), encoding="utf-8")
    print(
        "license-audit-report: wrote {} ({} components)".format(
            report_path, len(records)
        )
    )
    for record in records:
        print(
            "component={} name={} license={} status={}".format(
                record["key"], record["name"], record["license"], record["status"]
            )
        )
        for text in record["texts"]:
            print(
                "  original_text={} sha256={}".format(text["path"], text["sha256"])
            )
    for record in records:
        if record["status"] != "confirmed":
            print(
                "release_blocker={} reason={}".format(
                    record["key"], record.get("blocker", record["license"])
                )
            )
    return 0


def verify(
    root: Path,
    report_path: Path,
    components: Iterable[Dict[str, Any]] = COMPONENTS,
) -> int:
    components = list(components)
    if not report_path.is_file():
        print(
            "license-audit-verify: FAIL — report not found: {}".format(report_path),
            file=sys.stderr,
        )
        return 1
    try:
        payload = extract_payload(report_path.read_text(encoding="utf-8"))
    except (ValueError, json.JSONDecodeError) as exc:
        print("license-audit-verify: FAIL — {}".format(exc), file=sys.stderr)
        return 1
    if payload.get("schema") != SCHEMA:
        print(
            "license-audit-verify: FAIL — unexpected schema: {!r}".format(
                payload.get("schema")
            ),
            file=sys.stderr,
        )
        return 1

    reported = {
        component.get("key"): component
        for component in payload.get("components", [])
        if isinstance(component, dict)
    }
    errors: List[str] = []
    for component in components:
        key = component["key"]
        record = reported.get(key)
        if record is None:
            errors.append("{}: missing from report".format(key))
            continue
        expected_texts = {text["path"]: text for text in component["texts"]}
        actual_texts = {
            text.get("path"): text
            for text in record.get("texts", [])
            if isinstance(text, dict)
        }
        if set(expected_texts) != set(actual_texts):
            errors.append(
                "{}: text set drift: report={} manifest={}".format(
                    key, sorted(actual_texts), sorted(expected_texts)
                )
            )
            continue
        for path in expected_texts:
            file_path = root / path
            if not file_path.is_file():
                errors.append("{}: missing file {}".format(key, path))
                continue
            actual = sha256_file(file_path)
            recorded = actual_texts[path].get("sha256")
            if actual != recorded:
                errors.append(
                    "{}: SHA-256 mismatch for {}: recorded={} actual={}".format(
                        key, path, recorded, actual
                    )
                )
    if errors:
        for error in errors:
            print("license-audit-verify: FAIL — {}".format(error), file=sys.stderr)
        return 1
    print("license-audit-verify: OK ({} components)".format(len(components)))
    return 0


def _valid_human_signoff(root: Path) -> Tuple[bool, str]:
    """Accept a recorded owner risk-acceptance without changing audit status.

    The signoff is a release authorization, not evidence that the upstream
    VoxCeleb1 checkpoint license has become confirmed. The component remains
    ``unconfirmed`` in the generated audit report.
    """
    path = root / "evidence" / "license-signoff.json"
    if not path.is_file():
        return False, "evidence/license-signoff.json is missing"
    try:
        record = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return False, "cannot read evidence/license-signoff.json: {}".format(exc)
    if not isinstance(record, dict):
        return False, "signoff record must be a JSON object"
    required = ("signer", "scope", "decision", "licenseText", "signedAt")
    missing = [key for key in required if not isinstance(record.get(key), str) or not record[key].strip()]
    if missing:
        return False, "signoff fields missing/empty: {}".format(", ".join(missing))
    if record.get("decision") != "approved":
        return False, "signoff decision is not approved"
    if record.get("residualRisksAccepted") is not True:
        return False, "residualRisksAccepted must be true"
    if not isinstance(record.get("residualRisks"), list) or not record["residualRisks"]:
        return False, "residualRisks must list the accepted unresolved risks"
    if not isinstance(record.get("auditCommit"), str) or not re.fullmatch(r"[0-9a-f]{40}", record["auditCommit"]):
        return False, "auditCommit must be a 40-character lowercase commit id"
    expected_audit_sha = record.get("auditSha256")
    if not isinstance(expected_audit_sha, str) or not re.fullmatch(r"[0-9a-f]{64}", expected_audit_sha):
        return False, "auditSha256 must be a 64-character lowercase SHA-256"
    audit_path = root / "docs" / "LICENSE-AUDIT.md"
    if not audit_path.is_file() or sha256_file(audit_path) != expected_audit_sha:
        return False, "auditSha256 does not match docs/LICENSE-AUDIT.md"
    if record.get("voxCelebStatus") != "unconfirmed":
        return False, "voxCelebStatus must remain unconfirmed"
    return True, "approved by {} on {} (VoxCeleb1 remains unconfirmed; risk accepted)".format(
        record["signer"], record["signedAt"]
    )


def release_gate(
    root: Path,
    report_path: Path,
    components: Iterable[Dict[str, Any]] = COMPONENTS,
) -> int:
    components = list(components)
    result = verify(root, report_path, components)
    if result != 0:
        return result
    blockers = [component for component in components if component["status"] != "confirmed"]
    if blockers:
        signed_off, reason = _valid_human_signoff(root)
        if not signed_off:
            print("license-audit-gate: BLOCKED ({} component(s) unconfirmed)".format(len(blockers)))
            for component in blockers:
                print(
                    "  {}: {}".format(
                        component["key"], component.get("blocker", component["license"])
                    )
                )
            print("  human signoff: {}".format(reason))
            return 1
        print(
            "license-audit-gate: OK by explicit human risk acceptance; {} component(s) remain unconfirmed".format(
                len(blockers)
            )
        )
        print("  {}".format(reason))
        return 0
    print("license-audit-gate: OK (all components confirmed)")
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Audit and verify third-party license texts for wesep-js."
    )
    parser.add_argument(
        "--root",
        default=None,
        help="repository root (default: derived from this script's location)",
    )
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument(
        "--report",
        metavar="PATH",
        help="write the audit document to PATH and print the component readings",
    )
    mode.add_argument(
        "--verify",
        action="store_true",
        help="re-hash the original texts and compare with the audit record",
    )
    mode.add_argument(
        "--gate",
        "--release-gate",
        dest="gate",
        action="store_true",
        help="--verify plus fail if any component license is unconfirmed",
    )
    parser.add_argument(
        "--report-path",
        default=None,
        help="report path for --verify/--gate (default: <root>/docs/LICENSE-AUDIT.md)",
    )
    args = parser.parse_args(argv)

    root = Path(args.root).resolve() if args.root else repo_root_from_script()

    if args.report:
        report_path = Path(args.report)
        if not report_path.is_absolute():
            report_path = (Path.cwd() / report_path).resolve()
        return write_report(root, report_path)

    if args.report_path:
        report_path = Path(args.report_path).resolve()
    else:
        report_path = root / "docs" / "LICENSE-AUDIT.md"

    if args.verify:
        return verify(root, report_path)
    return release_gate(root, report_path)


if __name__ == "__main__":
    sys.exit(main())
