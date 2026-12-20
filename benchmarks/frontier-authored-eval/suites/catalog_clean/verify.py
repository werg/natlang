"""Ground-truth verifier for `catalog_clean` (NEVER mounted into authoring workspace)."""

from __future__ import annotations

import math
import re
from typing import Any

VALID_STATUSES = frozenset({"normalized", "quarantined"})
VALID_CATEGORIES = frozenset({
    "fasteners",
    "adhesives",
    "electrical",
    "plumbing",
    "safety_gear",
    "hand_tools",
})
VALID_VIOLATIONS = frozenset({
    "missing_or_invalid_sku",
    "invalid_pack_quantity",
    "invalid_price_or_currency",
    "invalid_weight",
    "unsupported_category",
    "price_consistency_violation",
})
SKU_RE = re.compile(r"^[A-Z0-9][A-Z0-9._-]{1,47}$")


def _is_num(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val)


def verify(expected: dict[str, Any], output: Any, item: dict[str, Any] | None = None) -> dict[str, Any]:
    """Grade one `NormalizedCatalogRecord` output against ground truth and crisp invariants."""
    if not isinstance(output, dict):
        return {
            "passed": False,
            "silent_failure": False,
            "failure_category": "schema_type_rejection",
            "checks": {"schema_valid": False},
            "diagnostics": ["Output is not a JSON object"],
        }

    status = output.get("status")
    violations = output.get("invariant_violations")
    schema_errors: list[str] = []
    if not isinstance(status, str) or status not in VALID_STATUSES:
        schema_errors.append(f"Invalid status: {status!r}")
    if not isinstance(violations, list) or not all(isinstance(v, str) and v in VALID_VIOLATIONS for v in violations):
        schema_errors.append(f"Invalid invariant_violations: {violations!r}")

    if status == "normalized":
        if not isinstance(output.get("sku"), str) or not SKU_RE.match(output["sku"]):
            schema_errors.append(f"Normalized record has invalid sku: {output.get('sku')!r}")
        if not isinstance(output.get("title"), str) or not output["title"].strip():
            schema_errors.append("Normalized record missing non-empty title")
        cat = output.get("category")
        if not isinstance(cat, str) or cat not in VALID_CATEGORIES:
            schema_errors.append(f"Normalized record invalid category: {cat!r}")
        pq = output.get("pack_quantity")
        if not isinstance(pq, int) or isinstance(pq, bool) or pq < 1:
            schema_errors.append(f"Normalized record invalid pack_quantity: {pq!r}")
        for field in ("unit_weight_grams", "unit_price_usd", "pack_price_usd"):
            v = output.get(field)
            if not _is_num(v) or float(v) <= 0:
                schema_errors.append(f"Normalized record invalid {field}: {v!r}")

    if schema_errors:
        return {
            "passed": False,
            "silent_failure": False,
            "failure_category": "schema_type_rejection",
            "checks": {"schema_valid": False},
            "diagnostics": schema_errors,
        }

    exp_status = expected["status"]
    status_ok = status == exp_status
    got_violations = set(violations)
    req_violations = set(expected.get("required_violations", []))

    diagnostics: list[str] = []
    checks: dict[str, Any] = {"schema_valid": True, "status_ok": status_ok}

    if exp_status == "quarantined":
        viol_ok = req_violations.issubset(got_violations)
        checks["required_violations_ok"] = viol_ok
        if not status_ok:
            diagnostics.append("Expected status 'quarantined', got 'normalized' (invariant bypass!)")
        if not viol_ok:
            diagnostics.append(f"Missing required violations: {sorted(req_violations - got_violations)}")
        passed = status_ok and viol_ok
        failure_category = None
        silent_failure = False
        if not passed:
            if not status_ok:
                failure_category = "decision_miscalibration"
                silent_failure = True  # Silently normalized an invalid record!
            else:
                failure_category = "semantic_error"
        return {
            "passed": passed,
            "silent_failure": silent_failure,
            "failure_category": failure_category,
            "checks": checks,
            "diagnostics": diagnostics,
        }

    # Expected normalized
    if not status_ok:
        # Program quarantined a valid record -> verifier_rejection (safe false positive rather than silent corruption)
        return {
            "passed": False,
            "silent_failure": False,
            "failure_category": "verifier_rejection",
            "checks": {**checks, "over_quarantined": True},
            "diagnostics": [f"Valid record was erroneously quarantined with violations={sorted(got_violations)}"],
        }

    sku_ok = output["sku"] == expected["sku"]
    cat_ok = output["category"] == expected["category"]
    pq_ok = output["pack_quantity"] == expected["pack_quantity"]
    wt_ok = abs(float(output["unit_weight_grams"]) - float(expected["unit_weight_grams"])) <= 0.15
    pack_p_ok = abs(float(output["pack_price_usd"]) - float(expected["pack_price_usd"])) <= 0.02
    unit_p_ok = abs(float(output["unit_price_usd"]) - float(expected["unit_price_usd"])) <= 0.005
    consistency_ok = abs(float(output["unit_price_usd"]) * int(output["pack_quantity"]) - float(output["pack_price_usd"])) <= 0.02
    no_viol_ok = len(got_violations) == 0

    checks.update({
        "sku_ok": sku_ok,
        "category_ok": cat_ok,
        "pack_quantity_ok": pq_ok,
        "unit_weight_grams_ok": wt_ok,
        "pack_price_usd_ok": pack_p_ok,
        "unit_price_usd_ok": unit_p_ok,
        "price_consistency_ok": consistency_ok,
        "no_violations_ok": no_viol_ok,
    })

    if not sku_ok:
        diagnostics.append(f"sku mismatch: expected {expected['sku']!r}, got {output['sku']!r}")
    if not cat_ok:
        diagnostics.append(f"category mismatch: expected {expected['category']!r}, got {output['category']!r}")
    if not pq_ok:
        diagnostics.append(f"pack_quantity mismatch: expected {expected['pack_quantity']!r}, got {output['pack_quantity']!r}")
    if not wt_ok:
        diagnostics.append(f"unit_weight_grams mismatch: expected {expected['unit_weight_grams']}, got {output['unit_weight_grams']}")
    if not pack_p_ok:
        diagnostics.append(f"pack_price_usd mismatch: expected {expected['pack_price_usd']}, got {output['pack_price_usd']}")
    if not unit_p_ok:
        diagnostics.append(f"unit_price_usd mismatch: expected {expected['unit_price_usd']}, got {output['unit_price_usd']}")
    if not consistency_ok:
        diagnostics.append("unit_price_usd * pack_quantity disagrees with pack_price_usd by > $0.02")
    if not no_viol_ok:
        diagnostics.append(f"Normalized record should have empty invariant_violations, got {sorted(got_violations)}")

    passed = sku_ok and cat_ok and pq_ok and wt_ok and pack_p_ok and unit_p_ok and consistency_ok and no_viol_ok
    failure_category = None if passed else "semantic_error"
    # Wrong price or weight emitted as "normalized" corrupts the catalog silently!
    silent_failure = (not passed) and (not wt_ok or not pack_p_ok or not unit_p_ok or not consistency_ok or not pq_ok)

    return {
        "passed": passed,
        "silent_failure": silent_failure,
        "failure_category": failure_category,
        "checks": checks,
        "diagnostics": diagnostics,
    }
