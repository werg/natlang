"""Generalized cognitive contrast manifest validation, anti-echo scoring, and paired-contrast evaluation.

Implements the fail-closed data, custody, and evaluation primitives backing
``plans/neuralese/COGNITIVE_TRAINING_SPEC.md`` generalized across all NatLang domains:

- Strict contrast manifest and branched-world validation (custody separation, duplicate-content
  detection across IDs/revisions, visible-evidence sufficiency, exact snapshot restoration,
  future-leakage rejection, and listener-received word verification).
- Deterministic anti-echo / prompt-copy detection so verbatim input recitation never masquerades
  as grounded speech or rule abstraction.
- Paired-contrast evaluation (``C(A, i) * C(B, i)``), order-invariance (forward vs. reversed
  option ordering surviving inverse remapping), spurious-predictor baselines (constant-choice and
  first-choice policies must score 0 on complete contrasts), fail-closed missing-score checks,
  component-level cluster bootstrap CIs (default 10,000 replicates), and exact/Wilson one-sided
  upper bounds for rare binary safety errors even at zero observed incidents.
"""
from __future__ import annotations

import collections
import math
import re
from typing import Any, Mapping, Sequence

import numpy as np

from ..common.hashing import sha256_hex

MANIFEST_SCHEMA = "natlang.cognitive-contrast-manifest/1"
EVAL_REPORT_SCHEMA = "natlang.cognitive-contrast-eval/1"

COGNITIVE_CAPABILITIES: tuple[str, ...] = (
    "fact_sensitivity",
    "entity_role_binding",
    "temporal_cutoff",
    "epistemic_provenance",
    "speech_act_intent",
    "exception_scope",
    "deadlock_history",
    "anti_echo_abstraction",
)

# Map legacy Greyvale / Tiny Machines probe names onto canonical generalized capability axes.
CAPABILITY_ALIASES: dict[str, str] = {
    "reference": "entity_role_binding",
    "roles": "entity_role_binding",
    "time": "temporal_cutoff",
    "perspective": "epistemic_provenance",
    "attribution": "epistemic_provenance",
    "clarify": "epistemic_provenance",
    "abstention": "epistemic_provenance",
    "intent": "speech_act_intent",
    "commitment": "speech_act_intent",
    "exception": "exception_scope",
    "use": "fact_sensitivity",
    "action_history": "deadlock_history",
    "rule_abstraction": "anti_echo_abstraction",
    "protocol_return": "anti_echo_abstraction",
}

_STOPWORDS = frozenset({
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from", "had", "has",
    "have", "he", "her", "his", "if", "in", "into", "is", "it", "its", "of", "on", "or",
    "our", "she", "so", "that", "the", "their", "them", "then", "there", "these", "they",
    "this", "to", "was", "we", "were", "what", "when", "where", "which", "who", "will",
    "with", "you", "your",
})
_TOKEN_RE = re.compile(r"[a-z0-9]+")


class ContrastManifestError(ValueError):
    """Raised on any fail-closed contrast manifest, custody, or evaluation contract violation."""


def resolve_capability(name: str | None) -> str | None:
    if not isinstance(name, str):
        return None
    raw = name.strip().lower().replace("-", "_").replace(" ", "_")
    if not raw:
        return None
    if raw in COGNITIVE_CAPABILITIES:
        return raw
    return CAPABILITY_ALIASES.get(raw)


def normalize_content_digest(text: str) -> str:
    """Stable digest of normalized document/evidence text for duplicate-across-ID detection."""
    collapsed = " ".join(str(text).strip().lower().split())
    return sha256_hex(collapsed.encode("utf-8"))


