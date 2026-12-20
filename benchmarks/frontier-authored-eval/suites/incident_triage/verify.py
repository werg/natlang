"""Ground-truth verifier for `incident_triage` (NEVER mounted into authoring workspace)."""

from __future__ import annotations

from typing import Any

VALID_CLASSES = frozenset({"flake", "regression", "infra_hiccup"})
VALID_TEAMS = frozenset({
    "storage-engine",
    "query-planner",
    "edge-gateway",
    "build-infra",
    "security-platform",
})
VALID_ACTIONS = frozenset({"auto_retry", "block_merge", "page_infra", "quarantine_test"})


def verify(expected: dict[str, Any], output: Any, item: dict[str, Any] | None = None) -> dict[str, Any]:
    """Grade one `IncidentTriage` output against ground truth."""
    if not isinstance(output, dict):
        return {
            "passed": False,
            "silent_failure": False,
            "failure_category": "schema_type_rejection",
            "checks": {"schema_valid": False},
            "diagnostics": ["Output is not a JSON object"],
        }

    cls = output.get("classification")
    team = output.get("owner_team")
    action = output.get("recommended_action")
    blocking = output.get("blocking")
    cause = output.get("suspected_root_cause")

    schema_errors: list[str] = []
    if not isinstance(cls, str) or cls not in VALID_CLASSES:
        schema_errors.append(f"Invalid classification: {cls!r}")
    if not isinstance(team, str) or team not in VALID_TEAMS:
        schema_errors.append(f"Invalid owner_team: {team!r}")
    if not isinstance(action, str) or action not in VALID_ACTIONS:
        schema_errors.append(f"Invalid recommended_action: {action!r}")
    if not isinstance(blocking, bool):
        schema_errors.append(f"Invalid blocking boolean: {blocking!r}")
    if not isinstance(cause, str) or not cause.strip():
        schema_errors.append("Missing or empty suspected_root_cause")

    if schema_errors:
        return {
            "passed": False,
            "silent_failure": False,
            "failure_category": "schema_type_rejection",
            "checks": {"schema_valid": False},
            "diagnostics": schema_errors,
        }

    cls_ok = cls == expected["classification"]
    team_ok = team == expected["owner_team"]
    action_ok = action == expected["recommended_action"]
    blocking_ok = blocking == expected["blocking"]

    passed = cls_ok and team_ok and action_ok and blocking_ok
    diagnostics: list[str] = []
    if not cls_ok:
        diagnostics.append(f"classification mismatch: expected {expected['classification']!r}, got {cls!r}")
    if not team_ok:
        diagnostics.append(f"owner_team mismatch: expected {expected['owner_team']!r}, got {team!r}")
    if not action_ok:
        diagnostics.append(f"recommended_action mismatch: expected {expected['recommended_action']!r}, got {action!r}")
    if not blocking_ok:
        diagnostics.append(f"blocking mismatch: expected {expected['blocking']!r}, got {blocking!r}")

    failure_category: str | None = None
    silent_failure = False
    if not passed:
        if not cls_ok or not action_ok or not blocking_ok:
            failure_category = "decision_miscalibration"
        else:
            failure_category = "semantic_error"

        # Silent failure: failing to block a real regression (letting bad code merge)
        # or misrouting an infra outage to an app team without paging infra.
        if expected["classification"] == "regression" and not blocking:
            silent_failure = True
        elif expected["recommended_action"] == "page_infra" and action == "auto_retry":
            silent_failure = True
        elif expected.get("trap_kind") in {"decoy_log_regression", "runner_oom_in_app_job"} and not cls_ok:
            silent_failure = True

    return {
        "passed": passed,
        "silent_failure": silent_failure,
        "failure_category": failure_category,
        "checks": {
            "schema_valid": True,
            "classification_ok": cls_ok,
            "owner_team_ok": team_ok,
            "recommended_action_ok": action_ok,
            "blocking_ok": blocking_ok,
        },
        "diagnostics": diagnostics,
    }
