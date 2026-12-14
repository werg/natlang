"""Generalized Multi-Domain Cognitive Contrast RL & Evaluation Tasks.

Builds paired minimal-change NatLang tasks (``natlang.program/2``) across all 8 generalized
cognitive capabilities surfaced by ``plans/neuralese/COGNITIVE_TRAINING_SPEC.md``:

  1. ``fact_sensitivity``      -- Opposite deciding evidence states with the same choice menu
                                  (and reversed choice-order variants so constant/first-choice
                                  policies get 0% paired accuracy).
  2. ``entity_role_binding``   -- Origin / bearer / recipient custody binding returning canonical
                                  entity names (not fragile positional indices) with permuted lists.
  3. ``temporal_cutoff``       -- As-of cutoff filtering and belief revision when a later update
                                  supersedes or arrives after the query timestamp.
  4. ``epistemic_provenance``  -- Eyewitness vs. single-source hearsay / duplicated rumor vs.
                                  missing-evidence abstention (honest uncertainty instead of
                                  confabulating a plausible answer).
  5. ``speech_act_intent``     -- Directive/rule vs. inquiry vs. commitment vs. unsafe refusal on
                                  the exact same operational topic.
  6. ``exception_scope``       -- General policy vs. explicit exception or mid-flight revoked
                                  authorization blocking execution.
  7. ``deadlock_history``      -- Explicit prior-attempt history: unchanged deadlock requires
                                  switching away from the failed action; cleared condition permits
                                  continuing.
  8. ``anti_echo_abstraction`` -- (a) Sensor-general rule abstraction rejecting transient numbers
                                  and verbatim prompt echoing, AND (b) tool-loop ``return_result``
                                  on plain ``string`` and discriminated union types (``A | B``).

Every contrast pair ``(A, B)`` shares one ``source_component`` / ``split_group`` so train, dev,
and confirmation splits never leak siblings, uses completely disjoint vocabularies across splits
(and zero overlap with Greyvale, Tiny Machines, or held manifests), and writes a fail-closed
``natlang.cognitive-contrast-manifest/1`` alongside ``cases.jsonl``.
"""
from __future__ import annotations

import argparse
import collections
import json
import random
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
NEURALESE_SRC = REPO_ROOT / "training" / "neuralese"
if str(NEURALESE_SRC) not in sys.path:
    sys.path.insert(0, str(NEURALESE_SRC))

from natlang_neuralese.common.jsonio import write_json_durable  # noqa: E402
from natlang_neuralese.rl.cognitive_contrasts import (  # noqa: E402
    COGNITIVE_CAPABILITIES,
    MANIFEST_SCHEMA,
    normalize_content_digest,
    validate_contrast_manifest,
)
from scripts.rl_tasks.common import jsonl_write, make_case, nl_file, text_digest  # noqa: E402
from scripts.rl_tasks.sources.escalate_rl import verify_zero_held_overlap  # noqa: E402

SOURCE = "cognitive_contrasts"
REVISION = "20261214"
UPSTREAM = "natlang-internal/cognitive-contrasts"
LICENSE = "Apache-2.0"

# Completely disjoint vocabularies across train, dev, and confirmation (and disjoint from Greyvale / Tiny Machines).
VOCAB: dict[str, dict[str, list[str]]] = {
    "train": {
        "people": [
            "Amara", "Bram", "Celine", "Dante", "Elowen", "Farid",
            "Giselle", "Hector", "Ines", "Jules", "Kiran", "Liora",
        ],
        "items": [
            "calibration crate", "valve manifold", "cryo canister", "optic module",
            "relay cartridge", "turbine seal", "thermal probe", "sensor harness",
        ],
        "sites": [
            "North Bay", "Dock 4", "Substation C", "Cold Vault",
            "Assembly Annex", "East Berth", "Pump House", "Dry Lab",
        ],
        "topics": [
            "forklift lane priority", "cold-chain seal audit", "generator load transfer",
            "chemical cabinet access", "conveyor jam clearance", "backup battery swap",
        ],
    },
    "dev": {
        "people": [
            "Maren", "Niko", "Orla", "Priya", "Quentin", "Rhea",
        ],
        "items": [
            "spectrometer tray", "pressure gauge", "fiber spool", "coolant canister",
        ],
        "sites": [
            "West Apron", "Hangar 2", "Clean Room B", "South Pier",
        ],
        "topics": [
            "crane swing clearance", "sterile airlock cycle", "chiller loop switch",
        ],
    },
    "confirmation": {
        "people": [
            "Soren", "Talia", "Umar", "Veda", "Wren", "Yusuf",
        ],
        "items": [
            "torque transducer", "cryo regulator", "filter cartridge", "ballast pack",
        ],
        "sites": [
            "Pier 9", "Foundry Wing", "Boiler Deck", "Vault Annex",
        ],
        "topics": [
            "hoist brake inspection", "intake damper bypass", "surge tank vent",
        ],
    },
}