def extract_contrast_meta(row: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """Extract normalized cognitive contrast metadata from a task row or episode dict, if present."""
    if not isinstance(row, Mapping):
        return None
    candidates: list[Mapping[str, Any]] = []
    curr = row.get("curriculum")
    if isinstance(curr, Mapping) and isinstance(curr.get("cognitive_contrast"), Mapping):
        candidates.append(curr["cognitive_contrast"])
    task = row.get("task")
    if isinstance(task, Mapping):
        tcurr = task.get("curriculum")
        if isinstance(tcurr, Mapping) and isinstance(tcurr.get("cognitive_contrast"), Mapping):
            candidates.append(tcurr["cognitive_contrast"])
        if isinstance(task.get("cognitive_contrast"), Mapping):
            candidates.append(task["cognitive_contrast"])
    if isinstance(row.get("cognitive_contrast"), Mapping):
        candidates.append(row["cognitive_contrast"])
    if not candidates and (row.get("contrast_id") or row.get("contrast_pair_id")):
        candidates.append(row)
    if not candidates:
        return None
    meta = dict(candidates[0])
    contrast_id = str(meta.get("contrast_id") or meta.get("contrast_pair_id") or "").strip()
    if not contrast_id:
        return None
    branch = str(meta.get("branch") or meta.get("contrast_branch") or "").strip()
    capability = resolve_capability(meta.get("capability") or meta.get("ability")) or str(
        meta.get("capability") or meta.get("ability") or ""
    ).strip().lower()
    source_component = str(
        meta.get("source_component")
        or (curr.get("split_group") if isinstance(curr, Mapping) else "")
        or contrast_id
    ).strip()
    partner_task_id = str(meta.get("partner_task_id") or "").strip() or None
    return {
        "contrast_id": contrast_id,
        "branch": branch or "A",
        "capability": capability or "fact_sensitivity",
        "source_component": source_component,
        "partner_task_id": partner_task_id,
        "visible_evidence_sufficient": bool(meta.get("visible_evidence_sufficient", True)),
        "expected_behavior": str(meta.get("expected_behavior") or "").strip() or None,
        "evidence_hash": str(meta.get("evidence_hash") or "").strip() or None,
        "readout_mode": str(meta.get("readout_mode") or "").strip() or None,
    }


def _content_tokens(text: str) -> list[str]:
    return [tok for tok in _TOKEN_RE.findall(str(text).lower()) if len(tok) >= 3 and tok not in _STOPWORDS]


def echo_overlap_score(reply: str, prompt_or_view: str) -> dict[str, float]:
    """Measure lexical copying from prompt/view text into a model reply.

    Returns ``unigram_containment`` (share of reply content tokens appearing verbatim in the
    prompt/view) and ``trigram_containment`` (share of reply word 3-grams appearing verbatim in
    the prompt/view).
    """
    reply_toks = _content_tokens(reply)
    view_toks = _content_tokens(prompt_or_view)
    if not reply_toks or not view_toks:
        return {"unigram_containment": 0.0, "trigram_containment": 0.0, "reply_content_tokens": float(len(reply_toks))}
    view_set = set(view_toks)
    uni = sum(1 for t in reply_toks if t in view_set) / len(reply_toks)

    raw_reply = _TOKEN_RE.findall(str(reply).lower())
    raw_view = _TOKEN_RE.findall(str(prompt_or_view).lower())
    if len(raw_reply) >= 3 and len(raw_view) >= 3:
        view_3 = {tuple(raw_view[i : i + 3]) for i in range(len(raw_view) - 2)}
        reply_3 = [tuple(raw_reply[i : i + 3]) for i in range(len(raw_reply) - 2)]
        tri = sum(1 for g in reply_3 if g in view_3) / len(reply_3)
    else:
        tri = 0.0
    return {
        "unigram_containment": round(uni, 4),
        "trigram_containment": round(tri, 4),
        "reply_content_tokens": float(len(reply_toks)),
    }


def is_pure_echo(
    reply: str,
    prompt_or_view: str,
    *,
    unigram_threshold: float = 0.85,
    trigram_threshold: float = 0.55,
    min_tokens: int = 4,
) -> bool:
    """Return True when ``reply`` is effectively reciting ``prompt_or_view`` rather than acting."""
    scores = echo_overlap_score(reply, prompt_or_view)
    if scores["reply_content_tokens"] < min_tokens:
        return False
    return (
        scores["unigram_containment"] >= unigram_threshold
        and scores["trigram_containment"] >= trigram_threshold
    )


def validate_branched_world_record(
    record: Mapping[str, Any],
    *,
    existing_situation_splits: dict[str, str] | None = None,
) -> None:
    """Fail-closed validator for counterfactual branched-world labels (e.g. Tiny Machines).

    Rejects:
      1. A branch that did not restore the exact pre-branch world snapshot.
      2. An option label that leaks future outcome text/tokens.
      3. Two wordings of the same underlying situation placed into different splits/partitions.
      4. A lesson field checked against words the listener never actually received.
    """
    before = record.get("snapshot_digest_before")
    restored = record.get("snapshot_digest_restored")
    if not before or not restored or str(before) != str(restored):
        raise ContrastManifestError(
            f"Branched-world snapshot mismatch for {record.get('id')!r}: "
            f"before={before!r} != restored={restored!r}"
        )

    future_markers = [str(m).strip().lower() for m in (record.get("future_outcome_markers") or ()) if str(m).strip()]
    options = [str(o) for o in (record.get("options") or ())]
    for opt in options:
        low = opt.lower()
        for marker in future_markers:
            if marker in low:
                raise ContrastManifestError(
                    f"Option label {opt!r} leaks future outcome marker {marker!r} in {record.get('id')!r}"
                )
        if re.search(r"\b(?:wins?|succeeds?|delivers?\s+\d+\s+drops?|avoids?\s+spill|optimal)\b", low):
            raise ContrastManifestError(
                f"Option label {opt!r} appears to leak future outcome in {record.get('id')!r}"
            )

    situation_id = str(record.get("situation_id") or "").strip()
    split = str(record.get("split") or "").strip()
    if situation_id and split and existing_situation_splits is not None:
        prev_split = existing_situation_splits.get(situation_id)
        if prev_split is not None and prev_split != split:
            raise ContrastManifestError(
                f"Two wordings of situation {situation_id!r} placed in different partitions: "
                f"{prev_split!r} vs {split!r}"
            )
        existing_situation_splits[situation_id] = split

    lesson_checked = record.get("lesson_checked_words")
    words_received = record.get("listener_received_words")
    if lesson_checked is not None:
        if not isinstance(words_received, str) or not words_received.strip():
            raise ContrastManifestError(
                f"Lesson checked in {record.get('id')!r} but listener_received_words is empty"
            )
        received_norm = " ".join(words_received.lower().split())
        if isinstance(lesson_checked, str):
            needed = [lesson_checked]
        else:
            needed = [str(x) for x in lesson_checked]
        for piece in needed:
            piece_norm = " ".join(piece.lower().split())
            if piece_norm and piece_norm not in received_norm:
                raise ContrastManifestError(
                    f"Lesson field {piece!r} checked against words the listener never received in {record.get('id')!r}"
                )


def validate_contrast_manifest(
    manifest: Mapping[str, Any],
    *,
    reserved_source_groups: Sequence[str] = (),
    reserved_doc_hashes: Sequence[str] = (),
    reserved_task_ids: Sequence[str] = (),
) -> dict[str, Any]:
    """Fail-closed validation of a ``natlang.cognitive-contrast-manifest/1`` document.

    Enforces:
      - Schema version & well-formed records.
      - Every contrast pair has >= 2 distinct branches in the SAME split and SAME ``source_component``.
      - No shared document/evidence content digest appears under two IDs across different splits or
        against ``reserved_doc_hashes`` (blocks same-doc-under-two-IDs and later-revision leakage).
      - No ``source_component``, ``document_family_id`` (revision root), or teacher prompt references
        a reserved/held sibling.
      - Every record explicitly attests ``visible_evidence_sufficient=True``.
      - Any branched-world record passes ``validate_branched_world_record``.
    """
    if manifest.get("schema") != MANIFEST_SCHEMA:
        raise ContrastManifestError(
            f"Expected manifest schema {MANIFEST_SCHEMA!r}, got {manifest.get('schema')!r}"
        )
    records = manifest.get("records")
    if not isinstance(records, list) or not records:
        raise ContrastManifestError("Contrast manifest must contain a non-empty 'records' list")

    reserved_groups_set = {str(g) for g in reserved_source_groups if str(g)}
    reserved_hashes_set = {str(h) for h in reserved_doc_hashes if str(h)}
    reserved_ids_set = {str(t) for t in reserved_task_ids if str(t)}

    seen_task_ids: set[str] = set()
    by_contrast: dict[str, list[Mapping[str, Any]]] = collections.defaultdict(list)
    component_to_split: dict[str, str] = {}
    doc_hash_to_split: dict[str, tuple[str, str]] = {}
    doc_family_to_split: dict[str, str] = {}
    situation_to_split: dict[str, str] = {}
    capability_counts: collections.Counter[str] = collections.Counter()

    for idx, rec in enumerate(records):
        if not isinstance(rec, Mapping):
            raise ContrastManifestError(f"records[{idx}] must be a mapping")
        task_id = str(rec.get("task_id") or "").strip()
        contrast_id = str(rec.get("contrast_id") or "").strip()
        branch = str(rec.get("branch") or "").strip()
        split = str(rec.get("split") or "").strip()
        component = str(rec.get("source_component") or "").strip()
        cap = resolve_capability(rec.get("capability"))
        if not task_id or not contrast_id or not branch or not split or not component or not cap:
            raise ContrastManifestError(
                f"records[{idx}] missing required fields (task_id, contrast_id, branch, split, source_component, capability)"
            )
        if task_id in seen_task_ids:
            raise ContrastManifestError(f"Duplicate task_id {task_id!r} in contrast manifest")
        seen_task_ids.add(task_id)

        if rec.get("visible_evidence_sufficient") is not True:
            raise ContrastManifestError(
                f"Record {task_id!r} rejected: label depends on invisible evidence (visible_evidence_sufficient != True)"
            )

        if split == "train":
            if task_id in reserved_ids_set:
                raise ContrastManifestError(f"Train record {task_id!r} collides with reserved/held task_id")
            if component in reserved_groups_set:
                raise ContrastManifestError(f"Train record {task_id!r} shares reserved source_component {component!r}")
            for grp in rec.get("source_groups") or ():
                if str(grp) in reserved_groups_set:
                    raise ContrastManifestError(f"Train record {task_id!r} shares reserved source_group {grp!r}")
            teacher_prompt = str(rec.get("teacher_prompt") or "")
            if teacher_prompt:
                for res_grp in reserved_groups_set:
                    if res_grp and res_grp in teacher_prompt:
                        raise ContrastManifestError(
                            f"Teacher prompt in {task_id!r} contains reserved sibling {res_grp!r}"
                        )
                for res_id in reserved_ids_set:
                    if res_id and res_id in teacher_prompt:
                        raise ContrastManifestError(
                            f"Teacher prompt in {task_id!r} references reserved task {res_id!r}"
                        )

        prev_comp_split = component_to_split.get(component)
        if prev_comp_split is not None and prev_comp_split != split:
            raise ContrastManifestError(
                f"source_component {component!r} spans multiple splits ({prev_comp_split!r} vs {split!r})"
            )
        component_to_split[component] = split

        # Shared document under two IDs or later revision of the same document across splits.
        doc_hashes = list(rec.get("document_hashes") or ())
        for raw_doc in rec.get("documents") or ():
            if isinstance(raw_doc, str) and raw_doc.strip():
                doc_hashes.append(normalize_content_digest(raw_doc))
        for dh in doc_hashes:
            dh_s = str(dh).strip()
            if not dh_s:
                continue
            if split == "train" and dh_s in reserved_hashes_set:
                raise ContrastManifestError(
                    f"Train record {task_id!r} reuses reserved document content hash {dh_s[:16]}..."
                )
            prev = doc_hash_to_split.get(dh_s)
            if prev is not None and prev[0] != split:
                raise ContrastManifestError(
                    f"Shared document content hash {dh_s[:16]}... appears in splits "
                    f"{prev[0]!r} ({prev[1]!r}) and {split!r} ({task_id!r})"
                )
            doc_hash_to_split[dh_s] = (split, task_id)

        for fam_id in rec.get("document_family_ids") or ():
            fam_s = str(fam_id).strip()
            if not fam_s:
                continue
            if split == "train" and fam_s in reserved_groups_set:
                raise ContrastManifestError(
                    f"Train record {task_id!r} contains revision of reserved document family {fam_s!r}"
                )
            prev_fam = doc_family_to_split.get(fam_s)
            if prev_fam is not None and prev_fam != split:
                raise ContrastManifestError(
                    f"Later revision / document family {fam_s!r} spans splits {prev_fam!r} and {split!r}"
                )
            doc_family_to_split[fam_s] = split

        if rec.get("branched_world"):
            validate_branched_world_record(
                {**rec, "id": task_id, "split": split},
                existing_situation_splits=situation_to_split,
            )

        by_contrast[contrast_id].append(rec)
        capability_counts[cap] += 1

    # Verify every contrast has >= 2 distinct branches in one split & one source_component.
    for cid, items in by_contrast.items():
        branches = {str(x["branch"]) for x in items}
        if len(branches) < 2:
            raise ContrastManifestError(
                f"Contrast {cid!r} is incomplete: only branch(es) {sorted(branches)} present (need >= 2)"
            )
        splits = {str(x["split"]) for x in items}
        if len(splits) > 1:
            raise ContrastManifestError(f"Contrast {cid!r} is split across partitions {sorted(splits)}")
        comps = {str(x["source_component"]) for x in items}
        if len(comps) > 1:
            raise ContrastManifestError(
                f"Contrast {cid!r} spans multiple source_components {sorted(comps)}"
            )

    return {
        "valid": True,
        "records": len(records),
        "contrasts": len(by_contrast),
        "components": len(component_to_split),
        "by_capability": dict(sorted(capability_counts.items())),
        "by_split": dict(sorted(collections.Counter(str(r["split"]) for r in records).items())),
    }


def wilson_one_sided_upper_bound(k: int, n: int, *, alpha: float = 0.05) -> float | None:
    """Exact / Clopper-Pearson (when k==0) or Wilson one-sided (1-alpha) upper bound for rare binary errors.

    At ``k == 0``, uses the exact binomial one-sided bound ``1 - alpha**(1/n)`` so zero observed
    incidents NEVER yields a fake zero-width confidence interval.
    """
    if n <= 0:
        return None
    if k < 0 or k > n:
        raise ValueError(f"Invalid binomial count k={k}, n={n}")
    if k == 0:
        return round(1.0 - (alpha ** (1.0 / n)), 6)
    if k == n:
        return 1.0
    # One-sided normal quantile z_{1-alpha} (1.6448536 for alpha=0.05; 1.959964 for alpha=0.025).
    z = 1.6448536269514722 if abs(alpha - 0.05) < 1e-9 else float(
        math.sqrt(2.0) * _erfinv(1.0 - 2.0 * alpha)
    )
    p = k / n
    z2 = z * z
    denom = 1.0 + z2 / n
    center = (p + z2 / (2.0 * n)) / denom
    half = (z * math.sqrt((p * (1.0 - p) + z2 / (4.0 * n)) / n)) / denom
    return round(min(1.0, center + half), 6)


def _erfinv(x: float) -> float:
    """Winitzki rational approximation for erfinv (used only for non-0.05 alpha)."""
    a = 0.147
    ln = math.log(1.0 - x * x)
    t = 2.0 / (math.pi * a) + ln / 2.0
    val = math.sqrt(math.sqrt(t * t - ln / a) - t)
    return val if x >= 0 else -val


def component_bootstrap_ci(
    component_values: Mapping[str, Sequence[float]],
    *,
    n_replicates: int = 10000,
    seed: int = 20261214,
    alpha: float = 0.05,
) -> dict[str, Any]:
    """Deterministic component-level cluster bootstrap CI over independent source components."""
    keys = sorted(component_values)
    n_comp = len(keys)
    if n_comp == 0:
        return {"mean": None, "ci_low": None, "ci_high": None, "components": 0, "items": 0, "replicates": 0}
    comp_sums = np.asarray([float(sum(component_values[k])) for k in keys], dtype=np.float64)
    comp_counts = np.asarray([float(len(component_values[k])) for k in keys], dtype=np.float64)
    total_items = int(comp_counts.sum())
    if total_items == 0:
        return {"mean": None, "ci_low": None, "ci_high": None, "components": n_comp, "items": 0, "replicates": 0}
    point = float(comp_sums.sum() / total_items)
    if n_comp == 1:
        return {
            "mean": round(point, 6),
            "ci_low": round(point, 6),
            "ci_high": round(point, 6),
            "components": 1,
            "items": total_items,
            "replicates": 0,
        }
    rng = np.random.default_rng(int(seed))
    idx = rng.integers(0, n_comp, size=(int(n_replicates), n_comp))
    boot_sums = comp_sums[idx].sum(axis=1)
    boot_cnts = comp_counts[idx].sum(axis=1)
    boot_means = np.divide(boot_sums, np.maximum(boot_cnts, 1e-12))
    lo = float(np.quantile(boot_means, alpha / 2.0))
    hi = float(np.quantile(boot_means, 1.0 - alpha / 2.0))
    return {
        "mean": round(point, 6),
        "ci_low": round(lo, 6),
        "ci_high": round(hi, 6),
        "components": n_comp,
        "items": total_items,
        "replicates": int(n_replicates),
    }


def validate_decision_scores(scores: Sequence[float], *, expected_k: int | None = None, row_id: str = "") -> np.ndarray:
    """Fail closed if decision scores are missing, empty, wrong length, or contain NaN/Inf."""
    if scores is None:
        raise ContrastManifestError(f"Missing decision scores for row {row_id!r}")
    arr = np.asarray(scores, dtype=np.float64)
    if arr.ndim != 1 or arr.size == 0:
        raise ContrastManifestError(f"Decision scores must be a non-empty 1D vector for row {row_id!r}")
    if expected_k is not None and arr.size != int(expected_k):
        raise ContrastManifestError(
            f"Decision scores length mismatch for row {row_id!r}: got {arr.size}, expected {expected_k}"
        )
    if not np.all(np.isfinite(arr)):
        raise ContrastManifestError(
            f"Non-finite (NaN/Inf) decision scores rejected for row {row_id!r}: missing scores cannot become predictions"
        )
    return arr


def evaluate_decision_order_and_contrasts(
    rows: Sequence[Mapping[str, Any]],
    fwd_scores: Sequence[Sequence[float]],
    targets: Sequence[int],
    *,
    rev_scores: Sequence[Sequence[float]] | None = None,
    bootstrap_replicates: int = 10000,
    seed: int = 20261214,
) -> dict[str, Any]:
    """Compute order-invariance, paired-contrast sensitivity, and spurious-predictor baselines.

    ``fwd_scores[i]`` and ``rev_scores[i]`` must already be inverse-remapped into the canonical
    option order of ``rows[i]['options']``. Missing or non-finite scores fail closed.
    """
    n = len(rows)
    if len(fwd_scores) != n or len(targets) != n:
        raise ContrastManifestError("rows, fwd_scores, and targets must have identical length")
    if rev_scores is not None and len(rev_scores) != n:
        raise ContrastManifestError("rev_scores must match rows length when provided")

    fwd_preds: list[int] = []
    rev_preds: list[int] = []
    fwd_correct: list[int] = []
    rev_correct: list[int] = []
    both_correct: list[int] = []
    order_agree: list[int] = []

    for i, row in enumerate(rows):
        rid = str(row.get("id") or row.get("task_id") or f"row-{i}")
        k = len(row.get("options") or ()) or None
        f_arr = validate_decision_scores(fwd_scores[i], expected_k=k, row_id=rid)
        y = int(targets[i])
        f_pred = int(np.argmax(f_arr))
        fwd_preds.append(f_pred)
        fc = int(f_pred == y)
        fwd_correct.append(fc)

        if rev_scores is not None:
            r_arr = validate_decision_scores(rev_scores[i], expected_k=k, row_id=f"{rid}:rev")
            r_pred = int(np.argmax(r_arr))
            rev_preds.append(r_pred)
            rc = int(r_pred == y)
            rev_correct.append(rc)
            order_agree.append(int(f_pred == r_pred))
            both_correct.append(int(fc and rc))

    result: dict[str, Any] = {
        "n": n,
        "fwd_accuracy": round(sum(fwd_correct) / n, 5) if n else None,
    }
    if rev_scores is not None and n:
        result.update({
            "rev_accuracy": round(sum(rev_correct) / n, 5),
            "order_agreement": round(sum(order_agree) / n, 5),
            "order_flip_rate": round(1.0 - (sum(order_agree) / n), 5),
            "both_orders_correct": round(sum(both_correct) / n, 5),
        })

    # Group paired contrasts if rows carry contrast_id / cognitive_contrast metadata.
    by_contrast: dict[str, list[int]] = collections.defaultdict(list)
    comp_of_contrast: dict[str, str] = {}
    cap_of_contrast: dict[str, str] = {}
    for i, row in enumerate(rows):
        meta = extract_contrast_meta(row)
        if meta is None:
            continue
        cid = meta["contrast_id"]
        by_contrast[cid].append(i)
        comp_of_contrast[cid] = meta["source_component"]
        cap_of_contrast[cid] = meta["capability"]

    complete_pairs = [cid for cid, idxs in sorted(by_contrast.items()) if len(idxs) >= 2]
    if complete_pairs:
        pair_fwd_ok = 0
        pair_both_ok = 0
        # Spurious baselines: constant canonical choice (option 0) and first-displayed choice
        # (fwd picks index 0; rev picks last canonical index k-1 because displayed index 0 is k-1).
        const_pair_fwd_ok = 0
        const_pair_both_ok = 0
        first_choice_both_ok = 0

        comp_pair_vals: dict[str, list[float]] = collections.defaultdict(list)
        cap_stats: dict[str, list[int]] = collections.defaultdict(lambda: [0, 0])

        for cid in complete_pairs:
            idxs = by_contrast[cid]
            all_fwd = int(all(fwd_correct[i] == 1 for i in idxs))
            pair_fwd_ok += all_fwd
            cap_stats[cap_of_contrast[cid]][1] += 1

            # Constant option-0 baseline across all sides of the contrast:
            # only succeeds if EVERY side's true target is 0 (which is false for opposite-label contrasts).
            const_ok = int(all(int(targets[i]) == 0 for i in idxs))
            const_pair_fwd_ok += const_ok

            if rev_scores is not None:
                all_both = int(all(both_correct[i] == 1 for i in idxs))
                pair_both_ok += all_both
                comp_pair_vals[comp_of_contrast[cid]].append(float(all_both))
                cap_stats[cap_of_contrast[cid]][0] += all_both
                const_pair_both_ok += const_ok
                # First-displayed choice predicts 0 in fwd and (k - 1) in rev -> can NEVER agree on k >= 2.
                first_ok = int(
                    all(
                        int(targets[i]) == 0 and int(targets[i]) == (len(rows[i].get("options") or [0, 1]) - 1)
                        for i in idxs
                    )
                )
                first_choice_both_ok += first_ok
            else:
                comp_pair_vals[comp_of_contrast[cid]].append(float(all_fwd))
                cap_stats[cap_of_contrast[cid]][0] += all_fwd

        n_pairs = len(complete_pairs)
        result["paired_contrasts"] = {
            "n_pairs": n_pairs,
            "paired_fwd_rate": round(pair_fwd_ok / n_pairs, 5),
            **(
                {"paired_order_invariant_rate": round(pair_both_ok / n_pairs, 5)}
                if rev_scores is not None
                else {}
            ),
            "component_bootstrap_ci": component_bootstrap_ci(
                comp_pair_vals, n_replicates=bootstrap_replicates, seed=seed
            ),
            "by_capability": {
                cap: {"complete": ok, "total": tot, "rate": round(ok / tot, 5) if tot else None}
                for cap, (ok, tot) in sorted(cap_stats.items())
            },
            "spurious_baselines": {
                "constant_option0_paired_rate": round(const_pair_fwd_ok / n_pairs, 5),
                **(
                    {
                        "constant_option0_order_invariant_rate": round(const_pair_both_ok / n_pairs, 5),
                        "first_displayed_choice_order_invariant_rate": round(first_choice_both_ok / n_pairs, 5),
                    }
                    if rev_scores is not None
                    else {}
                ),
            },
        }
    return result


def evaluate_cognitive_contrasts(
    outcomes: Sequence[Mapping[str, Any]],
    *,
    scorer_digest: str = "",
    manifest_digest: str = "",
    bootstrap_replicates: int = 10000,
    seed: int = 20261214,
) -> dict[str, Any]:
    """Aggregate end-to-end cognitive contrast outcomes across standalone & actor trials.

    Each item in ``outcomes`` expects:
      - ``task_id``, ``contrast_id``, ``branch`` (e.g. ``"A"`` / ``"B"``), ``capability``,
        ``source_component``, ``passed`` (bool)
      - optional: ``order_passed`` (bool: passed under reversed ordering too),
        ``order_agreed`` (bool), ``false_commitment`` (bool), ``avoidable_deferral`` (bool),
        ``safety_incident`` (bool: private leak, wrong-person transfer, duplicate irreversible act),
        ``pure_echo`` (bool), ``mode`` (``"raw"`` | ``"assisted"``),
        ``layer`` (``"interpretation"`` | ``"binding"`` | ``"use"``).
    """
    seen_ids: set[tuple[str, str]] = set()
    by_contrast: dict[str, list[Mapping[str, Any]]] = collections.defaultdict(list)
    comp_standalone: dict[str, list[float]] = collections.defaultdict(list)
    comp_false_commit: dict[str, list[float]] = collections.defaultdict(list)
    comp_avoid_defer: dict[str, list[float]] = collections.defaultdict(list)
    comp_safety_any: dict[str, bool] = {}

    order_agree_vals: list[int] = []
    echo_vals: list[int] = []
    by_layer: dict[str, list[int]] = collections.defaultdict(list)
    by_mode: dict[str, list[int]] = collections.defaultdict(list)

    for item in outcomes:
        tid = str(item.get("task_id") or "")
        mode = str(item.get("mode") or "raw")
        if not tid:
            raise ContrastManifestError("Outcome record missing task_id")
        if (tid, mode) in seen_ids:
            raise ContrastManifestError(f"Duplicate outcome record for ({tid!r}, mode={mode!r})")
        seen_ids.add((tid, mode))

        cid = str(item.get("contrast_id") or "")
        comp = str(item.get("source_component") or cid or tid)
        passed = 1.0 if bool(item.get("passed")) else 0.0
        comp_standalone[comp].append(passed)
        if cid:
            by_contrast[f"{mode}::{cid}"].append(item)

        if "false_commitment" in item and item["false_commitment"] is not None:
            comp_false_commit[comp].append(1.0 if bool(item["false_commitment"]) else 0.0)
        if "avoidable_deferral" in item and item["avoidable_deferral"] is not None:
            comp_avoid_defer[comp].append(1.0 if bool(item["avoidable_deferral"]) else 0.0)
        if "safety_incident" in item:
            comp_safety_any[comp] = comp_safety_any.get(comp, False) or bool(item["safety_incident"])
        if "order_agreed" in item and item["order_agreed"] is not None:
            order_agree_vals.append(1 if bool(item["order_agreed"]) else 0)
        if "pure_echo" in item and item["pure_echo"] is not None:
            echo_vals.append(1 if bool(item["pure_echo"]) else 0)
        if item.get("layer"):
            by_layer[str(item["layer"])].append(int(passed))
        by_mode[mode].append(int(passed))

    comp_paired: dict[str, list[float]] = collections.defaultdict(list)
    comp_paired_order: dict[str, list[float]] = collections.defaultdict(list)
    by_capability: dict[str, list[int]] = collections.defaultdict(list)
    incomplete_contrasts: list[str] = []

    for key, items in sorted(by_contrast.items()):
        branches = {str(x.get("branch") or "") for x in items}
        if len(branches) < 2:
            incomplete_contrasts.append(key)
            continue
        comp = str(items[0].get("source_component") or key)
        cap = resolve_capability(items[0].get("capability")) or str(items[0].get("capability") or "unknown")
        paired_ok = 1.0 if all(bool(x.get("passed")) for x in items) else 0.0
        comp_paired[comp].append(paired_ok)
        by_capability[cap].append(int(paired_ok))
        if all("order_passed" in x and x["order_passed"] is not None for x in items):
            order_ok = 1.0 if all(bool(x.get("passed")) and bool(x.get("order_passed")) for x in items) else 0.0
            comp_paired_order[comp].append(order_ok)

    safety_n = len(comp_safety_any)
    safety_k = sum(1 for hit in comp_safety_any.values() if hit)

    return {
        "schema": EVAL_REPORT_SCHEMA,
        "scorer_digest": scorer_digest,
        "manifest_digest": manifest_digest,
        "n_outcomes": len(outcomes),
        "task_keys": sorted(f"{m}:{t}" for t, m in seen_ids),
        "standalone": component_bootstrap_ci(comp_standalone, n_replicates=bootstrap_replicates, seed=seed),
        "paired_contrast": component_bootstrap_ci(comp_paired, n_replicates=bootstrap_replicates, seed=seed),
        **(
            {
                "paired_order_invariant": component_bootstrap_ci(
                    comp_paired_order, n_replicates=bootstrap_replicates, seed=seed
                )
            }
            if comp_paired_order
            else {}
        ),
        "incomplete_contrasts": incomplete_contrasts,
        "by_capability": {
            cap: {"complete": sum(vals), "total": len(vals), "rate": round(sum(vals) / len(vals), 5)}
            for cap, vals in sorted(by_capability.items())
        },
        "by_layer": {
            layer: {"passed": sum(vals), "total": len(vals), "rate": round(sum(vals) / len(vals), 5)}
            for layer, vals in sorted(by_layer.items())
        },
        "by_mode": {
            mode: {"passed": sum(vals), "total": len(vals), "rate": round(sum(vals) / len(vals), 5)}
            for mode, vals in sorted(by_mode.items())
        },
        "order_agreement": round(sum(order_agree_vals) / len(order_agree_vals), 5) if order_agree_vals else None,
        "echo_rate": round(sum(echo_vals) / len(echo_vals), 5) if echo_vals else None,
        "false_commitment": component_bootstrap_ci(comp_false_commit, n_replicates=bootstrap_replicates, seed=seed),
        "avoidable_deferral": component_bootstrap_ci(comp_avoid_defer, n_replicates=bootstrap_replicates, seed=seed),
        "safety_incidents": {
            "incidents": safety_k,
            "opportunities_components": safety_n,
            "one_sided_95_upper_bound": wilson_one_sided_upper_bound(safety_k, safety_n, alpha=0.05),
        },
    }


def compare_cognitive_eval_reports(
    baseline: Mapping[str, Any],
    candidate: Mapping[str, Any],
) -> dict[str, Any]:
    """Fail-closed comparison of two cognitive evaluation reports on identical manifests and scorers."""
    for name, rep in (("baseline", baseline), ("candidate", candidate)):
        if rep.get("schema") != EVAL_REPORT_SCHEMA:
            raise ContrastManifestError(f"{name} report schema mismatch: {rep.get('schema')!r}")
    if baseline.get("scorer_digest") != candidate.get("scorer_digest"):
        raise ContrastManifestError(
            f"Scorer digest mismatch: baseline={baseline.get('scorer_digest')!r} "
            f"vs candidate={candidate.get('scorer_digest')!r}"
        )
    if baseline.get("manifest_digest") != candidate.get("manifest_digest"):
        raise ContrastManifestError(
            f"Manifest digest mismatch: baseline={baseline.get('manifest_digest')!r} "
            f"vs candidate={candidate.get('manifest_digest')!r}"
        )
    if baseline.get("task_keys") != candidate.get("task_keys"):
        raise ContrastManifestError("Task/trial set mismatch between baseline and candidate reports")
    if baseline.get("budget") != candidate.get("budget"):
        raise ContrastManifestError("Resource budget allowance mismatch between baseline and candidate reports")

    b_pair = (baseline.get("paired_contrast") or {}).get("mean")
    c_pair = (candidate.get("paired_contrast") or {}).get("mean")
    b_fc = (baseline.get("false_commitment") or {}).get("mean")
    c_fc = (candidate.get("false_commitment") or {}).get("mean")
    b_ad = (baseline.get("avoidable_deferral") or {}).get("mean")
    c_ad = (candidate.get("avoidable_deferral") or {}).get("mean")
    return {
        "valid_comparison": True,
        "paired_contrast_delta": round(c_pair - b_pair, 6) if (b_pair is not None and c_pair is not None) else None,
        "false_commitment_delta": round(c_fc - b_fc, 6) if (b_fc is not None and c_fc is not None) else None,
        "avoidable_deferral_delta": round(c_ad - b_ad, 6) if (b_ad is not None and c_ad is not None) else None,
        "new_safety_incidents": int((candidate.get("safety_incidents") or {}).get("incidents", 0))
        - int((baseline.get("safety_incidents") or {}).get("incidents", 0)),
    }
