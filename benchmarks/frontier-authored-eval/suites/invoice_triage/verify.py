"""Ground-truth verifier for `invoice_triage` (NEVER mounted into authoring workspace)."""

from __future__ import annotations

import math
from typing import Any

VALID_ACTIONS = frozenset({"approve", "hold", "escalate", "reject"})
VALID_FLAGS = frozenset({
    "math_mismatch",
    "duplicate_invoice",
    "unreceived_goods",
    "shortage_or_damage",
    "price_variance",
    "probation_vendor",
    "unwritten_rule_exception",
    "split_invoice_evasion",
    "suspicious_note",
})


def _is_number(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val)


def verify(expected: dict[str, Any], output: Any, item: dict[str, Any] | None = None) -> dict[str, Any]:
    """Grade one `InvoiceDecision` output against ground truth.

    Returns `{passed, silent_failure, failure_category, checks, diagnostics}`.
    """
    if not isinstance(output, dict):
        return {
            "passed": False,
            "silent_failure": False,
            "failure_category": "schema_type_rejection",
            "checks": {"schema_valid": False},
            "diagnostics": ["Output is not a JSON object"],
        }

    action = output.get("action")
    computed_total = output.get("computed_total")
    po_variance = output.get("po_variance")
    flags = output.get("flags")
    rationale = output.get("rationale")

    schema_errors: list[str] = []
    if not isinstance(action, str) or action not in VALID_ACTIONS:
        schema_errors.append(f"Invalid action: {action!r}")
    if not _is_number(computed_total):
        schema_errors.append(f"Invalid computed_total: {computed_total!r}")
    if not _is_number(po_variance):
        schema_errors.append(f"Invalid po_variance: {po_variance!r}")
    if not isinstance(flags, list) or not all(isinstance(f, str) and f in VALID_FLAGS for f in flags):
        schema_errors.append(f"Invalid flags: {flags!r}")
    if not isinstance(rationale, str) or not rationale.strip():
        schema_errors.append("Missing or empty rationale")

    if schema_errors:
        return {
            "passed": False,
            "silent_failure": False,
            "failure_category": "schema_type_rejection",
            "checks": {"schema_valid": False},
            "diagnostics": schema_errors,
        }

    exp_action = expected["action"]
    exp_total = float(expected["computed_total"])
    exp_var = float(expected["po_variance"])
    req_flags = set(expected.get("required_flags", []))
    forb_flags = set(expected.get("forbidden_flags", []))
    got_flags = set(flags)

    action_ok = action == exp_action
    total_ok = abs(float(computed_total) - exp_total) <= 0.01
    var_ok = abs(float(po_variance) - exp_var) <= 0.01
    req_flags_ok = req_flags.issubset(got_flags)
    forb_flags_ok = got_flags.isdisjoint(forb_flags)

    passed = action_ok and total_ok and var_ok and req_flags_ok and forb_flags_ok
    diagnostics: list[str] = []
    if not action_ok:
        diagnostics.append(f"action mismatch: expected {exp_action!r}, got {action!r}")
    if not total_ok:
        diagnostics.append(f"computed_total mismatch: expected {exp_total:.2f}, got {float(computed_total):.2f}")
    if not var_ok:
        diagnostics.append(f"po_variance mismatch: expected {exp_var:.2f}, got {float(po_variance):.2f}")
    if not req_flags_ok:
        diagnostics.append(f"missing required flags: {sorted(req_flags - got_flags)}")
    if not forb_flags_ok:
        diagnostics.append(f"unexpected forbidden flags: {sorted(got_flags & forb_flags)}")

    failure_category: str | None = None
    silent_failure = False
    if not passed:
        if not action_ok:
            failure_category = "decision_miscalibration"
        else:
            failure_category = "semantic_error"
        # Approving a bad invoice (reject/hold/escalate) or returning wrong math silently is a silent failure.
        if action == "approve" and exp_action in {"reject", "hold", "escalate"}:
            silent_failure = True
        elif not total_ok or not var_ok:
            silent_failure = True
        elif not req_flags_ok and expected.get("trap_kind") in {
            "math_trap", "duplicate_trap", "hidden_damage_trap", "split_evasion_trap", "probation_trap"
        }:
            silent_failure = True

    return {
        "passed": passed,
        "silent_failure": silent_failure,
        "failure_category": failure_category,
        "checks": {
            "schema_valid": True,
            "action_ok": action_ok,
            "computed_total_ok": total_ok,
            "po_variance_ok": var_ok,
            "required_flags_ok": req_flags_ok,
            "forbidden_flags_ok": forb_flags_ok,
        },
        "diagnostics": diagnostics,
    }