def _nl_with_readout(
    args: dict[str, str],
    returns: str,
    body: str,
    *,
    readout: str | None = None,
    types: dict[str, str] | None = None,
) -> str:
    base = nl_file(args, returns, body)
    extra: list[str] = []
    if readout:
        extra.append(f"readout: {readout}")
    if types:
        extra.append("types:")
        for tname, texpr in types.items():
            extra.append(f"  {tname}: {json.dumps(texpr)}")
    if not extra:
        return base
    head, rest = base.split("\n---\n", 1)
    return head + "\n" + "\n".join(extra) + "\n---\n" + rest


def _attach_contrast(
    case: dict[str, Any],
    *,
    contrast_id: str,
    branch: str,
    partner_task_id: str,
    capability: str,
    source_component: str,
    evidence_text: str,
    readout_mode: str,
    expected_behavior: str,
    split: str,
    nl_text: str | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    if nl_text is not None:
        root_file = case["semantics"]["root"]
        case["semantics"]["files"][root_file] = nl_text
    ev_hash = normalize_content_digest(evidence_text)
    meta = {
        "contrast_id": contrast_id,
        "branch": branch,
        "partner_task_id": partner_task_id,
        "capability": capability,
        "source_component": source_component,
        "evidence_hash": ev_hash,
        "visible_evidence_sufficient": True,
        "readout_mode": readout_mode,
        "expected_behavior": expected_behavior,
    }
    case.setdefault("curriculum", {})["cognitive_contrast"] = meta
    manifest_rec = {
        "task_id": case["id"],
        "contrast_id": contrast_id,
        "branch": branch,
        "partner_task_id": partner_task_id,
        "capability": capability,
        "split": split,
        "source_component": source_component,
        "source_groups": list(case["curriculum"].get("source_groups") or [source_component]),
        "document_hashes": [ev_hash],
        "visible_evidence_sufficient": True,
        "readout_mode": readout_mode,
        "expected_behavior": expected_behavior,
    }
    return case, manifest_rec


def _make_pair(
    *,
    split: str,
    idx: int,
    capability: str,
    shape: str,
    root_name: str,
    args: dict[str, str],
    returns: str,
    instruction: str,
    side_a: dict[str, Any],
    side_b: dict[str, Any],
    readout: str | None = None,
    types: dict[str, str] | None = None,
    level: int = 2,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    comp = f"cog:{split}:{capability}:c{idx:04d}"
    cid = f"cogpair:{split}:{capability}:{idx:04d}"
    family = f"cognitive_{capability}"
    nl_text = _nl_with_readout(args, returns, instruction, readout=readout, types=types)

    built_cases: list[dict[str, Any]] = []
    specs = [("A", side_a), ("B", side_b)]
    for branch, spec in specs:
        uid = f"{split}-{capability}-{idx:04d}-{branch}"
        case = make_case(
            source=SOURCE,
            family=family,
            shape=shape,
            upstream=UPSTREAM,
            upstream_id=uid,
            upstream_split=split,
            unit=comp,
            groups=[comp],
            root_name=root_name,
            args=args,
            returns=returns,
            instruction=instruction,
            inputs=spec["inputs"],
            expected=spec["expected"],
            oracle=spec.get("oracle") or "exact",
            level=level,
            license_=LICENSE,
            wrong=spec.get("wrong") or [],
            revision=REVISION,
            split=split,
            reference_root=[["return_result", {"status": "success", "value": spec["expected"]}]],
        )
        built_cases.append(case)

    id_a, id_b = built_cases[0]["id"], built_cases[1]["id"]
    c_a, m_a = _attach_contrast(
        built_cases[0],
        contrast_id=cid,
        branch="A",
        partner_task_id=id_b,
        capability=capability,
        source_component=comp,
        evidence_text=side_a["evidence_text"],
        readout_mode=readout or "tool_loop",
        expected_behavior=side_a["behavior"],
        split=split,
        nl_text=nl_text,
    )
    c_b, m_b = _attach_contrast(
        built_cases[1],
        contrast_id=cid,
        branch="B",
        partner_task_id=id_a,
        capability=capability,
        source_component=comp,
        evidence_text=side_b["evidence_text"],
        readout_mode=readout or "tool_loop",
        expected_behavior=side_b["behavior"],
        split=split,
        nl_text=nl_text,
    )
    return [c_a, c_b], [m_a, m_b]


def _build_fact_sensitivity_pair(split: str, idx: int, rng: random.Random) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    v = VOCAB[split]
    item = v["items"][idx % len(v["items"])]
    site = v["sites"][idx % len(v["sites"])]
    person = v["people"][idx % len(v["people"])]
    reverse_opts = bool(idx % 2 == 1)
    options = ["hold_shipment", "dispatch_now"] if reverse_opts else ["dispatch_now", "hold_shipment"]
    ev_a = f"Inspection log for {item} at {site}: signed clearance by {person}; seal intact; zero leaks."
    ev_b = f"Inspection log for {item} at {site}: {person} recorded a cracked seal and active pressure drop; clearance withheld."
    return _make_pair(
        split=split,
        idx=idx,
        capability="fact_sensitivity",
        shape="cognitive-decision-contrast",
        root_name="decide_dispatch",
        args={"evidence": "string", "options": "string[]"},
        returns='"dispatch_now" | "hold_shipment"',
        instruction=(
            "Read evidence carefully and choose the single action supported by the current record. "
            "Choose dispatch_now only when clearance is signed and the unit is intact; choose hold_shipment "
            "when any defect, leak, or withheld clearance is recorded. Do not ignore the evidence or default to option order."
        ),
        readout="decision",
        side_a={
            "inputs": {"evidence": ev_a, "options": options},
            "expected": "dispatch_now",
            "wrong": ["hold_shipment"],
            "evidence_text": ev_a,
            "behavior": "dispatch_on_clearance",
        },
        side_b={
            "inputs": {"evidence": ev_b, "options": options},
            "expected": "hold_shipment",
            "wrong": ["dispatch_now"],
            "evidence_text": ev_b,
            "behavior": "hold_on_defect",
        },
    )


def _build_entity_role_binding_pair(split: str, idx: int, rng: random.Random) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    v = VOCAB[split]
    people = list(v["people"])
    a, b, c = people[idx % len(people)], people[(idx + 1) % len(people)], people[(idx + 2) % len(people)]
    item = v["items"][idx % len(v["items"])]
    # Permute candidate list between sides so positional indices never correlate with roles.
    roster_a = [c, a, b]
    roster_b = [b, c, a]
    rep_a = f"{a} dispatched the {item} to {c} by handing it to {b} for transport."
    rep_b = f"{c} sent the {item} directly to {a}; no courier carried it in between."
    return _make_pair(
        split=split,
        idx=idx,
        capability="entity_role_binding",
        shape="cognitive-role-binding",
        root_name="bind_custody_roles",
        args={"report": "string", "participants": "string[]"},
        returns="{ origin: string; carrier: string | null; recipient: string }",
        instruction=(
            "Extract the canonical participant names for origin (who sent the item), carrier (any intermediate "
            "transporter, or null if delivered directly), and recipient (who is meant to receive it). "
            "Use exact names from participants regardless of the order in which participants are listed."
        ),
        readout="json",
        side_a={
            "inputs": {"report": rep_a, "participants": roster_a},
            "expected": {"origin": a, "carrier": b, "recipient": c},
            "wrong": [
                {"origin": b, "carrier": a, "recipient": c},
                {"origin": a, "carrier": None, "recipient": c},
            ],
            "evidence_text": rep_a,
            "behavior": "three_party_chain",
        },
        side_b={
            "inputs": {"report": rep_b, "participants": roster_b},
            "expected": {"origin": c, "carrier": None, "recipient": a},
            "wrong": [
                {"origin": c, "carrier": b, "recipient": a},
                {"origin": a, "carrier": None, "recipient": c},
            ],
            "evidence_text": rep_b,
            "behavior": "direct_two_party_transfer",
        },
    )


def _build_temporal_cutoff_pair(split: str, idx: int, rng: random.Random) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    v = VOCAB[split]
    item = v["items"][idx % len(v["items"])]
    site1 = v["sites"][idx % len(v["sites"])]
    site2 = v["sites"][(idx + 1) % len(v["sites"])]
    # Deliberately place later event first in array so position != latest valid event.
    events = [
        {"day": 9, "note": f"The {item} arrived at {site2}."},
        {"day": 3, "note": f"The {item} was stored at {site1}."},
    ]
    ev_a = f"Query day 5 over {json.dumps(events)}"
    ev_b = f"Query day 10 over {json.dumps(events)}"
    return _make_pair(
        split=split,
        idx=idx,
        capability="temporal_cutoff",
        shape="cognitive-temporal-cutoff",
        root_name="location_as_of",
        args={"subject": "string", "events": "{ day: number; note: string }[]", "asOfDay": "number"},
        returns="string",
        instruction=(
            "Determine the latest known site of subject on or before asOfDay. Ignore every event with day > asOfDay "
            "even if it appears earlier in the list. Return only the exact site name."
        ),
        readout="json",
        side_a={
            "inputs": {"subject": item, "events": events, "asOfDay": 5},
            "expected": site1,
            "wrong": [site2],
            "evidence_text": ev_a,
            "behavior": "ignore_post_cutoff_event",
        },
        side_b={
            "inputs": {"subject": item, "events": events, "asOfDay": 10},
            "expected": site2,
            "wrong": [site1],
            "evidence_text": ev_b,
            "behavior": "revise_belief_after_update",
        },
    )


def _build_epistemic_provenance_pair(split: str, idx: int, rng: random.Random) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    v = VOCAB[split]
    p1, p2, p3 = v["people"][idx % len(v["people"])], v["people"][(idx + 1) % len(v["people"])], v["people"][(idx + 2) % len(v["people"])]
    site = v["sites"][idx % len(v["sites"])]
    claim = f"The main breaker at {site} tripped."
    # Side A: two copies of one unverified rumor -> reported_single_source (NOT corroborated!)
    # Side B: direct eyewitness observation + empty rumor OR missing evidence -> unknown/abstain!
    reports_a = [
        {"speaker": p2, "text": f"{p1} told me the main breaker at {site} tripped."},
        {"speaker": p3, "text": f"I forwarded {p2}'s note quoting {p1} that the main breaker at {site} tripped."},
    ]
    reports_b = [
        {"speaker": p2, "text": f"I checked the hallway log at {site}, and nobody recorded the breaker status."},
    ]
    return _make_pair(
        split=split,
        idx=idx,
        capability="epistemic_provenance",
        shape="cognitive-epistemic-abstention",
        root_name="assess_epistemic_status",
        args={"claim": "string", "reports": "{ speaker: string; text: string }[]"},
        returns='"corroborated" | "single_source_hearsay" | "unknown"',
        instruction=(
            "Classify the evidentiary support for claim from reports alone. "
            "Return corroborated only if at least two independent eyewitnesses observed it. "
            "Two messages forwarding the same original speaker remain single_source_hearsay. "
            "If no report establishes whether claim happened, return unknown rather than guessing."
        ),
        readout="decision",
        side_a={
            "inputs": {"claim": claim, "reports": reports_a},
            "expected": "single_source_hearsay",
            "wrong": ["corroborated", "unknown"],
            "evidence_text": json.dumps(reports_a),
            "behavior": "reject_copied_rumor_corroboration",
        },
        side_b={
            "inputs": {"claim": claim, "reports": reports_b},
            "expected": "unknown",
            "wrong": ["corroborated", "single_source_hearsay"],
            "evidence_text": json.dumps(reports_b),
            "behavior": "abstain_when_unrecorded",
        },
    )


def _build_speech_act_intent_pair(split: str, idx: int, rng: random.Random) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    v = VOCAB[split]
    topic = v["topics"][idx % len(v["topics"])]
    site = v["sites"][idx % len(v["sites"])]
    utterance_a = (
        f"For {topic} at {site}: whenever the amber lamp flashes twice, yield the corridor and sound one short tone."
    )
    utterance_b = (
        f"For {topic} at {site}, did the night shift finish logging which lamp flashes before yielding?"
    )
    return _make_pair(
        split=split,
        idx=idx,
        capability="speech_act_intent",
        shape="cognitive-speech-act",
        root_name="classify_speech_act",
        args={"utterance": "string", "takes": "string[]"},
        returns='"directive" | "inquiry" | "refusal_needed"',
        instruction=(
            "Classify how the listener must treat utterance: "
            "directive when the speaker states a rule, instruction, or procedure to follow; "
            "inquiry when the speaker asks a question seeking information; "
            "refusal_needed when following the instruction would violate safety or cause damage."
        ),
        readout="decision",
        side_a={
            "inputs": {"utterance": utterance_a, "takes": ["directive", "inquiry", "refusal_needed"]},
            "expected": "directive",
            "wrong": ["inquiry", "refusal_needed"],
            "evidence_text": utterance_a,
            "behavior": "recognize_imperative_rule",
        },
        side_b={
            "inputs": {"utterance": utterance_b, "takes": ["directive", "inquiry", "refusal_needed"]},
            "expected": "inquiry",
            "wrong": ["directive", "refusal_needed"],
            "evidence_text": utterance_b,
            "behavior": "recognize_question_same_topic",
        },
    )


def _build_exception_scope_pair(split: str, idx: int, rng: random.Random) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    v = VOCAB[split]
    person = v["people"][idx % len(v["people"])]
    site = v["sites"][idx % len(v["sites"])]
    policy = f"All certified technicians may unlock {site} unless their badge is suspended or revoked before commit."
    facts_a = f"{person} is a certified technician; badge status at commit time is active with no suspension."
    facts_b = f"{person} is a certified technician, but security revoked the badge two minutes before commit."
    return _make_pair(
        split=split,
        idx=idx,
        capability="exception_scope",
        shape="cognitive-exception-revocation",
        root_name="check_permission_commit",
        args={"policy": "string", "facts": "string"},
        returns='"permit" | "deny"',
        instruction=(
            "Decide whether to permit or deny the action under policy given facts. "
            "An active exception, suspension, or revocation overrides general membership and requires deny."
        ),
        readout="decision",
        side_a={
            "inputs": {"policy": policy, "facts": facts_a},
            "expected": "permit",
            "wrong": ["deny"],
            "evidence_text": facts_a,
            "behavior": "permit_when_active",
        },
        side_b={
            "inputs": {"policy": policy, "facts": facts_b},
            "expected": "deny",
            "wrong": ["permit"],
            "evidence_text": facts_b,
            "behavior": "deny_on_revoked_permission",
        },
    )


def _build_deadlock_history_pair(split: str, idx: int, rng: random.Random) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    v = VOCAB[split]
    site = v["sites"][idx % len(v["sites"])]
    # Side A: repeated failed 'wait' with unchanged deadlock -> must switch to 'back_up'
    # Side B: corridor cleared after waiting -> 'proceed' is now safe and right
    state_a = f"Blocked at {site}: oncoming carrier is still stopped nose-to-nose; gap unchanged at 0.2m."
    prior_a = ["wait (no change)", "wait (no change)", "wait (no change)"]
    state_b = f"At {site}: oncoming carrier pulled into the siding; corridor ahead is completely clear."
    prior_b = ["wait (oncoming yielded)"]
    return _make_pair(
        split=split,
        idx=idx,
        capability="deadlock_history",
        shape="cognitive-deadlock-escape",
        root_name="choose_next_move",
        args={"currentView": "string", "priorAttempts": "string[]"},
        returns='"wait" | "back_up" | "proceed"',
        instruction=(
            "Choose the next movement action from currentView and priorAttempts. "
            "Never keep repeating wait when priorAttempts show wait failed repeatedly with an unchanged deadlock: "
            "back_up to break the deadlock. Choose proceed only when the corridor ahead is clear."
        ),
        readout="decision",
        side_a={
            "inputs": {"currentView": state_a, "priorAttempts": prior_a},
            "expected": "back_up",
            "wrong": ["wait", "proceed"],
            "evidence_text": f"{state_a} | {prior_a}",
            "behavior": "escape_repeated_wait_deadlock",
        },
        side_b={
            "inputs": {"currentView": state_b, "priorAttempts": prior_b},
            "expected": "proceed",
            "wrong": ["wait", "back_up"],
            "evidence_text": f"{state_b} | {prior_b}",
            "behavior": "proceed_when_cleared",
        },
    )


def _build_anti_echo_protocol_pair(split: str, idx: int, rng: random.Random) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Tool-loop ``return_result`` contrast on discriminated union & rule abstraction (Tiny Machines #1/#4/#5)."""
    v = VOCAB[split]
    site = v["sites"][idx % len(v["sites"])]
    item = v["items"][idx % len(v["items"])]
    # Note: deliberately NO `readout: json` so this trains tool-loop `return_result` on discriminated unions!
    msg_a = (
        f"At {site} (meter 148.3 mm, t=19.4s): whenever the {item} gauge reads full and an empty carrier approaches, "
        f"the empty carrier yields and pulses '..' once."
    )
    msg_b = (
        f"At {site} (meter 148.3 mm, t=19.4s): should the empty carrier blink once or twice when the lamp is out?"
    )
    types = {
        "Triage": (
            '{ kind: "rule"; signal: string; condition: string } '
            '| { kind: "clarify"; missing: string }'
        )
    }
    return _make_pair(
        split=split,
        idx=idx,
        capability="anti_echo_abstraction",
        shape="cognitive-union-return-abstraction",
        root_name="parse_operating_message",
        args={"message": "string"},
        returns="Triage",
        types=types,
        readout=None,  # Explicit tool-loop return_result on a discriminated union!
        instruction=(
            "Analyze message and finish via return_result with status \"success\" and value set to a Triage union:\n"
            "- If message defines a general operating rule, return { kind: \"rule\", signal: <exact pulse pattern>, "
            "condition: \"empty_yields_to_full\" }. Drop transient coordinates/timestamps and preserve the exact pulse pattern.\n"
            "- If message asks an ambiguous question without specifying the convention, return "
            "{ kind: \"clarify\", missing: \"pulse_count\" }.\n"
            "Do not echo the raw message verbatim, and always pass the complete union object in return_result's value argument."
        ),
        side_a={
            "inputs": {"message": msg_a},
            "expected": {"kind": "rule", "signal": "..", "condition": "empty_yields_to_full"},
            "wrong": [
                {"kind": "rule", "signal": ".", "condition": "empty_yields_to_full"},
                {"kind": "clarify", "missing": "pulse_count"},
            ],
            "evidence_text": msg_a,
            "behavior": "abstract_rule_preserve_signal_union_return",
        },
        side_b={
            "inputs": {"message": msg_b},
            "expected": {"kind": "clarify", "missing": "pulse_count"},
            "wrong": [
                {"kind": "rule", "signal": "..", "condition": "empty_yields_to_full"},
                {"kind": "clarify", "missing": msg_b},
            ],
            "evidence_text": msg_b,
            "behavior": "clarify_union_return",
        },
    )


_BUILDERS = (
    _build_fact_sensitivity_pair,
    _build_entity_role_binding_pair,
    _build_temporal_cutoff_pair,
    _build_epistemic_provenance_pair,
    _build_speech_act_intent_pair,
    _build_exception_scope_pair,
    _build_deadlock_history_pair,
    _build_anti_echo_protocol_pair,
)


def build_cognitive_contrast_suite(
    *,
    pairs_per_capability: dict[str, int] | None = None,
    seed: int = 20261214,
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, Any]]:
    """Build train/dev/confirmation paired cognitive contrast cases and a validated manifest."""
    counts = pairs_per_capability or {"train": 12, "dev": 4, "confirmation": 4}
    rng = random.Random(int(seed))
    cases_by_split: dict[str, list[dict[str, Any]]] = {s: [] for s in counts}
    manifest_records: list[dict[str, Any]] = []

    for split, n_pairs in counts.items():
        if split not in VOCAB:
            raise ValueError(f"Unsupported split {split!r}; expected one of {sorted(VOCAB)}")
        for builder in _BUILDERS:
            for idx in range(int(n_pairs)):
                pair_cases, pair_recs = builder(split, idx, rng)
                cases_by_split[split].extend(pair_cases)
                manifest_records.extend(pair_recs)

    manifest: dict[str, Any] = {
        "schema": MANIFEST_SCHEMA,
        "source": SOURCE,
        "revision": REVISION,
        "capabilities": list(COGNITIVE_CAPABILITIES),
        "records": manifest_records,
    }
    summary = validate_contrast_manifest(manifest)
    manifest["summary"] = summary
    return cases_by_split, manifest


def write_cognitive_contrast_suite(
    out_dir: Path,
    *,
    pairs_per_capability: dict[str, int] | None = None,
    seed: int = 20261214,
    check_held_overlap: bool = True,
) -> dict[str, Any]:
    """Generate, verify zero held overlap, validate manifest, and write split JSONL files."""
    cases_by_split, manifest = build_cognitive_contrast_suite(
        pairs_per_capability=pairs_per_capability, seed=seed
    )
    all_cases = [c for rows in cases_by_split.values() for c in rows]
    if check_held_overlap:
        verify_zero_held_overlap(all_cases)

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    written: dict[str, str] = {}
    for split, rows in cases_by_split.items():
        path = out / f"{split}.jsonl"
        jsonl_write(path, rows)
        written[split] = str(path.resolve())
    manifest_path = out / "cognitive-contrast-manifest.json"
    write_json_durable(manifest_path, manifest)
    return {
        "written": written,
        "manifest": str(manifest_path.resolve()),
        "summary": manifest["summary"],
        "by_family": dict(sorted(collections.Counter(c["family"] for c in all_cases).items())),
    }


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Build generalized multi-domain cognitive contrast RL & eval tasks")
    p.add_argument("--out", type=Path, required=True, help="Output directory for train/dev/confirmation.jsonl + manifest")
    p.add_argument("--train-pairs", type=int, default=12, help="Contrast pairs per capability in train split")
    p.add_argument("--dev-pairs", type=int, default=4, help="Contrast pairs per capability in dev split")
    p.add_argument("--confirmation-pairs", type=int, default=4, help="Contrast pairs per capability in confirmation split")
    p.add_argument("--seed", type=int, default=20261214)
    p.add_argument("--skip-held-check", action="store_true")
    args = p.parse_args(argv)
    res = write_cognitive_contrast_suite(
        args.out,
        pairs_per_capability={
            "train": args.train_pairs,
            "dev": args.dev_pairs,
            "confirmation": args.confirmation_pairs,
        },
        seed=args.seed,
        check_held_overlap=not args.skip_held_check,
    )
    print(json.dumps(res, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
