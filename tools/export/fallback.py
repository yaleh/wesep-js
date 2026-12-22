#!/usr/bin/env python3
"""Export fallback ladder: full graph -> multi-graph split -> explicit pre/post.

The complete WeSep wrapper is exported to ONNX by ``export_wesep_onnx.py``.
That export relies on re-expressing the two upstream ops that ``torch.onnx``
cannot lower -- ``torch.stft``/``torch.istft`` and ``torch.fft.rfft`` (inside
``torchaudio``'s kaldi fbank) -- as elementary tensor ops.  If a future
checkpoint or torch version makes that unreliable, the export degrades along
this ladder:

    1. ``full``             one graph, the complete wrapper;
    2. ``split``            several graphs joined at explicit tensor boundaries;
    3. ``explicit-prepost``  STFT/ISTFT (or fbank) performed outside the graph,
                            the graph taking/serving real-valued boundary tensors.

If all three fail, the only numerically auditable option is to keep the Python
sidecar: the report then says ``decision: "block"`` and lists the ops that
could not be exported.  A blocked decision must never be papered over with a
graph that cannot be parity-checked.

This module holds the *decision logic* and the report schema.  It deliberately
imports nothing heavy (no torch/onnx) so the report can be validated and the
ladder can be unit-tested without a model.

Report shape (``evidence/parity/export-fallback.json``)::

    {
      "schemaVersion": 1,
      "task": "wesep-a3-export-fallback",
      "checkpointSha256": "...",
      "sourceRevision": "...",
      "levels": [
        {"level": "full", "status": "failed", "unsupportedOps": ["aten::fft_rfft"]},
        {"level": "split", "status": "ok", "graphs": [...], "boundaries": [...]},
        {"level": "explicit-prepost", "status": "skipped", "detail": "..."}
      ],
      "decision": "split",
      "unsupportedOps": ["aten::fft_rfft", "aten::stft"],
      "sidecarConclusion": "...",
      "attemptedAt": "..."
    }

Each level is recorded whether it ran or was skipped, so a reader can see both
the attempt sequence and why the ladder stopped.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path

SCHEMA_VERSION = 1
TASK = "wesep-a3-export-fallback"

#: The degradation ladder, in increasing degradation order.  ``decide`` picks
#: the *first* level that succeeded; a lower level is always preferred because
#: it means fewer moving parts for the consumer.
LEVELS = ("full", "split", "explicit-prepost")
STATUSES = ("ok", "failed", "skipped")
DECISIONS = LEVELS + ("block",)

#: Canonical ONNX-unexportable ops this ladder is about.  The mapping is only
#: used to turn an exception message into a stable, reviewable op name -- the
#: message itself is kept verbatim in ``detail``.
UNSUPPORTED_OP_PATTERNS = (
    ("aten::fft_rfft", ("fft_rfft", "fft.rfft")),
    ("aten::fft_irfft", ("fft_irfft", "fft.irfft")),
    ("aten::stft", ("stft does not currently support", "aten::stft",
                    "torch.stft", " stft(")),
    ("aten::istft", ("aten::istft", "torch.istft", " istft(")),
    ("aten::complex", ("complex tensor", "ComplexFloat", "aten::complex")),
    ("aten::view_as_complex", ("view_as_complex",)),
    ("aten::view_as_real", ("view_as_real",)),
)


def now_utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _stringify(exc: BaseException) -> str:
    """Exception text plus its chain, without letting a None message crash."""
    parts = []
    seen = set()
    cur = exc
    while cur is not None and id(cur) not in seen:
        seen.add(id(cur))
        msg = str(cur)
        if msg:
            parts.append(msg)
        cur = cur.__cause__ or cur.__context__
    return "\n".join(parts)


def classify_unsupported_ops(error) -> list[str]:
    """Map an export error (exception or text) to canonical unexportable ops.

    Returns a sorted, de-duplicated list.  An empty list means the error did
    not name a known op (e.g. a missing checkpoint) -- callers must keep the
    verbatim ``detail`` so a reviewer can still judge it.
    """
    text = _stringify(error) if isinstance(error, BaseException) else str(error)
    lowered = text.lower()
    found = [op for op, needles in UNSUPPORTED_OP_PATTERNS
             if any(n.lower() in lowered for n in needles)]
    return sorted(set(found))


def make_attempt(level, status, *, unsupported_ops=None, detail=None,
                 artifacts=None) -> dict:
    """Build one recorded ladder rung.  Validation happens in ``validate_report``."""
    if level not in LEVELS:
        raise ValueError("unknown ladder level %r (expected one of %s)"
                         % (level, ", ".join(LEVELS)))
    if status not in STATUSES:
        raise ValueError("unknown status %r (expected one of %s)"
                         % (status, ", ".join(STATUSES)))
    attempt = {
        "level": level,
        "status": status,
        "unsupportedOps": sorted(set(unsupported_ops or [])),
    }
    if detail:
        attempt["detail"] = str(detail)
    if artifacts:
        attempt["artifacts"] = artifacts
    return attempt


def decide(attempts) -> str:
    """Return the decision implied by the recorded attempts.

    The first successful level wins (least degradation).  When no level
    succeeded, but every level was attempted and failed, the decision is
    ``block``.  A ladder that simply has not finished is *not* a block -- it
    raises, because recording an incomplete ladder as ``block`` would be a
    silent claim that the option space is exhausted.
    """
    by_level = {a["level"]: a for a in attempts}
    for level in LEVELS:
        a = by_level.get(level)
        if a and a["status"] == "ok":
            return level
    missing = [lvl for lvl in LEVELS if lvl not in by_level]
    not_failed = [by_level[lvl]["level"] for lvl in LEVELS
                  if lvl in by_level and by_level[lvl]["status"] != "failed"]
    if missing or not_failed:
        raise ValueError(
            "ladder incomplete: missing=%s non-failed=%s -- only an all-failed "
            "ladder may decide 'block'" % (missing, not_failed))
    return "block"


def build_report(attempts, *, checkpoint_sha256=None, source_revision=None,
                 opset=None, host=None, extra=None) -> dict:
    """Assemble the report; the decision is computed, never hand-supplied."""
    unsupported = sorted({op for a in attempts for op in a.get("unsupportedOps", [])})
    decision = decide(attempts)
    report = {
        "schemaVersion": SCHEMA_VERSION,
        "task": TASK,
        "attemptedAt": now_utc(),
        "levels": list(attempts),
        "decision": decision,
        "unsupportedOps": unsupported,
        "sidecarConclusion": sidecar_conclusion(decision, unsupported),
    }
    if checkpoint_sha256 is not None:
        report["checkpointSha256"] = checkpoint_sha256
    if source_revision is not None:
        report["sourceRevision"] = source_revision
    if opset is not None:
        report["opset"] = int(opset)
    if host:
        report["host"] = host
    if extra:
        report.update(extra)
    return report


def sidecar_conclusion(decision: str, unsupported_ops) -> str:
    if decision == "block":
        ops = ", ".join(unsupported_ops) if unsupported_ops else "unknown ops"
        return ("保留 Python sidecar：三级导出均失败（%s），不硬推不可复核的 ONNX 图。"
                % ops)
    if decision == "full":
        return "完整图可导出，无需降级。"
    if decision == "split":
        return ("多图拆分可导出且各图边界通过 parity，采用 split 导出；"
                "in-graph STFT/ISTFT 仍用可导出的初等张量算子实现。")
    return ("采用显式前后处理：graph 只接收/产出实值边界张量，"
            "STFT/ISTFT 由调用方显式实现。")


def _is_str_list(value) -> bool:
    return isinstance(value, list) and all(isinstance(v, str) for v in value)


def validate_report(report) -> list[str]:
    """Return a list of human-readable problems (empty means valid).

    The checks are semantic, not just shape: the recorded decision must follow
    from the recorded attempts, and a ``block`` must actually list the ops it
    could not export.  This is what stops a report that merely *says* it tried
    the ladder.
    """
    errors = []
    if not isinstance(report, dict):
        return ["report is not a JSON object"]
    if report.get("schemaVersion") != SCHEMA_VERSION:
        errors.append("schemaVersion must be %r" % SCHEMA_VERSION)
    if report.get("task") != TASK:
        errors.append("task must be %r" % TASK)

    levels = report.get("levels")
    if not isinstance(levels, list) or not levels:
        return errors + ["levels must be a non-empty list"]

    seen = []
    for i, a in enumerate(levels):
        where = "levels[%d]" % i
        if not isinstance(a, dict):
            errors.append(where + " is not an object")
            continue
        lvl = a.get("level")
        if lvl not in LEVELS:
            errors.append(where + " has unknown level %r" % (lvl,))
            continue
        if lvl in seen:
            errors.append(where + " duplicates level %r" % (lvl,))
        seen.append(lvl)
        if a.get("status") not in STATUSES:
            errors.append(where + " has unknown status %r" % (a.get("status"),))
        if not _is_str_list(a.get("unsupportedOps", [])):
            errors.append(where + ".unsupportedOps must be a list of strings")
        if a.get("status") == "failed" and not a.get("detail"):
            errors.append(where + " failed without a detail/error message")
        if a.get("status") == "skipped" and not a.get("detail"):
            errors.append(where + " skipped without a reason")
        if a.get("status") == "ok" and a.get("level") == "split":
            art = a.get("artifacts") if isinstance(a.get("artifacts"), dict) else {}
            graphs = art.get("graphs", a.get("graphs"))
            boundaries = art.get("boundaries", a.get("boundaries"))
            if not isinstance(graphs, list) or len(graphs) < 2:
                errors.append(where + " split succeeded without >=2 graphs")
            if not isinstance(boundaries, list) or not boundaries:
                errors.append(where + " split succeeded without parity boundaries")
            else:
                for j, b in enumerate(boundaries):
                    bw = "%s.artifacts.boundaries[%d]" % (where, j)
                    if not isinstance(b, dict):
                        errors.append(bw + " is not an object")
                        continue
                    if b.get("status") != "ok":
                        errors.append(bw + " parity did not pass (status=%r)"
                                      % (b.get("status"),))
                    if not isinstance(b.get("stage"), str) or not b["stage"]:
                        errors.append(bw + " has no stage name")
                    for k in ("maxAbsDiff", "meanAbsDiff"):
                        v = b.get(k)
                        if not isinstance(v, (int, float)) or isinstance(v, bool):
                            errors.append(bw + ".%s must be a number" % k)

    # Decision must follow from the attempts.
    decision = report.get("decision")
    if decision not in DECISIONS:
        errors.append("decision %r is not one of %s" % (decision, ", ".join(DECISIONS)))
    else:
        try:
            expected = decide(levels)
        except ValueError as exc:
            errors.append(str(exc))
        else:
            if decision != expected:
                errors.append("decision %r contradicts recorded attempts (expected %r)"
                              % (decision, expected))
        # The ladder is strictly ordered: nothing may run after a success.
        successful = [i for i, a in enumerate(levels) if a.get("status") == "ok"]
        if successful:
            first = successful[0]
            if any(a.get("status") != "skipped" for a in levels[first + 1:]):
                errors.append("a level after the successful %r was attempted; "
                              "the ladder must stop at the first success"
                              % levels[first].get("level"))

    ops = report.get("unsupportedOps", [])
    if not _is_str_list(ops):
        errors.append("unsupportedOps must be a list of strings")
    conclusion = report.get("sidecarConclusion")
    if not isinstance(conclusion, str) or not conclusion.strip():
        errors.append("sidecarConclusion must be a non-empty string")
    elif decision == "block":
        if not ops:
            errors.append("decision 'block' must list the unexportable ops")
        if "sidecar" not in conclusion.lower():
            errors.append("decision 'block' must state the Python-sidecar conclusion")
    return errors


def write_report(path, report) -> None:
    """Atomically write the report (stable key order, trailing newline)."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n",
                   encoding="utf-8")
    os.replace(tmp, path)


def load_report(path) -> dict:
    with open(path, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict):
        raise ValueError("%s is not a JSON object" % path)
    return data
