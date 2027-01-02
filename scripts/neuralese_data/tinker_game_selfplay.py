#!/usr/bin/env python3
"""Multi-Agent Swarm Self-Play Evolution & ``natlang evolve`` Training Integration for the 120-World Game Arena Suite.

Orchestrates competitive multi-agent self-play across all 10 game-engine families (120 worlds) in
``applications/selfplay-arenas`` with direct ``natlang evolve`` and Thinking Machines Tinker API integration:

  - ``build-tasks``: Materialize ``natlang evolve`` task suites (``train``, ``sanity``, ``holdout``) and starter
                     faction workspaces for all 120 worlds via ``applications/selfplay-arenas/core/build-tasks.mjs``.
  - ``swarm-step``:  Run one or more multi-faction swarm self-play generations across sampled worlds. Multiple
                     competing faction codebases evolve in parallel (via ``natlang evolve run`` or direct Tinker
                     Architect calls editing ``doctrine.ts`` + ``worker_directives.json``), compete in paired matches
                     against BOTH frozen baselines AND rival evolved lineages, update a persistent Elo league ledger,
                     and export split-isolated verified episodes (``natlang.game-selfplay-episode/v1``) into a
                     dedicated experimental collection (per ``docs/RESEARCH_OPERATIONS.md``).
  - ``evolve-run``:  Run ``natlang evolve run domains/game-arenas`` on a selected world slice using Tinker profiles
                     (``tinker-inkling`` executor + ``tinker-inkling-architect`` architect) with automatic holdout
                     learning protection (``--no-architect`` on ``holdout``).
  - ``elo-report``:  Print the persistent Elo leaderboard and full 10-family breakdown across the game arena suite.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import math
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import AbstractSet, Any, Mapping, Sequence

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]
for _extra in (str(REPO_ROOT / "training" / "neuralese"), str(REPO_ROOT), str(HERE)):
    if _extra not in sys.path:
        sys.path.insert(0, _extra)

try:
    from natlang_neuralese.common.paths import root as _logical_root
except Exception:
    _logical_root = None

from natlang_neuralese.common.jsonio import write_json_durable

# --------------------------------------------------------------------------- Constants & Catalog

SCHEMA_SELFPLAY_EPISODE = "natlang.game-selfplay-episode/v1"
SCHEMA_LEAGUE_STATE = "natlang.game-selfplay-league/v1"
SCHEMA_LEAGUE_EVENT = "natlang.game-selfplay-league-event/v1"

TINKER_OAI_BASE_URL = "https://tinker.thinkingmachines.dev/services/tinker-prod/oai/api/v1"
TINKER_FREE_MODEL = "thinkingmachines/Inkling-2-Mini:peft:65536:free"
TINKER_FAST_PROXY = "http://127.0.0.1:18710"
TINKER_ARCH_PROXY = "http://127.0.0.1:18711"

DEFAULT_EXECUTOR_PROFILE = "tinker-inkling"
DEFAULT_ARCHITECT_PROFILE = "tinker-inkling-architect"
DEFAULT_COLLECTION_NAME = "experimental/game-selfplay-arenas"
DEFAULT_ELO_RATING = 1200.0
DEFAULT_ELO_K_FACTOR = 24.0
WEAK_WORKER_DIRECTIVE_CHAR_BUDGET = 360

VALID_SPLITS: tuple[str, ...] = ("train", "sanity", "holdout")

ARENAS_ROOT = REPO_ROOT / "applications" / "selfplay-arenas"
BUILD_TASKS_SCRIPT = ARENAS_ROOT / "core" / "build-tasks.mjs"
VERIFY_MATCH_SCRIPT = ARENAS_ROOT / "core" / "verify-match.mjs"
REGISTRY_SCRIPT = ARENAS_ROOT / "core" / "registry.mjs"
HARNESS_SCRIPT = ARENAS_ROOT / "core" / "harness.mjs"
DEFAULT_DOMAIN_DIR = REPO_ROOT / "domains" / "game-arenas"
DEFAULT_TASKS_DIR = DEFAULT_DOMAIN_DIR / "tasks"
DEFAULT_WORKSPACES_DIR = ARENAS_ROOT / "workspaces"

DEFAULT_REWARD_WEIGHTS: dict[str, float] = {
    "win_bonus": 0.40,
    "normalized_objective_margin": 0.30,
    "legality_score": 0.15,
    "worker_delegation_efficiency": 0.15,
}

# Canonical 20 game-engine families matching applications/selfplay-arenas/core/registry.mjs & build-tasks.mjs
FAMILY_CATALOG: tuple[dict[str, Any], ...] = (
    {
        "id": "grand-strategy-hex",
        "title": "Grand Strategy Hex",
        "genre": "4X / Continental Strategy",
        "packages": ("spatial-grand-strategy", "swarm-delegation"),
    },
    {
        "id": "guild-markets",
        "title": "Guild Markets",
        "genre": "Economic / Order-Book Trade",
        "packages": ("market-and-colony-economy", "swarm-delegation"),
    },
    {
        "id": "fleet-armada",
        "title": "Fleet Armada",
        "genre": "Tactical Orbital Fleet Warfare",
        "packages": ("spatial-grand-strategy", "swarm-delegation"),
    },
    {
        "id": "colony-frontier",
        "title": "Colony Frontier",
        "genre": "Survival Logistics & Raid Defense",
        "packages": ("market-and-colony-economy", "swarm-delegation"),
    },
    {
        "id": "syndicate-espionage",
        "title": "Syndicate Espionage",
        "genre": "Covert Ops & Information Warfare",
        "packages": ("stealth-and-info-warfare", "swarm-delegation"),
    },
    {
        "id": "dungeon-lords",
        "title": "Dungeon Lords",
        "genre": "Asymmetric Overlord vs Guilds",
        "packages": ("asymmetric-coalition-politics", "swarm-delegation"),
    },
    {
        "id": "ecological-dominion",
        "title": "Ecological Dominion",
        "genre": "Multi-Species Food-Web Evolution",
        "packages": ("market-and-colony-economy", "swarm-delegation"),
    },
    {
        "id": "maritime-archipelago",
        "title": "Maritime Archipelago",
        "genre": "Naval Trade Winds & Privateering",
        "packages": ("spatial-grand-strategy", "swarm-delegation"),
    },
    {
        "id": "cyber-grid-wars",
        "title": "Cyber Grid Wars",
        "genre": "Asymmetric SOC Defense vs APT Swarms",
        "packages": ("stealth-and-info-warfare", "swarm-delegation"),
    },
    {
        "id": "civic-chronicle",
        "title": "Civic Chronicle",
        "genre": "City-State Politics & Coalition Councils",
        "packages": ("asymmetric-coalition-politics", "swarm-delegation"),
    },
    {
        "id": "rail-barons",
        "title": "Rail Barons",
        "genre": "Transcontinental Rail Auctions & Freight Futures",
        "packages": ("market-and-colony-economy", "swarm-delegation"),
    },
    {
        "id": "arcane-conclave",
        "title": "Arcane Conclave",
        "genre": "Leyline Flow Grids, Spell Trees & Paradox Cataclysms",
        "packages": ("asymmetric-coalition-politics", "swarm-delegation"),
    },
    {
        "id": "orbital-megastructure",
        "title": "Orbital Megastructure",
        "genre": "Dyson-Swarm Engineering & Kessler Debris Logistics",
        "packages": ("spatial-grand-strategy", "swarm-delegation"),
    },
    {
        "id": "nomad-steppe",
        "title": "Nomad Steppe",
        "genre": "Migratory Pasture Ecology, Blood Oaths & Kurultai",
        "packages": ("spatial-grand-strategy", "swarm-delegation"),
    },
    {
        "id": "bio-lab-crisis",
        "title": "Bio-Lab Crisis",
        "genre": "Asymmetric Global Bio-Containment vs Pathogen Swarms",
        "packages": ("asymmetric-coalition-politics", "swarm-delegation"),
    },
    {
        "id": "causal-alchemy-lab",
        "title": "Causal Alchemy Lab",
        "genre": "Scientific Discovery & Pearl do()-Intervention SCM",
        "packages": ("scientific-causal-discovery", "swarm-delegation"),
    },
    {
        "id": "forensic-syndicate",
        "title": "Forensic Syndicate",
        "genre": "Constraint Deduction & Temporal-Spatial Alibi Graphs",
        "packages": ("formal-deduction-and-consensus", "swarm-delegation"),
    },
    {
        "id": "oracle-exchange",
        "title": "Oracle Exchange",
        "genre": "LMSR Prediction Markets & Correlated Information Aggregation",
        "packages": ("mechanism-design-and-negotiation", "swarm-delegation"),
    },
    {
        "id": "byzantine-mesh",
        "title": "Byzantine Mesh",
        "genre": "Adversarial Distributed BFT Consensus & Equivocation Slashing",
        "packages": ("formal-deduction-and-consensus", "swarm-delegation"),
    },
    {
        "id": "treaty-tribunal",
        "title": "Treaty Tribunal",
        "genre": "Multi-Issue Logrolling Diplomacy & Escrow Enforcement",
        "packages": ("mechanism-design-and-negotiation", "swarm-delegation"),
    },
    {
        "id": "tactical-board-gauntlet",
        "title": "Tactical Board Gauntlet",
        "genre": "Adversarial Combinatorial Board Games & Multi-Ply Search",
        "packages": ("algorithmic-search-and-optimization", "swarm-delegation"),
    },
    {
        "id": "foundry-scheduler",
        "title": "Foundry Scheduler",
        "genre": "DAG Job-Shop Scheduling, Bin-Packing & Congestion Routing",
        "packages": ("algorithmic-search-and-optimization", "swarm-delegation"),
    },
    {
        "id": "bug-bounty-duel",
        "title": "Bug Bounty Duel",
        "genre": "Red/Blue Differential Fuzzing, Counterexamples & Invariant Hardening",
        "packages": ("formal-deduction-and-consensus", "swarm-delegation"),
    },
    {
        "id": "drone-swarm-control",
        "title": "Drone Swarm Control",
        "genre": "Continuous 2D Kinematics, Noisy Radar & Pursuit-Evasion Control",
        "packages": ("algorithmic-search-and-optimization", "swarm-delegation"),
    },
    {
        "id": "spectrum-auction-house",
        "title": "Spectrum Auction House",
        "genre": "Combinatorial Package Auctions, Synergies & Bid Shading",
        "packages": ("mechanism-design-and-negotiation", "swarm-delegation"),
    },
    {
        "id": "kepler-observatory",
        "title": "Kepler Observatory",
        "genre": "Active Experimental Design & Nonlinear Dynamical-Law Discovery",
        "packages": ("scientific-causal-discovery", "swarm-delegation"),
    },
)

FAMILY_BY_ID: dict[str, dict[str, Any]] = {entry["id"]: entry for entry in FAMILY_CATALOG}
ENGINE_FAMILY_IDS: tuple[str, ...] = tuple(entry["id"] for entry in FAMILY_CATALOG)


# --------------------------------------------------------------------------- Environment & Durable IO Helpers


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def default_experimental_root() -> Path:
    """Resolve the experimental self-play output directory via logical roots (never polluting production mixes)."""
    if _logical_root is not None:
        try:
            return _logical_root("data_nvme") / "experimental" / "game-selfplay-arenas"
        except Exception:
            pass
    xdg_data = Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share"))).expanduser()
    return xdg_data / "natlang" / "data" / "experimental" / "game-selfplay-arenas"


def find_dev_node_bin() -> str:
    """Locate the repo's official Node v24+ binary, falling back to PATH."""
    candidates = sorted((Path.home() / ".local" / "share" / "natlang-dev").glob("node-v24*/bin"))
    if candidates:
        candidate = candidates[-1] / "node"
        if candidate.is_file():
            return str(candidate)
    return shutil.which("node") or "node"


def git_commit_sha(repo_root: Path = REPO_ROOT) -> str:
    try:
        out = subprocess.check_output(
            ["git", "-C", str(repo_root), "rev-parse", "HEAD"],
            stderr=subprocess.DEVNULL,
            timeout=5,
        )
        return out.decode("utf-8").strip() or "unknown"
    except Exception:
        return "unknown"


def append_jsonl(path: Path, rows: Sequence[Mapping[str, Any]]) -> int:
    """Append compact UTF-8 JSONL rows to ``path``, creating parent dirs as needed."""
    path.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with path.open("a", encoding="utf-8", newline="\n") as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n")
            count += 1
    return count


def resolve_tinker_api_key(key_file: str | Path | None = None) -> str | None:
    """Resolve ``TINKER_API_KEY`` from env or standard key files without ever logging the secret."""
    if not key_file:
        env_val = os.environ.get("TINKER_API_KEY", "").strip()
        if env_val:
            return env_val
    candidates = (
        [Path(key_file).expanduser()]
        if key_file
        else [
            Path.home() / ".config" / "natlang" / "tinker_api_key",
            Path.home() / "tinker",
            Path.home() / ".tinker",
            Path.home() / ".config" / "tinker" / "api_key",
        ]
    )
    for path in candidates:
        if not path.is_file():
            continue
        try:
            for raw_line in path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#"):
                    continue
                if "=" in line:
                    k, v = line.split("=", 1)
                    k = re.sub(r"^export\s+", "", k).strip()
                    if k == "TINKER_API_KEY":
                        return v.strip().strip("'\"")
                else:
                    return line.strip("'\"")
        except OSError:
            continue
    return None


def probe_http_health(endpoint: str, *, timeout_s: float = 1.5) -> dict[str, Any]:
    """Probe a local Tinker OpenAI proxy ``/health`` endpoint."""
    root_url = re.sub(r"/v1/?$", "", endpoint.rstrip("/"))
    url = f"{root_url}/health"
    req = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            if resp.status != 200:
                return {"ok": False, "endpoint": root_url, "status": resp.status}
            data = json.loads(resp.read().decode("utf-8", errors="replace") or "{}")
            return {"ok": True, "endpoint": root_url, "model": data.get("model"), "data": data}
    except Exception as exc:
        return {"ok": False, "endpoint": root_url, "error": str(exc)}


def resolve_tinker_endpoint(
    *,
    base_url: str | None = None,
    prefer_architect: bool = True,
    probe_local_proxy: bool = True,
    key_file: str | Path | None = None,
) -> dict[str, Any]:
    """Select local Tinker proxy (:18711 / :18710) when healthy, else direct Tinker OpenAI endpoint."""
    if base_url:
        cleaned = base_url.rstrip("/")
        if not cleaned.endswith("/v1"):
            cleaned = f"{cleaned}/v1"
        return {
            "mode": "explicit",
            "base_url": cleaned,
            "api_key": resolve_tinker_api_key(key_file) or "tinker-local",
            "model": os.environ.get("TINKER_DIRECT_MODEL", TINKER_FREE_MODEL),
        }
    if probe_local_proxy:
        proxy_url = (
            os.environ.get("TINKER_ARCHITECT_URL", TINKER_ARCH_PROXY)
            if prefer_architect
            else os.environ.get("TINKER_PROXY_URL", TINKER_FAST_PROXY)
        )
        health = probe_http_health(proxy_url)
        if health.get("ok"):
            root_url = str(health["endpoint"]).rstrip("/")
            return {
                "mode": "proxy",
                "base_url": f"{root_url}/v1",
                "api_key": "tinker-proxy",
                "model": str(health.get("model") or TINKER_FREE_MODEL),
            }
    api_key = resolve_tinker_api_key(key_file)
    return {
        "mode": "direct",
        "base_url": os.environ.get("TINKER_OAI_BASE_URL", TINKER_OAI_BASE_URL).rstrip("/"),
        "api_key": api_key,
        "model": os.environ.get("TINKER_DIRECT_MODEL", TINKER_FREE_MODEL),
    }


def validate_split(split: str) -> str:
    norm = str(split or "").strip().lower()
    if norm not in VALID_SPLITS:
        raise ValueError(f"Invalid split {split!r}; expected one of {VALID_SPLITS}")
    return norm


# --------------------------------------------------------------------------- Core Pure-Python Functions


def expected_score(rating_a: float, rating_b: float) -> float:
    """Standard logistic Elo expected score for player A against player B."""
    ra = float(rating_a)
    rb = float(rating_b)
    if not (math.isfinite(ra) and math.isfinite(rb)):
        raise ValueError(f"Ratings must be finite, got rating_a={rating_a!r}, rating_b={rating_b!r}")
    return 1.0 / (1.0 + math.pow(10.0, (rb - ra) / 400.0))


def _extract_standing_pair(item: Mapping[str, Any] | Sequence[Any]) -> tuple[str, float]:
    if isinstance(item, Mapping):
        comp_id = item.get("competitor_id") or item.get("factionId") or item.get("faction_id") or item.get("id")
        if not comp_id:
            raise ValueError(f"Standing entry missing competitor identifier: {item!r}")
        raw_score = item.get("score")
        if raw_score is None:
            raise ValueError(f"Standing entry for {comp_id!r} missing score")
        score = float(raw_score)
    elif isinstance(item, (tuple, list)) and len(item) >= 2:
        comp_id = str(item[0])
        score = float(item[1])
    else:
        raise ValueError(f"Unsupported standing item: {item!r}")
    if not math.isfinite(score):
        raise ValueError(f"Non-finite score for {comp_id!r}: {score!r}")
    return str(comp_id), score


def compute_elo_update(
    ratings: Mapping[str, float],
    standings: Sequence[Mapping[str, Any] | Sequence[Any]],
    *,
    k_factor: float = DEFAULT_ELO_K_FACTOR,
    default_rating: float = DEFAULT_ELO_RATING,
    tie_eps: float = 1e-9,
) -> dict[str, float]:
    """Compute zero-sum pairwise multiplayer Elo updates for 2..N competitors.

    Matches ``applications/selfplay-arenas/core/league.mjs:updateMultiplayerElo``:
    every unordered pair ``(i, j)`` contributes ``(k_factor / (n - 1)) * (actual - expected)``,
    so 2-player matches use the full ``k_factor`` and N-player matches keep total delta bounded and
    strictly zero-sum (``sum(deltas) == 0.0``). Untouched entries in ``ratings`` are preserved.
    """
    k = float(k_factor)
    base_rating = float(default_rating)
    if not (math.isfinite(k) and k >= 0.0):
        raise ValueError(f"k_factor must be finite and >= 0, got {k_factor!r}")
    if not math.isfinite(base_rating):
        raise ValueError(f"default_rating must be finite, got {default_rating!r}")

    updated: dict[str, float] = {str(cid): float(val) for cid, val in ratings.items()}
    parsed = [_extract_standing_pair(row) for row in standings]
    n = len(parsed)
    if n < 2:
        for cid, _ in parsed:
            updated.setdefault(cid, base_rating)
        return updated

    seen: set[str] = set()
    for cid, _ in parsed:
        if cid in seen:
            raise ValueError(f"Duplicate competitor in standings: {cid!r}")
        seen.add(cid)
        updated.setdefault(cid, base_rating)

    deltas: dict[str, float] = {cid: 0.0 for cid, _ in parsed}
    pair_scale = k / float(n - 1)
    for i in range(n):
        id_a, score_a = parsed[i]
        ra = updated[id_a]
        for j in range(i + 1, n):
            id_b, score_b = parsed[j]
            rb = updated[id_b]
            diff = score_a - score_b
            if abs(diff) <= tie_eps:
                actual_a = 0.5
            elif diff > 0.0:
                actual_a = 1.0
            else:
                actual_a = 0.0
            exp_a = expected_score(ra, rb)
            delta_a = pair_scale * (actual_a - exp_a)
            deltas[id_a] += delta_a
            deltas[id_b] -= delta_a

    for cid, delta in deltas.items():
        updated[cid] = updated[cid] + delta
    return updated


def compute_game_reward(
    *,
    won: bool,
    candidate_score: float,
    rival_top_score: float,
    baseline_score: float | None = None,
    actions_applied: int = 0,
    actions_rejected: int = 0,
    delegations: int = 0,
    ticks_played: int = 1,
    type_errors: int = 0,
    runtime_errors: int = 0,
    illegal_action_hard_fail: bool = False,
    directive_max_chars: int = 0,
    weights: Mapping[str, float] | None = None,
) -> dict[str, Any]:
    """Compute composite game objective reward in ``[0.0, 1.0]``.

    Composite formula:
        ``win_bonus + normalized_objective_margin + legality_score + worker_delegation_efficiency - error_penalty``

    Hard-zero gates:
      - Any ``type_errors > 0`` -> reward ``0.0`` (``zero_reason="typecheck_failed"``).
      - All actions illegal (``actions_applied == 0 and actions_rejected > 0``) -> reward ``0.0``
        (``zero_reason="all_actions_illegal"``).
      - When ``illegal_action_hard_fail=True``, any ``actions_rejected > 0`` -> reward ``0.0``
        (``zero_reason="illegal_action"``).
    """
    eff_weights = dict(DEFAULT_REWARD_WEIGHTS)
    if weights is not None:
        for key in DEFAULT_REWARD_WEIGHTS:
            if key in weights:
                val = float(weights[key])
                if not math.isfinite(val) or val < 0.0:
                    raise ValueError(f"Weight {key!r} must be finite and >= 0, got {val!r}")
                eff_weights[key] = val
    w_sum = sum(eff_weights.values())
    if w_sum <= 0.0:
        raise ValueError("Reward weights must sum to a positive number")
    eff_weights = {k: v / w_sum for k, v in eff_weights.items()}

    cand_s = float(candidate_score)
    rival_s = float(rival_top_score)
    if not (math.isfinite(cand_s) and math.isfinite(rival_s)):
        raise ValueError("candidate_score and rival_top_score must be finite")
    base_s = float(baseline_score) if baseline_score is not None else None
    if base_s is not None and not math.isfinite(base_s):
        raise ValueError("baseline_score must be finite when provided")

    applied = max(0, int(actions_applied))
    rejected = max(0, int(actions_rejected))
    del_count = max(0, int(delegations))
    ticks = max(1, int(ticks_played))
    t_errs = max(0, int(type_errors))
    r_errs = max(0, int(runtime_errors))
    max_dir_chars = max(0, int(directive_max_chars))

    beat_baseline = (cand_s > base_s + 1e-6) if base_s is not None else None
    improvement = round(cand_s - base_s, 4) if base_s is not None else None

    zero_reason: str | None = None
    if t_errs > 0:
        zero_reason = "typecheck_failed"
    elif rejected > 0 and applied == 0:
        zero_reason = "all_actions_illegal"
    elif illegal_action_hard_fail and rejected > 0:
        zero_reason = "illegal_action"

    if zero_reason is not None:
        return {
            "reward": 0.0,
            "components": {
                "win_bonus": 0.0,
                "normalized_objective_margin": 0.0,
                "legality_score": 0.0,
                "worker_delegation_efficiency": 0.0,
                "error_penalty": 0.0,
            },
            "weights": {k: round(v, 4) for k, v in eff_weights.items()},
            "zero_gated": True,
            "zero_reason": zero_reason,
            "beat_baseline": beat_baseline,
            "improvement_over_baseline": improvement,
        }

    # 1. Win bonus
    win_bonus = 1.0 if won else 0.0

    # 2. Normalized objective margin in [0.0, 1.0], strictly monotonic in candidate_score
    scale = max(1.0, abs(rival_s), abs(cand_s))
    raw_margin = max(-1.0, min(1.0, (cand_s - rival_s) / scale))
    normalized_objective_margin = 0.5 * (raw_margin + 1.0)

    # 3. Legality score
    total_actions = applied + rejected
    legality_score = (applied / float(total_actions)) if total_actions > 0 else 0.0

    # 4. Worker delegation efficiency: rewards active, well-paced delegation with concise directives (<= 360 chars)
    if del_count == 0:
        delegation_eff = 0.0
    else:
        target_min = max(1.0, min(4.0, ticks * 0.2))
        coverage = min(1.0, del_count / target_min)
        rate = del_count / float(ticks)
        # Penalize excessive per-tick delegation spam beyond 2.0/tick (harness cap)
        cadence_factor = 1.0 if rate <= 2.0 else max(0.25, 1.0 - 0.25 * (rate - 2.0))
        # Weak workers read the first 360 chars cleanly and degrade on bloated directives
        conciseness_factor = (
            1.0
            if max_dir_chars <= WEAK_WORKER_DIRECTIVE_CHAR_BUDGET
            else max(0.4, 1.0 - (max_dir_chars - WEAK_WORKER_DIRECTIVE_CHAR_BUDGET) / 600.0)
        )
        delegation_eff = max(0.0, min(1.0, coverage * cadence_factor * conciseness_factor))

    # 5. Runtime error penalty
    error_penalty = min(0.6, 0.15 * float(r_errs))

    raw_reward = (
        eff_weights["win_bonus"] * win_bonus
        + eff_weights["normalized_objective_margin"] * normalized_objective_margin
        + eff_weights["legality_score"] * legality_score
        + eff_weights["worker_delegation_efficiency"] * delegation_eff
        - error_penalty
    )
    reward = round(max(0.0, min(1.0, raw_reward)), 4)

    return {
        "reward": reward,
        "components": {
            "win_bonus": round(win_bonus, 4),
            "normalized_objective_margin": round(normalized_objective_margin, 4),
            "legality_score": round(legality_score, 4),
            "worker_delegation_efficiency": round(delegation_eff, 4),
            "error_penalty": round(error_penalty, 4),
        },
        "weights": {k: round(v, 4) for k, v in eff_weights.items()},
        "zero_gated": False,
        "zero_reason": None,
        "beat_baseline": beat_baseline,
        "improvement_over_baseline": improvement,
    }


def select_swarm_matchups(
    candidates: Sequence[str],
    *,
    baselines: Sequence[str] = ("weak_baseline", "balanced_baseline"),
    ratings: Mapping[str, float] | None = None,
    factions_per_match: int = 2,
    peer_pairs_per_candidate: int = 2,
    seed: int = 42,
) -> list[dict[str, Any]]:
    """Build paired multi-agent matchups combining frozen baseline anchors AND peer self-play.

    Guarantees:
      1. Every candidate faces frozen baseline opponent(s) (``match_kind="baseline_anchor"``) so
         absolute progress is always measured against non-drifting anchors.
      2. When 2+ candidates exist, every candidate also faces rival evolved codebases
         (``match_kind="peer_selfplay"``), blending Swiss nearest-Elo pairing with seeded random
         cross-pairing to expose rock-paper-scissors strategy cycles.
    """
    unique_candidates: list[str] = []
    for c in candidates:
        cs = str(c).strip()
        if cs and cs not in unique_candidates:
            unique_candidates.append(cs)
    if not unique_candidates:
        return []

    seats = max(2, int(factions_per_match))
    clean_baselines = [str(b).strip() for b in baselines if str(b).strip()]
    elo_map = {cid: float((ratings or {}).get(cid, DEFAULT_ELO_RATING)) for cid in unique_candidates}
    rng = random.Random(int(seed))

    matchups: list[dict[str, Any]] = []
    match_seq = 0

    # 1. Baseline-anchored matchups for every candidate
    if clean_baselines:
        for cand in unique_candidates:
            if seats == 2:
                for base_id in clean_baselines:
                    match_seq += 1
                    matchups.append(
                        {
                            "matchup_id": f"m{match_seq:04d}-anchor-{cand}-vs-{base_id}",
                            "match_kind": "baseline_anchor",
                            "focal_candidate": cand,
                            "participants": [cand, base_id],
                            "opponent_ids": [base_id],
                            "seed": int(seed) + match_seq * 17,
                        }
                    )
            else:
                # Multi-faction anchor match: seat 0 is focal candidate, remaining seats are frozen baselines
                opponents: list[str] = []
                for idx in range(seats - 1):
                    base_name = clean_baselines[idx % len(clean_baselines)]
                    label = base_name if idx < len(clean_baselines) else f"{base_name}#s{idx + 1}"
                    opponents.append(label)
                match_seq += 1
                matchups.append(
                    {
                        "matchup_id": f"m{match_seq:04d}-anchor-{cand}",
                        "match_kind": "baseline_anchor",
                        "focal_candidate": cand,
                        "participants": [cand, *opponents],
                        "opponent_ids": opponents,
                        "seed": int(seed) + match_seq * 17,
                    }
                )

    # 2. Peer self-play matchups (Swiss nearest-Elo + seeded exploration to catch cycles)
    if len(unique_candidates) >= 2 and peer_pairs_per_candidate > 0:
        seen_groups: set[tuple[str, ...]] = set()
        peer_count_by_cand: dict[str, int] = {c: 0 for c in unique_candidates}

        for cand in unique_candidates:
            others = [o for o in unique_candidates if o != cand]
            # Sort rivals by Elo proximity with deterministic tie-breaking
            swiss_sorted = sorted(others, key=lambda o: (abs(elo_map[o] - elo_map[cand]), o))
            shuffled = list(others)
            rng.shuffle(shuffled)

            # Interleave Swiss-nearest rivals and random cross-lineage rivals
            ordered_rivals: list[str] = []
            for pair in zip(swiss_sorted, shuffled):
                for item in pair:
                    if item not in ordered_rivals:
                        ordered_rivals.append(item)
            for item in swiss_sorted:
                if item not in ordered_rivals:
                    ordered_rivals.append(item)

            needed_opps = seats - 1
            attempts = 0
            while peer_count_by_cand[cand] < peer_pairs_per_candidate and attempts < max(4, len(ordered_rivals) * 2):
                attempts += 1
                if len(others) >= needed_opps:
                    start = (attempts - 1) % len(ordered_rivals)
                    rotated = ordered_rivals[start:] + ordered_rivals[:start]
                    opps = rotated[:needed_opps]
                else:
                    # Fill any leftover seats in >N-seat games with frozen baselines
                    opps = list(others)
                    pad_idx = 0
                    while len(opps) < needed_opps:
                        base_name = clean_baselines[pad_idx % len(clean_baselines)] if clean_baselines else "balanced_baseline"
                        label = base_name if base_name not in opps else f"{base_name}#p{pad_idx + 1}"
                        opps.append(label)
                        pad_idx += 1

                group_key = tuple(sorted([cand, *opps]))
                if group_key in seen_groups:
                    continue
                seen_groups.add(group_key)
                match_seq += 1
                participants = [cand, *opps]
                matchups.append(
                    {
                        "matchup_id": f"m{match_seq:04d}-peer-{'-vs-'.join(participants)}",
                        "match_kind": "peer_selfplay",
                        "focal_candidate": cand,
                        "participants": participants,
                        "opponent_ids": opps,
                        "seed": int(seed) + 1000 + match_seq * 23,
                    }
                )
                for p in participants:
                    if p in peer_count_by_cand:
                        peer_count_by_cand[p] += 1

    return matchups


def format_evolve_task_spec(
    *,
    world_id: str,
    title: str,
    family: str,
    faction_id: str,
    faction_name: str,
    objective: str,
    workspace_dir: str | Path,
    split: str = "train",
    family_title: str | None = None,
    faction_count: int = 2,
    max_ticks: int = 30,
    verify_script: str | Path | None = None,
    tags: Sequence[str] = (),
    worker_mode: str = "sim",
    extra_metadata: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Build a ``natlang evolve``-compatible ``DomainTaskSpec`` dict matching ``build-tasks.mjs``."""
    clean_split = validate_split(split)
    fam_id = str(family).strip()
    if not fam_id:
        raise ValueError("family must be a non-empty string")
    wid = str(world_id).strip()
    if not wid:
        raise ValueError("world_id must be a non-empty string")

    fam_entry = FAMILY_BY_ID.get(fam_id)
    packages = list(fam_entry["packages"]) if fam_entry else ["swarm-delegation"]
    resolved_fam_title = family_title or (fam_entry["title"] if fam_entry else fam_id)
    verifier = str(Path(verify_script).resolve()) if verify_script else str(VERIFY_MATCH_SCRIPT.resolve())

    verify_cmd = ["node", verifier, "--world", wid, "--workspace", "."]
    if worker_mode and worker_mode != "sim":
        verify_cmd.extend(["--worker", str(worker_mode)])

    merged_tags: list[str] = []
    for t in (fam_id, "multi-agent", "self-play", "weak-model-delegation", *tags):
        ts = str(t).strip()
        if ts and ts not in merged_tags:
            merged_tags.append(ts)

    meta: dict[str, Any] = {
        "worldId": wid,
        "title": str(title),
        "family": fam_id,
        "factionId": str(faction_id),
        "factionCount": max(2, int(faction_count)),
        "maxTicks": max(1, int(max_ticks)),
    }
    if extra_metadata:
        meta.update(dict(extra_metadata))

    return {
        "id": f"game-arena:{wid}",
        "domain": "game-arenas",
        "taskFamily": fam_id,
        "sourceGroup": f"{fam_id}:{wid}",
        "split": clean_split,
        "sourceDir": str(Path(workspace_dir).resolve()),
        "packages": packages,
        "tags": merged_tags,
        "capabilities": [
            "diagnose-match-replay",
            "evolve-faction-doctrine",
            "direct-weak-worker-swarm",
            "verify-doctrine-in-match",
        ],
        "sandbox": "git",
        "verifierCommand": verify_cmd,
        "prompt": (
            f'You are the Commander Architect for {faction_name} in "{title}" ({resolved_fam_title}). '
            f"Read BRIEF.md, doctrine.ts, and worker_directives.json. Run the match verifier to diagnose why the "
            f"current weak baseline loses, then upgrade doctrine.ts and author sharp, concise worker_directives.json "
            f"rubrics (<{WEAK_WORKER_DIRECTIVE_CHAR_BUDGET} chars per role) so weaker worker specialists collaborate "
            f"effectively to win the game objective: {objective}. Re-run the verifier until ok=true."
        ),
        "metadata": meta,
    }


def export_selfplay_record(
    *,
    world_id: str,
    family: str,
    split: str,
    faction_id: str,
    lineage_id: str,
    generation: int,
    match_kind: str,
    participants: Sequence[str],
    seed: int,
    reward_info: Mapping[str, Any],
    won: bool,
    rank: int,
    candidate_score: float,
    rival_top_score: float,
    baseline_score: float | None = None,
    ticks_played: int = 0,
    standings: Sequence[Mapping[str, Any]] = (),
    telemetry: Mapping[str, Any] | None = None,
    elo_before: float = DEFAULT_ELO_RATING,
    elo_after: float = DEFAULT_ELO_RATING,
    doctrine: str = "",
    worker_directives: Mapping[str, str] | None = None,
    strategy: str = "",
    worker_mode: str = "sim",
    evolution_mode: str = "tinker-direct",
    model_id: str | None = None,
    collection: str = DEFAULT_COLLECTION_NAME,
    git_commit: str | None = None,
    metadata: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Construct a verified ``natlang.game-selfplay-episode/v1`` JSONL episode record.

    Explicitly tags ``split`` (``train`` | ``sanity`` | ``holdout``) and ``collection`` so downstream
    ``natlang evolve`` / Tinker RL pipelines preserve strict held-out isolation and provenance.
    """
    clean_split = validate_split(split)
    wid = str(world_id).strip()
    fam = str(family).strip()
    if not wid or not fam:
        raise ValueError("world_id and family must be non-empty")

    directives_clean = {str(k): str(v) for k, v in (worker_directives or {}).items()}
    doctrine_text = str(doctrine or "")
    codebase_fingerprint = hashlib.sha256(
        json.dumps(
            {"doctrine": doctrine_text, "worker_directives": directives_clean},
            sort_keys=True,
            ensure_ascii=False,
        ).encode("utf-8")
    ).hexdigest()

    reward_val = float(reward_info.get("reward", 0.0))
    if not math.isfinite(reward_val):
        raise ValueError(f"Non-finite reward in reward_info: {reward_val!r}")
    reward_val = round(max(0.0, min(1.0, reward_val)), 4)

    elo_pre = round(float(elo_before), 2)
    elo_post = round(float(elo_after), 2)
    elo_delta = round(elo_post - elo_pre, 2)
    episode_id = hashlib.sha256(
        f"{wid}|{fam}|{clean_split}|{lineage_id}|g{generation}|{match_kind}|{seed}|{','.join(participants)}".encode("utf-8")
    ).hexdigest()[:16]

    record: dict[str, Any] = {
        "schema": SCHEMA_SELFPLAY_EPISODE,
        "episode_id": f"sp-{episode_id}",
        "collection": str(collection or DEFAULT_COLLECTION_NAME),
        "split": clean_split,
        "task_id": f"game-arena:{wid}",
        "source_group": f"{fam}:{wid}",
        "world_id": wid,
        "family": fam,
        "faction_id": str(faction_id),
        "lineage_id": str(lineage_id),
        "generation": int(generation),
        "match_kind": str(match_kind),
        "participants": [str(p) for p in participants],
        "seed": int(seed),
        "won": bool(won),
        "passed": bool(won and not reward_info.get("zero_gated", False) and reward_val > 0.0),
        "rank": int(rank),
        "ticks_played": int(ticks_played),
        "candidate_score": round(float(candidate_score), 4),
        "rival_top_score": round(float(rival_top_score), 4),
        "baseline_score": round(float(baseline_score), 4) if baseline_score is not None else None,
        "reward": reward_val,
        "reward_components": dict(reward_info.get("components") or {}),
        "zero_gated": bool(reward_info.get("zero_gated", False)),
        "zero_reason": reward_info.get("zero_reason"),
        "elo_before": elo_pre,
        "elo_after": elo_post,
        "elo_delta": elo_delta,
        "standings": [dict(s) for s in standings],
        "telemetry": dict(telemetry or {}),
        "codebase": {
            "sha256": codebase_fingerprint,
            "doctrine": doctrine_text,
            "worker_directives": directives_clean,
            "strategy": str(strategy or ""),
            "directive_max_chars": max((len(v) for v in directives_clean.values()), default=0),
        },
        "provenance": {
            "git_commit": git_commit if git_commit is not None else git_commit_sha(),
            "timestamp_utc": utc_now_iso(),
            "worker_mode": str(worker_mode),
            "evolution_mode": str(evolution_mode),
            "model_id": model_id,
        },
    }
    if metadata:
        record["metadata"] = dict(metadata)
    return record


def write_selfplay_episodes(
    records: Sequence[Mapping[str, Any]],
    out_dir: str | Path,
    *,
    allowed_splits: Sequence[str] = VALID_SPLITS,
    excluded_ids: AbstractSet[str] = frozenset(),
) -> dict[str, Any]:
    """Write episode records to strictly split-isolated JSONL files (``episodes_<split>.jsonl``).

    Enforces:
      - Schema check (``natlang.game-selfplay-episode/v1``).
      - Split validity and ``allowed_splits`` gating (prevents writing holdout episodes when only train is permitted).
      - ``excluded_ids`` blocking on ``train`` records so held-out worlds or reserved IDs never leak into train JSONL.
      - Physical file separation: ``episodes_train.jsonl``, ``episodes_sanity.jsonl``, ``episodes_holdout.jsonl``.
    """
    allowed = {validate_split(s) for s in allowed_splits}
    target_dir = Path(out_dir)
    target_dir.mkdir(parents=True, exist_ok=True)

    buckets: dict[str, list[Mapping[str, Any]]] = defaultdict(list)
    skipped_excluded = 0
    for rec in records:
        if rec.get("schema") != SCHEMA_SELFPLAY_EPISODE:
            raise ValueError(f"Expected schema {SCHEMA_SELFPLAY_EPISODE!r}, got {rec.get('schema')!r}")
        split = validate_split(str(rec.get("split", "")))
        if split not in allowed:
            raise ValueError(
                f"Split isolation violation: episode {rec.get('episode_id')!r} has split={split!r}, "
                f"which is not in allowed_splits={sorted(allowed)}"
            )
        if split == "train" and excluded_ids:
            identifiers = {
                str(rec.get(k))
                for k in ("task_id", "world_id", "source_group", "episode_id")
                if rec.get(k) is not None
            }
            if identifiers & set(excluded_ids):
                skipped_excluded += 1
                continue
        buckets[split].append(rec)

    written_files: dict[str, str] = {}
    counts: dict[str, int] = {s: 0 for s in VALID_SPLITS}
    for split, split_records in buckets.items():
        path = target_dir / f"episodes_{split}.jsonl"
        counts[split] = append_jsonl(path, split_records)
        written_files[split] = str(path)

    return {
        "out_dir": str(target_dir),
        "counts": counts,
        "total_written": sum(counts.values()),
        "skipped_excluded": skipped_excluded,
        "files": written_files,
    }


# --------------------------------------------------------------------------- Persistent League Ledger


def empty_league_state(*, collection: str = DEFAULT_COLLECTION_NAME) -> dict[str, Any]:
    return {
        "schema": SCHEMA_LEAGUE_STATE,
        "collection": collection,
        "updated_at": utc_now_iso(),
        "total_matches": 0,
        "competitors": {},
        "families": {
            fam_id: {
                "title": FAMILY_BY_ID[fam_id]["title"],
                "genre": FAMILY_BY_ID[fam_id]["genre"],
                "matches": 0,
                "wins": 0,
                "reward_sum": 0.0,
            }
            for fam_id in ENGINE_FAMILY_IDS
        },
    }


def load_league_ledger(path: Path, *, collection: str = DEFAULT_COLLECTION_NAME) -> dict[str, Any]:
    if not path.is_file():
        return empty_league_state(collection=collection)
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        return empty_league_state(collection=collection)
    state = empty_league_state(collection=str(raw.get("collection") or collection))
    state["updated_at"] = raw.get("updated_at") or state["updated_at"]
    state["total_matches"] = int(raw.get("total_matches", 0))
    if isinstance(raw.get("competitors"), dict):
        state["competitors"] = raw["competitors"]
    if isinstance(raw.get("families"), dict):
        for fam_id, fstats in raw["families"].items():
            if isinstance(fstats, dict):
                state["families"][fam_id] = {
                    "title": fstats.get("title") or FAMILY_BY_ID.get(fam_id, {}).get("title", fam_id),
                    "genre": fstats.get("genre") or FAMILY_BY_ID.get(fam_id, {}).get("genre", "Custom"),
                    "matches": int(fstats.get("matches", 0)),
                    "wins": int(fstats.get("wins", 0)),
                    "reward_sum": float(fstats.get("reward_sum", 0.0)),
                }
    return state


def update_league_ledger(
    state: dict[str, Any],
    *,
    world_id: str,
    family: str,
    split: str,
    generation: int,
    match_kind: str,
    standings: Sequence[Mapping[str, Any]],
    rewards_by_competitor: Mapping[str, float] | None = None,
    k_factor: float = DEFAULT_ELO_K_FACTOR,
    history_path: Path | None = None,
) -> dict[str, tuple[float, float]]:
    """Apply one match result to the league state (global + per-family Elo) and optionally log to history JSONL."""
    clean_split = validate_split(split)
    competitors: dict[str, dict[str, Any]] = state.setdefault("competitors", {})
    families: dict[str, dict[str, Any]] = state.setdefault("families", {})
    if family not in families:
        families[family] = {
            "title": FAMILY_BY_ID.get(family, {}).get("title", family),
            "genre": FAMILY_BY_ID.get(family, {}).get("genre", "Custom"),
            "matches": 0,
            "wins": 0,
            "reward_sum": 0.0,
        }

    parsed = [_extract_standing_pair(s) for s in standings]
    if not parsed:
        return {}

    pre_ratings = {
        cid: float(competitors.get(cid, {}).get("elo", DEFAULT_ELO_RATING))
        for cid, _ in parsed
    }
    post_ratings = compute_elo_update(pre_ratings, parsed, k_factor=k_factor)

    pre_fam_ratings = {
        cid: float(competitors.get(cid, {}).get("family_elo", {}).get(family, DEFAULT_ELO_RATING))
        for cid, _ in parsed
    }
    post_fam_ratings = compute_elo_update(pre_fam_ratings, parsed, k_factor=k_factor)

    top_score = max(score for _, score in parsed)
    top_count = sum(1 for _, score in parsed if abs(score - top_score) <= 1e-9)

    transitions: dict[str, tuple[float, float]] = {}
    now = utc_now_iso()
    for cid, score in parsed:
        rec = competitors.setdefault(
            cid,
            {
                "competitor_id": cid,
                "elo": DEFAULT_ELO_RATING,
                "family_elo": {},
                "primary_family": family,
                "generation": int(generation),
                "matches": 0,
                "wins": 0,
                "losses": 0,
                "draws": 0,
                "reward_sum": 0.0,
                "best_reward": 0.0,
                "last_world_id": world_id,
                "updated_at": now,
            },
        )
        before = float(pre_ratings[cid])
        after = float(post_ratings[cid])
        transitions[cid] = (before, after)

        rec["elo"] = round(after, 2)
        rec.setdefault("family_elo", {})[family] = round(float(post_fam_ratings[cid]), 2)
        rec["generation"] = max(int(rec.get("generation", 0)), int(generation))
        rec["matches"] = int(rec.get("matches", 0)) + 1
        is_top = abs(score - top_score) <= 1e-9
        if is_top and top_count == 1:
            rec["wins"] = int(rec.get("wins", 0)) + 1
        elif is_top and top_count > 1:
            rec["draws"] = int(rec.get("draws", 0)) + 1
        else:
            rec["losses"] = int(rec.get("losses", 0)) + 1

        if rewards_by_competitor and cid in rewards_by_competitor:
            r_val = float(rewards_by_competitor[cid])
            rec["reward_sum"] = round(float(rec.get("reward_sum", 0.0)) + r_val, 4)
            rec["best_reward"] = round(max(float(rec.get("best_reward", 0.0)), r_val), 4)
        rec["last_world_id"] = world_id
        rec["updated_at"] = now

    state["total_matches"] = int(state.get("total_matches", 0)) + 1
    state["updated_at"] = now

    fam_entry = families[family]
    fam_entry["matches"] = int(fam_entry.get("matches", 0)) + 1
    if rewards_by_competitor:
        # Track focal / mean match reward for family breakdown
        r_vals = [float(v) for v in rewards_by_competitor.values()]
        if r_vals:
            fam_entry["reward_sum"] = round(float(fam_entry.get("reward_sum", 0.0)) + (sum(r_vals) / len(r_vals)), 4)
    if top_count == 1:
        winner_id = next(cid for cid, sc in parsed if abs(sc - top_score) <= 1e-9)
        if not winner_id.endswith("_baseline") and "baseline" not in winner_id:
            fam_entry["wins"] = int(fam_entry.get("wins", 0)) + 1

    if history_path is not None:
        append_jsonl(
            history_path,
            [
                {
                    "schema": SCHEMA_LEAGUE_EVENT,
                    "timestamp_utc": now,
                    "world_id": world_id,
                    "family": family,
                    "split": clean_split,
                    "generation": int(generation),
                    "match_kind": match_kind,
                    "standings": [{"competitor_id": cid, "score": sc} for cid, sc in parsed],
                    "elo_transitions": {
                        cid: {"before": round(b, 2), "after": round(a, 2), "delta": round(a - b, 2)}
                        for cid, (b, a) in transitions.items()
                    },
                }
            ],
        )

    return transitions


def summarize_league(state: Mapping[str, Any], *, family_filter: str | None = None) -> dict[str, Any]:
    """Compute structured leaderboard and 10-family breakdown from league state."""
    competitors_raw = state.get("competitors") or {}
    leaderboard: list[dict[str, Any]] = []
    for cid, rec in competitors_raw.items():
        if not isinstance(rec, Mapping):
            continue
        fam_elos = rec.get("family_elo") or {}
        if family_filter and family_filter not in fam_elos and rec.get("primary_family") != family_filter:
            continue
        matches = int(rec.get("matches", 0))
        wins = int(rec.get("wins", 0))
        losses = int(rec.get("losses", 0))
        draws = int(rec.get("draws", 0))
        reward_sum = float(rec.get("reward_sum", 0.0))
        rating = float(fam_elos[family_filter]) if (family_filter and family_filter in fam_elos) else float(rec.get("elo", DEFAULT_ELO_RATING))
        leaderboard.append(
            {
                "competitor_id": str(cid),
                "elo": round(rating, 1),
                "matches": matches,
                "wins": wins,
                "losses": losses,
                "draws": draws,
                "win_rate": round(wins / matches, 3) if matches > 0 else 0.0,
                "mean_reward": round(reward_sum / matches, 4) if matches > 0 else 0.0,
                "best_reward": round(float(rec.get("best_reward", 0.0)), 4),
                "generation": int(rec.get("generation", 0)),
                "primary_family": str(rec.get("primary_family") or ""),
                "last_world_id": str(rec.get("last_world_id") or ""),
            }
        )
    leaderboard.sort(key=lambda r: (-r["elo"], -r["win_rate"], r["competitor_id"]))

    families_raw = state.get("families") or {}
    family_ids = list(ENGINE_FAMILY_IDS) + [f for f in families_raw if f not in FAMILY_BY_ID]
    family_breakdown: list[dict[str, Any]] = []
    for fam_id in family_ids:
        if family_filter and fam_id != family_filter:
            continue
        fmeta = FAMILY_BY_ID.get(fam_id, {})
        fstats = families_raw.get(fam_id) or {}
        fam_competitors = [
            (cid, float(rec.get("family_elo", {}).get(fam_id, DEFAULT_ELO_RATING)))
            for cid, rec in competitors_raw.items()
            if isinstance(rec, Mapping) and fam_id in (rec.get("family_elo") or {})
        ]
        fam_matches = int(fstats.get("matches", 0))
        fam_wins = int(fstats.get("wins", 0))
        fam_reward_sum = float(fstats.get("reward_sum", 0.0))
        top_elo = round(max((e for _, e in fam_competitors), default=DEFAULT_ELO_RATING), 1)
        mean_elo = (
            round(sum(e for _, e in fam_competitors) / len(fam_competitors), 1)
            if fam_competitors
            else DEFAULT_ELO_RATING
        )
        top_leader = max(fam_competitors, key=lambda kv: kv[1])[0] if fam_competitors else "-"
        family_breakdown.append(
            {
                "family": fam_id,
                "title": str(fstats.get("title") or fmeta.get("title") or fam_id),
                "genre": str(fstats.get("genre") or fmeta.get("genre") or "Custom"),
                "competitors": len(fam_competitors),
                "matches": fam_matches,
                "evolved_win_rate": round(fam_wins / fam_matches, 3) if fam_matches > 0 else 0.0,
                "mean_reward": round(fam_reward_sum / fam_matches, 4) if fam_matches > 0 else 0.0,
                "top_elo": top_elo,
                "mean_elo": mean_elo,
                "leader": top_leader,
            }
        )

    return {
        "schema": SCHEMA_LEAGUE_STATE,
        "collection": state.get("collection", DEFAULT_COLLECTION_NAME),
        "updated_at": state.get("updated_at"),
        "total_matches": int(state.get("total_matches", 0)),
        "total_competitors": len(leaderboard),
        "leaderboard": leaderboard,
        "families": family_breakdown,
    }


def format_elo_report(summary: Mapping[str, Any], *, top_n: int = 25) -> str:
    """Render a clean plain-text leaderboard and 10-family breakdown."""
    lines = [
        f"Self-Play Arena Elo League ({summary.get('collection', DEFAULT_COLLECTION_NAME)})",
        f"Total matches: {summary.get('total_matches', 0)} | Competitors: {summary.get('total_competitors', 0)} | Updated: {summary.get('updated_at') or '-'}",
        "",
        "=== Leaderboard ===",
        f"{'#':>3}  {'Competitor':<30} {'Elo':>7} {'W-L-D':>11} {'Win%':>6} {'AvgRew':>7} {'Gen':>4}  {'Family'}",
        "-" * 92,
    ]
    rows = list(summary.get("leaderboard") or [])[: max(1, int(top_n))]
    if not rows:
        lines.append("  (no matches recorded yet)")
    else:
        for idx, row in enumerate(rows, start=1):
            wld = f"{row['wins']}-{row['losses']}-{row['draws']}"
            lines.append(
                f"{idx:>3}  {row['competitor_id'][:30]:<30} {row['elo']:>7.1f} {wld:>11} "
                f"{row['win_rate'] * 100:>5.1f}% {row['mean_reward']:>7.3f} {row['generation']:>4}  {row['primary_family']}"
            )

    lines.extend(
        [
            "",
            f"=== {len(FAMILY_CATALOG)} Engine Families Breakdown ===",
            f"{'Family':<24} {'Matches':>7} {'Comps':>5} {'TopElo':>7} {'AvgElo':>7} {'AvgRew':>7}  {'Leader'}",
            "-" * 92,
        ]
    )
    for fam in summary.get("families") or []:
        lines.append(
            f"{fam['family']:<24} {fam['matches']:>7} {fam['competitors']:>5} "
            f"{fam['top_elo']:>7.1f} {fam['mean_elo']:>7.1f} {fam['mean_reward']:>7.3f}  {fam['leader']}"
        )
    return "\n".join(lines)


# --------------------------------------------------------------------------- Task Loading & Slicing


def load_arena_tasks(
    *,
    tasks_path: Path | None = None,
    tasks_dir: Path = DEFAULT_TASKS_DIR,
    split: str | None = None,
) -> list[dict[str, Any]]:
    """Load task specs from an explicit JSON file or the materialized ``domains/game-arenas/tasks`` directory."""
    if tasks_path is not None:
        raw = json.loads(Path(tasks_path).read_text(encoding="utf-8"))
        if not isinstance(raw, list):
            raise ValueError(f"Tasks file must contain a JSON array: {tasks_path}")
        return list(raw)
    filename = f"{validate_split(split)}.json" if split else "all_worlds.json"
    candidate = Path(tasks_dir) / filename
    if not candidate.is_file():
        raise FileNotFoundError(
            f"Arena task suite not found at {candidate}. Run `tinker_game_selfplay.py build-tasks` first."
        )
    raw = json.loads(candidate.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError(f"Tasks file must contain a JSON array: {candidate}")
    return list(raw)


def filter_arena_tasks(
    tasks: Sequence[Mapping[str, Any]],
    *,
    split: str | None = None,
    family: str | None = None,
    world_ids: Sequence[str] | None = None,
    limit: int | None = None,
    seed: int = 42,
    sample: bool = False,
) -> list[dict[str, Any]]:
    """Filter and optionally sample task specs across split, family, or explicit world IDs."""
    want_split = validate_split(split) if split else None
    want_ids = {w.strip() for w in (world_ids or ()) if w.strip()}
    selected: list[dict[str, Any]] = []
    for task in tasks:
        t_split = str(task.get("split") or "train").strip().lower()
        t_fam = str(task.get("taskFamily") or (task.get("metadata") or {}).get("family") or "").strip()
        t_wid = str((task.get("metadata") or {}).get("worldId") or str(task.get("id", "")).removeprefix("game-arena:"))
        if want_split and t_split != want_split:
            continue
        if family and t_fam != family:
            continue
        if want_ids and t_wid not in want_ids and str(task.get("id")) not in want_ids:
            continue
        selected.append(dict(task))

    if limit is not None and limit > 0 and len(selected) > limit:
        if sample:
            rng = random.Random(int(seed))
            selected = rng.sample(selected, limit)
        else:
            selected = selected[:limit]
    return selected


# --------------------------------------------------------------------------- Node Arena Execution & Tinker Evolution


def run_build_tasks(*, node_bin: str | None = None, dry_run: bool = False) -> dict[str, Any]:
    """Invoke ``applications/selfplay-arenas/core/build-tasks.mjs`` to materialize all 120 worlds."""
    nb = node_bin or find_dev_node_bin()
    cmd = [nb, str(BUILD_TASKS_SCRIPT)]
    if dry_run:
        return {
            "ok": True,
            "dry_run": True,
            "command": cmd,
            "tasks_dir": str(DEFAULT_TASKS_DIR),
            "workspaces_dir": str(DEFAULT_WORKSPACES_DIR),
        }
    if not BUILD_TASKS_SCRIPT.is_file():
        raise FileNotFoundError(f"build-tasks.mjs not found at {BUILD_TASKS_SCRIPT}")
    proc = subprocess.run(cmd, cwd=str(REPO_ROOT), capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"build-tasks.mjs failed (exit {proc.returncode}): {proc.stderr.strip() or proc.stdout.strip()}")
    payload = json.loads(proc.stdout.strip())
    payload["command"] = cmd
    return payload


def build_evolve_run_command(
    *,
    tasks_file: Path,
    out_dir: Path,
    domain_dir: Path = DEFAULT_DOMAIN_DIR,
    profile: str = DEFAULT_EXECUTOR_PROFILE,
    architect_profile: str = DEFAULT_ARCHITECT_PROFILE,
    reference_profile: str | None = None,
    split: str = "train",
    sandbox: str = "git",
    max_turns: int = 30,
    max_seconds: int = 360,
    architect_rounds: int = 2,
    rl_capture: bool = False,
    exclusions: Path | None = None,
    node_bin: str | None = None,
) -> list[str]:
    """Build the ``natlang evolve run`` CLI command for ``domains/game-arenas`` with holdout learning protection."""
    clean_split = validate_split(split)
    nb = node_bin or find_dev_node_bin()
    cli_entry = REPO_ROOT / "ts-host" / "dist" / "cli" / "main.js"
    cmd = [
        nb,
        str(cli_entry),
        "evolve",
        "run",
        str(domain_dir.resolve()),
        "--tasks",
        str(tasks_file.resolve()),
        "--profile",
        str(profile),
        "--sandbox",
        str(sandbox),
        "--max-turns",
        str(int(max_turns)),
        "--max-seconds",
        str(int(max_seconds)),
        "--call-store",
        str((out_dir / "calls").resolve()),
        "--out",
        str((out_dir / "exports").resolve()),
        "--json",
    ]
    if clean_split == "holdout":
        # Holdout evaluation must never mutate or train the domain workspace.
        cmd.append("--no-architect")
    else:
        cmd.extend(["--architect", "--architect-profile", str(architect_profile), "--architect-rounds", str(int(architect_rounds))])
    if reference_profile:
        cmd.extend(["--reference-executor-profile", str(reference_profile)])
    if rl_capture:
        cmd.append("--rl-capture")
    if exclusions is not None:
        cmd.extend(["--exclusions", str(exclusions.resolve())])
    return cmd


def run_node_verify_match(
    *,
    world_id: str,
    workspace_dir: Path,
    faction_id: str | None = None,
    seeds: Sequence[int] = (11, 29),
    worker_mode: str = "sim",
    node_bin: str | None = None,
    timeout_s: float = 180.0,
) -> dict[str, Any]:
    """Run ``applications/selfplay-arenas/core/verify-match.mjs`` and return parsed JSON diagnostics."""
    nb = node_bin or find_dev_node_bin()
    cmd = [
        nb,
        str(VERIFY_MATCH_SCRIPT),
        "--world",
        str(world_id),
        "--workspace",
        str(workspace_dir.resolve()),
        "--seeds",
        ",".join(str(int(s)) for s in seeds),
        "--worker",
        str(worker_mode),
    ]
    if faction_id:
        cmd.extend(["--faction", str(faction_id)])
    proc = subprocess.run(cmd, cwd=str(REPO_ROOT), capture_output=True, text=True, timeout=timeout_s, check=False)
    stdout = proc.stdout.strip()
    if not stdout:
        raise RuntimeError(f"verify-match.mjs produced no output (exit {proc.returncode}): {proc.stderr.strip()}")
    return json.loads(stdout)


def build_tinker_subprocess_env(
    *,
    tinker_base_url: str | None = None,
    key_file: str | Path | None = None,
    base_env: Mapping[str, str] | None = None,
) -> dict[str, str]:
    """Prepare subprocess env with ``TINKER_OAI_BASE_URL`` and ``TINKER_API_KEY`` (when available)."""
    env = dict(os.environ if base_env is None else base_env)
    env["TINKER_OAI_BASE_URL"] = (tinker_base_url or env.get("TINKER_OAI_BASE_URL") or TINKER_OAI_BASE_URL).rstrip("/")
    api_key = resolve_tinker_api_key(key_file)
    if api_key and not env.get("TINKER_API_KEY"):
        env["TINKER_API_KEY"] = api_key
    return env


def run_node_paired_match(
    *,
    world_id: str,
    participant_workspaces: Mapping[str, Path | None],
    seed: int = 42,
    worker_mode: str = "sim",
    tinker_base_url: str | None = None,
    key_file: str | Path | None = None,
    node_bin: str | None = None,
    timeout_s: float = 120.0,
) -> dict[str, Any]:
    """Execute a multi-agent paired match via Node ``harness.mjs:runMatch`` with custom per-seat codebases.

    ``participant_workspaces`` maps ordered competitor labels to workspace paths (or ``None`` to use the
    engine's built-in ``weak_baseline`` / ``balanced`` style for that seat).
    """
    nb = node_bin or find_dev_node_bin()
    payload = {
        "worldId": str(world_id),
        "seed": int(seed),
        "workerMode": str(worker_mode),
        "registryPath": str(REGISTRY_SCRIPT.resolve()),
        "harnessPath": str(HARNESS_SCRIPT.resolve()),
        "participants": [
            {"label": label, "workspace": str(ws.resolve()) if ws is not None else None}
            for label, ws in participant_workspaces.items()
        ],
    }
    esm_runner = """
import { pathToFileURL } from 'node:url';
const cfg = JSON.parse(process.env.NATLANG_MATCH_CFG);
const { findWorld } = await import(pathToFileURL(cfg.registryPath).href);
const { loadFactionWorkspace, runMatch } = await import(pathToFileURL(cfg.harnessPath).href);
const found = findWorld(cfg.worldId);
if (!found) {
  console.error(JSON.stringify({ ok: false, error: `Unknown world: ${cfg.worldId}` }));
  process.exit(2);
}
const { engine, world } = found;
const codebases = {};
const seatToLabel = {};
for (let i = 0; i < world.factions.length; i++) {
  const f = world.factions[i];
  const spec = cfg.participants[i] || null;
  const label = spec ? spec.label : f.id;
  seatToLabel[f.id] = label;
  const style = label.includes('weak') ? 'weak_baseline' : (f.style || 'balanced');
  const fallback = engine.baselineCodebase(world, f.id, style);
  codebases[f.id] = spec && spec.workspace ? loadFactionWorkspace(spec.workspace, fallback) : fallback;
}
const res = await runMatch(engine, world, {
  codebases,
  seed: cfg.seed,
  workerMode: cfg.workerMode,
});
const labeledStandings = res.standings.map((s) => ({
  ...s,
  competitor_id: seatToLabel[s.factionId] || s.factionId,
}));
console.log(JSON.stringify({
  ok: true,
  worldId: res.worldId,
  family: res.family,
  seed: res.seed,
  ticksPlayed: res.ticksPlayed,
  winnerId: res.winnerId,
  winnerCompetitorId: seatToLabel[res.winnerId] || res.winnerId,
  standings: labeledStandings,
  telemetry: res.telemetry,
  seatToLabel,
  summary: res.summary,
}));
""".strip()
    env = build_tinker_subprocess_env(tinker_base_url=tinker_base_url, key_file=key_file)
    env["NATLANG_MATCH_CFG"] = json.dumps(payload)
    proc = subprocess.run(
        [nb, "--input-type=module", "-e", esm_runner],
        cwd=str(REPO_ROOT),
        env=env,
        capture_output=True,
        text=True,
        timeout=timeout_s,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"Paired match failed on {world_id} (exit {proc.returncode}): {proc.stderr.strip() or proc.stdout.strip()}"
        )
    return json.loads(proc.stdout.strip())


def _extract_json_block(text: str) -> dict[str, Any] | None:
    """Extract the first JSON object from raw LLM output (fenced or bare)."""
    cleaned = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, flags=re.DOTALL)
    if fence:
        try:
            parsed = json.loads(fence.group(1))
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0 and end > start:
        try:
            parsed = json.loads(cleaned[start : end + 1])
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            pass
    return None


def propose_doctrine_via_tinker(
    *,
    world_id: str,
    family: str,
    lineage_id: str,
    brief: str,
    current_doctrine: str,
    current_directives: Mapping[str, str],
    diagnostics: Mapping[str, Any] | None = None,
    base_url: str | None = None,
    model_id: str | None = None,
    key_file: str | Path | None = None,
    temperature: float = 0.35,
    timeout_s: float = 90.0,
) -> dict[str, Any]:
    """Call Tinker OpenAI API as a Commander Architect to propose an upgraded ``doctrine.ts`` + ``worker_directives.json``."""
    ep = resolve_tinker_endpoint(base_url=base_url, prefer_architect=True, key_file=key_file)
    api_key = ep.get("api_key")
    if ep["mode"] == "direct" and not api_key:
        raise RuntimeError("No Tinker API key found (set TINKER_API_KEY or ~/tinker, or start local Tinker proxy).")

    chosen_model = model_id or ep["model"] or TINKER_FREE_MODEL
    system_prompt = (
        "You are a Commander Architect evolving a competitive multi-agent faction codebase in NatLang Self-Play Arenas. "
        "Return a single JSON object with keys: "
        '`"doctrine"` (valid TypeScript body for planTurn(ctx) returning ActionProposal[]), '
        '`"worker_directives"` (JSON object mapping specialist role names to crisp directives under 320 characters each), '
        'and `"strategy"` (concise markdown playbook notes). '
        "Ensure doctrine uses ctx.act(...) and delegates micro-decisions via await ctx.delegate(role, question, options, evidence)."
    )
    user_prompt = json.dumps(
        {
            "world_id": world_id,
            "family": family,
            "lineage_id": lineage_id,
            "brief": brief[:3000],
            "current_doctrine": current_doctrine[:6000],
            "current_directives": dict(current_directives),
            "last_match_diagnostics": dict(diagnostics or {}),
        },
        ensure_ascii=False,
    )

    body = json.dumps(
        {
            "model": chosen_model,
            "temperature": float(temperature),
            "max_tokens": 2048,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        },
        ensure_ascii=False,
    ).encode("utf-8")

    url = f"{ep['base_url'].rstrip('/')}/chat/completions"
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=timeout_s) as resp:
        raw = json.loads(resp.read().decode("utf-8"))

    content = ""
    choices = raw.get("choices") or []
    if choices:
        content = str((choices[0].get("message") or {}).get("content") or "")
    parsed = _extract_json_block(content)
    if not parsed or not isinstance(parsed.get("doctrine"), str):
        raise ValueError("Tinker Architect response did not contain a valid JSON object with a 'doctrine' string")

    raw_dirs = parsed.get("worker_directives")
    directives = (
        {str(k): str(v)[:WEAK_WORKER_DIRECTIVE_CHAR_BUDGET] for k, v in raw_dirs.items()}
        if isinstance(raw_dirs, Mapping)
        else dict(current_directives)
    )
    return {
        "doctrine": parsed["doctrine"],
        "worker_directives": directives,
        "strategy": str(parsed.get("strategy") or f"# Evolved {lineage_id} ({world_id})\n"),
        "model": chosen_model,
        "endpoint": ep["base_url"],
    }


# --------------------------------------------------------------------------- Swarm Self-Play Orchestration


def _load_workspace_files(workspace_dir: Path) -> dict[str, Any]:
    doctrine = (workspace_dir / "doctrine.ts").read_text(encoding="utf-8") if (workspace_dir / "doctrine.ts").is_file() else ""
    strategy = (workspace_dir / "strategy.md").read_text(encoding="utf-8") if (workspace_dir / "strategy.md").is_file() else ""
    brief = (workspace_dir / "BRIEF.md").read_text(encoding="utf-8") if (workspace_dir / "BRIEF.md").is_file() else ""
    directives: dict[str, str] = {}
    dir_path = workspace_dir / "worker_directives.json"
    if dir_path.is_file():
        try:
            parsed = json.loads(dir_path.read_text(encoding="utf-8"))
            if isinstance(parsed, dict):
                directives = {str(k): str(v) for k, v in parsed.items()}
        except json.JSONDecodeError:
            directives = {}
    return {"doctrine": doctrine, "worker_directives": directives, "strategy": strategy, "brief": brief}


def _write_workspace_files(workspace_dir: Path, payload: Mapping[str, Any]) -> None:
    workspace_dir.mkdir(parents=True, exist_ok=True)
    if "doctrine" in payload:
        (workspace_dir / "doctrine.ts").write_text(str(payload["doctrine"]).rstrip() + "\n", encoding="utf-8")
    if "worker_directives" in payload:
        (workspace_dir / "worker_directives.json").write_text(
            json.dumps(dict(payload["worker_directives"]), ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    if "strategy" in payload:
        (workspace_dir / "strategy.md").write_text(str(payload["strategy"]).rstrip() + "\n", encoding="utf-8")


def _simulate_dry_run_match(
    *,
    world_id: str,
    family: str,
    participants: Sequence[str],
    seed: int,
    generation: int,
) -> dict[str, Any]:
    """Fast deterministic in-Python match simulator for ``--dry-run`` end-to-end verification."""
    rng = random.Random(hashlib.sha256(f"{world_id}|{seed}|{'|'.join(participants)}".encode("utf-8")).hexdigest())
    scored: list[tuple[str, float]] = []
    telemetry: dict[str, dict[str, Any]] = {}
    for idx, comp in enumerate(participants):
        is_weak = "weak" in comp
        is_base = "baseline" in comp
        # Evolved lineages slightly improve over generations with deterministic variance
        base_skill = 55.0 if is_weak else (70.0 if is_base else 74.0 + 3.5 * generation + (idx % 3) * 1.5)
        score = round(base_skill + rng.uniform(-12.0, 16.0), 2)
        scored.append((comp, score))
        applied = 14 + rng.randint(0, 8)
        rejected = rng.randint(0, 2) if is_weak else rng.randint(0, 1)
        delegations = 0 if is_weak else (2 + rng.randint(1, 5))
        telemetry[comp] = {
            "actionsApplied": applied,
            "actionsRejected": rejected,
            "delegations": delegations,
            "runtimeErrors": [],
            "typeErrors": [],
            "messagesSent": rng.randint(0, 3),
        }

    scored.sort(key=lambda kv: (-kv[1], kv[0]))
    standings = [
        {"factionId": f"seat-{i}", "competitor_id": comp, "score": sc, "rank": i + 1}
        for i, (comp, sc) in enumerate(scored)
    ]
    return {
        "ok": True,
        "worldId": world_id,
        "family": family,
        "seed": int(seed),
        "ticksPlayed": 24,
        "winnerId": standings[0]["factionId"],
        "winnerCompetitorId": standings[0]["competitor_id"],
        "standings": standings,
        "telemetry": telemetry,
        "summary": f"Dry-run match on {world_id}: winner={standings[0]['competitor_id']} ({standings[0]['score']})",
    }


def _synthesize_dry_run_tasks(worlds: int, split: str, family: str | None) -> list[dict[str, Any]]:
    """Build lightweight synthetic world specs when materialized task suites do not exist yet during dry-run."""
    fam_pool = [FAMILY_BY_ID[family]] if (family and family in FAMILY_BY_ID) else list(FAMILY_CATALOG)
    out: list[dict[str, Any]] = []
    for idx in range(max(1, int(worlds))):
        fam = fam_pool[idx % len(fam_pool)]
        wid = f"{fam['id']}-w{idx + 1:02d}"
        out.append(
            format_evolve_task_spec(
                world_id=wid,
                title=f"{fam['title']} World {idx + 1}",
                family=fam["id"],
                faction_id="faction_0",
                faction_name="Vanguard",
                objective="Maximize strategic control, economy, and coalition standing.",
                workspace_dir=DEFAULT_WORKSPACES_DIR / wid,
                split=split,
                faction_count=2,
                max_ticks=24,
            )
        )
    return out


def run_swarm_step(
    *,
    out_dir: Path,
    split: str = "train",
    worlds: int = 4,
    generations: int = 1,
    factions_per_swarm: int = 3,
    family: str | None = None,
    world_ids: Sequence[str] | None = None,
    tasks_path: Path | None = None,
    tasks_dir: Path = DEFAULT_TASKS_DIR,
    domain_dir: Path = DEFAULT_DOMAIN_DIR,
    evolution_mode: str = "tinker-direct",
    worker_mode: str = "sim",
    profile: str = DEFAULT_EXECUTOR_PROFILE,
    architect_profile: str = DEFAULT_ARCHITECT_PROFILE,
    tinker_base_url: str | None = None,
    tinker_model: str | None = None,
    key_file: str | Path | None = None,
    seeds: Sequence[int] = (11, 29),
    seed: int = 42,
    k_factor: float = DEFAULT_ELO_K_FACTOR,
    max_workers: int = 3,
    allow_holdout_eval: bool = False,
    dry_run: bool = False,
    collection: str = DEFAULT_COLLECTION_NAME,
    excluded_ids: AbstractSet[str] = frozenset(),
) -> dict[str, Any]:
    """Execute one or more multi-faction swarm self-play generations across sampled worlds."""
    clean_split = validate_split(split)
    if clean_split == "holdout" and not allow_holdout_eval:
        raise ValueError(
            "Refusing to run swarm-step on split='holdout' without --allow-holdout-eval "
            "(holdout worlds are eval-only and never mutated for training)."
        )
    eval_only = clean_split == "holdout"
    effective_evo_mode = "dry-run" if dry_run else ("eval-only" if eval_only else evolution_mode)

    out_dir = Path(out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    ledger_path = out_dir / "league_state.json"
    history_path = out_dir / "league_history.jsonl"
    lineages_root = out_dir / "lineages"
    lineages_root.mkdir(parents=True, exist_ok=True)

    # Load or synthesize tasks
    try:
        all_tasks = load_arena_tasks(tasks_path=tasks_path, tasks_dir=tasks_dir, split=None if tasks_path else clean_split)
        selected_tasks = filter_arena_tasks(
            all_tasks,
            split=clean_split,
            family=family,
            world_ids=world_ids,
            limit=worlds,
            seed=seed,
            sample=not bool(world_ids),
        )
    except FileNotFoundError:
        if not dry_run:
            raise
        selected_tasks = _synthesize_dry_run_tasks(worlds=worlds, split=clean_split, family=family)

    if not selected_tasks:
        raise ValueError(f"No arena tasks matched filters (split={clean_split}, family={family}, world_ids={world_ids})")

    ledger = load_league_ledger(ledger_path, collection=collection)
    commit_sha = git_commit_sha()
    lineage_tags = [f"swarm-{chr(97 + i)}" if i < 26 else f"swarm-{i}" for i in range(max(1, int(factions_per_swarm)))]

    all_episodes: list[dict[str, Any]] = []
    generation_summaries: list[dict[str, Any]] = []

    for gen in range(1, max(1, int(generations)) + 1):
        gen_episodes: list[dict[str, Any]] = []
        gen_matches = 0
        gen_rewards: list[float] = []

        for task in selected_tasks:
            meta = task.get("metadata") or {}
            wid = str(meta.get("worldId") or str(task.get("id", "")).removeprefix("game-arena:"))
            fam = str(task.get("taskFamily") or meta.get("family") or "grand-strategy-hex")
            faction_id = str(meta.get("factionId") or "faction_0")
            faction_count = max(2, int(meta.get("factionCount") or 2))
            starter_ws = Path(str(task.get("sourceDir") or (DEFAULT_WORKSPACES_DIR / wid)))

            # 1. Materialize / evolve parallel faction lineages for this world
            lineage_ids = [f"{tag}:{fam}" for tag in lineage_tags]
            lineage_workspaces: dict[str, Path] = {}
            lineage_codebases: dict[str, dict[str, Any]] = {}

            def _prepare_lineage(lid: str) -> tuple[str, Path, dict[str, Any]]:
                ws_dir = lineages_root / lid.replace(":", "__") / wid / f"gen-{gen:03d}"
                prev_ws = lineages_root / lid.replace(":", "__") / wid / f"gen-{gen - 1:03d}"
                source_ws = prev_ws if prev_ws.is_dir() else starter_ws
                if source_ws.is_dir() and not ws_dir.is_dir():
                    shutil.copytree(source_ws, ws_dir, dirs_exist_ok=True)
                else:
                    ws_dir.mkdir(parents=True, exist_ok=True)

                cb = _load_workspace_files(ws_dir)
                if not cb["doctrine"]:
                    cb["doctrine"] = f"// Starter doctrine for {lid} on {wid}\nreturn [ctx.act('hold')];\n"
                if not cb["worker_directives"]:
                    cb["worker_directives"] = {
                        "default": f"Prioritize objective gains for {lid}; avoid wasted actions."
                    }

                if effective_evo_mode == "tinker-direct":
                    diag = None
                    if VERIFY_MATCH_SCRIPT.is_file() and (ws_dir / "doctrine.ts").is_file():
                        try:
                            diag = run_node_verify_match(
                                world_id=wid,
                                workspace_dir=ws_dir,
                                faction_id=faction_id,
                                seeds=seeds[:1],
                                worker_mode="sim",
                            )
                        except Exception as exc:
                            diag = {"error": str(exc)}
                    proposal = propose_doctrine_via_tinker(
                        world_id=wid,
                        family=fam,
                        lineage_id=lid,
                        brief=cb["brief"] or str(task.get("prompt") or ""),
                        current_doctrine=cb["doctrine"],
                        current_directives=cb["worker_directives"],
                        diagnostics=diag,
                        base_url=tinker_base_url,
                        model_id=tinker_model,
                        key_file=key_file,
                    )
                    cb.update(
                        {
                            "doctrine": proposal["doctrine"],
                            "worker_directives": proposal["worker_directives"],
                            "strategy": proposal["strategy"],
                        }
                    )
                    _write_workspace_files(ws_dir, cb)
                elif effective_evo_mode == "natlang-evolve":
                    evolve_slice_path = ws_dir / "evolve_task.json"
                    single_task = dict(task)
                    single_task["sourceDir"] = str(ws_dir.resolve())
                    write_json_durable(evolve_slice_path, [single_task])
                    evolve_out = ws_dir / "evolve_out"
                    cmd = build_evolve_run_command(
                        tasks_file=evolve_slice_path,
                        out_dir=evolve_out,
                        domain_dir=domain_dir,
                        profile=profile,
                        architect_profile=architect_profile,
                        split=clean_split,
                        architect_rounds=1,
                    )
                    evolve_env = build_tinker_subprocess_env(tinker_base_url=tinker_base_url, key_file=key_file)
                    subprocess.run(cmd, cwd=str(REPO_ROOT), env=evolve_env, capture_output=True, text=True, check=False)
                    cb = _load_workspace_files(ws_dir)
                else:
                    # dry-run or eval-only: persist baseline/carried files cleanly without external calls
                    if dry_run:
                        cb["strategy"] = f"# {lid} gen {gen} ({wid})\nPrioritize objective margin and concise worker delegation.\n"
                        _write_workspace_files(ws_dir, cb)
                return lid, ws_dir, cb

            with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, min(int(max_workers), len(lineage_ids)))) as pool:
                for lid, ws_dir, cb in pool.map(_prepare_lineage, lineage_ids):
                    lineage_workspaces[lid] = ws_dir
                    lineage_codebases[lid] = cb

            # 2. Pair evolved lineages against BOTH frozen baselines and rival evolved lineages
            current_elos = {
                lid: float((ledger.get("competitors") or {}).get(lid, {}).get("elo", DEFAULT_ELO_RATING))
                for lid in lineage_ids
            }
            matchups = select_swarm_matchups(
                lineage_ids,
                baselines=("weak_baseline", "balanced_baseline"),
                ratings=current_elos,
                factions_per_match=faction_count,
                peer_pairs_per_candidate=min(2, max(1, len(lineage_ids) - 1)),
                seed=int(seed) + gen * 101,
            )

            # 3. Run paired matches, compute rewards, update Elo, and collect episodes
            for matchup in matchups:
                participants = matchup["participants"]
                match_seed = int(matchup["seed"])
                if dry_run:
                    mres = _simulate_dry_run_match(
                        world_id=wid,
                        family=fam,
                        participants=participants,
                        seed=match_seed,
                        generation=gen,
                    )
                else:
                    part_ws = {p: lineage_workspaces.get(p) for p in participants}
                    mres = run_node_paired_match(
                        world_id=wid,
                        participant_workspaces=part_ws,
                        seed=match_seed,
                        worker_mode=worker_mode,
                        tinker_base_url=tinker_base_url,
                        key_file=key_file,
                    )

                standings = list(mres.get("standings") or [])
                if not standings:
                    continue
                gen_matches += 1

                # Compute per-competitor rewards for evolved lineages in this match
                rewards_by_comp: dict[str, float] = {}
                reward_infos: dict[str, dict[str, Any]] = {}
                tel_map = mres.get("telemetry") or {}
                seat_to_label = mres.get("seatToLabel") or {}
                label_to_seat = {v: k for k, v in seat_to_label.items()}

                for row in standings:
                    comp = str(row.get("competitor_id") or row.get("factionId"))
                    if comp not in lineage_codebases:
                        continue
                    score = float(row.get("score", 0.0))
                    rival_scores = [
                        float(r.get("score", 0.0))
                        for r in standings
                        if str(r.get("competitor_id") or r.get("factionId")) != comp
                    ]
                    rival_top = max(rival_scores) if rival_scores else 0.0
                    base_scores = [
                        float(r.get("score", 0.0))
                        for r in standings
                        if "baseline" in str(r.get("competitor_id") or "")
                    ]
                    base_score = base_scores[0] if base_scores else None
                    won = str(mres.get("winnerCompetitorId") or mres.get("winnerId")) == comp

                    tel = tel_map.get(comp) or tel_map.get(label_to_seat.get(comp, "")) or {}
                    cb = lineage_codebases[comp]
                    max_dir_chars = max((len(v) for v in (cb.get("worker_directives") or {}).values()), default=0)
                    rinfo = compute_game_reward(
                        won=won,
                        candidate_score=score,
                        rival_top_score=rival_top,
                        baseline_score=base_score,
                        actions_applied=int(tel.get("actionsApplied", 0)),
                        actions_rejected=int(tel.get("actionsRejected", 0)),
                        delegations=int(tel.get("delegations", 0)),
                        ticks_played=int(mres.get("ticksPlayed", 1)),
                        type_errors=len(tel.get("typeErrors") or []),
                        runtime_errors=len(tel.get("runtimeErrors") or []),
                        directive_max_chars=max_dir_chars,
                    )
                    rewards_by_comp[comp] = float(rinfo["reward"])
                    reward_infos[comp] = rinfo
                    gen_rewards.append(float(rinfo["reward"]))

                transitions = update_league_ledger(
                    ledger,
                    world_id=wid,
                    family=fam,
                    split=clean_split,
                    generation=gen,
                    match_kind=matchup["match_kind"],
                    standings=standings,
                    rewards_by_competitor=rewards_by_comp,
                    k_factor=k_factor,
                    history_path=history_path,
                )

                for row in standings:
                    comp = str(row.get("competitor_id") or row.get("factionId"))
                    if comp not in lineage_codebases:
                        continue
                    score = float(row.get("score", 0.0))
                    rival_scores = [
                        float(r.get("score", 0.0))
                        for r in standings
                        if str(r.get("competitor_id") or r.get("factionId")) != comp
                    ]
                    rival_top = max(rival_scores) if rival_scores else 0.0
                    base_scores = [
                        float(r.get("score", 0.0))
                        for r in standings
                        if "baseline" in str(r.get("competitor_id") or "")
                    ]
                    base_score = base_scores[0] if base_scores else None
                    won = str(mres.get("winnerCompetitorId") or mres.get("winnerId")) == comp
                    tel = tel_map.get(comp) or tel_map.get(label_to_seat.get(comp, "")) or {}
                    elo_before, elo_after = transitions.get(comp, (DEFAULT_ELO_RATING, DEFAULT_ELO_RATING))
                    cb = lineage_codebases[comp]

                    ep = export_selfplay_record(
                        world_id=wid,
                        family=fam,
                        split=clean_split,
                        faction_id=faction_id,
                        lineage_id=comp,
                        generation=gen,
                        match_kind=matchup["match_kind"],
                        participants=participants,
                        seed=match_seed,
                        reward_info=reward_infos[comp],
                        won=won,
                        rank=int(row.get("rank", 1)),
                        candidate_score=score,
                        rival_top_score=rival_top,
                        baseline_score=base_score,
                        ticks_played=int(mres.get("ticksPlayed", 0)),
                        standings=standings,
                        telemetry=tel,
                        elo_before=elo_before,
                        elo_after=elo_after,
                        doctrine=cb.get("doctrine", ""),
                        worker_directives=cb.get("worker_directives") or {},
                        strategy=cb.get("strategy", ""),
                        worker_mode=worker_mode,
                        evolution_mode=effective_evo_mode,
                        model_id=tinker_model or TINKER_FREE_MODEL,
                        collection=collection,
                        git_commit=commit_sha,
                    )
                    gen_episodes.append(ep)

        all_episodes.extend(gen_episodes)
        generation_summaries.append(
            {
                "generation": gen,
                "worlds": len(selected_tasks),
                "matches": gen_matches,
                "episodes": len(gen_episodes),
                "mean_reward": round(sum(gen_rewards) / len(gen_rewards), 4) if gen_rewards else 0.0,
            }
        )

    write_json_durable(ledger_path, ledger)
    export_report = write_selfplay_episodes(
        all_episodes,
        out_dir,
        allowed_splits=(clean_split,),
        excluded_ids=excluded_ids,
    )
    summary = summarize_league(ledger)

    return {
        "ok": True,
        "collection": collection,
        "split": clean_split,
        "eval_only": eval_only,
        "dry_run": dry_run,
        "evolution_mode": effective_evo_mode,
        "worker_mode": worker_mode,
        "out_dir": str(out_dir),
        "ledger_path": str(ledger_path),
        "history_path": str(history_path),
        "generations": generation_summaries,
        "export": export_report,
        "top_leaderboard": summary["leaderboard"][:10],
    }


def run_evolve_wrapper(
    *,
    out_dir: Path,
    split: str = "train",
    family: str | None = None,
    world_ids: Sequence[str] | None = None,
    limit: int | None = None,
    tasks_path: Path | None = None,
    tasks_dir: Path = DEFAULT_TASKS_DIR,
    domain_dir: Path = DEFAULT_DOMAIN_DIR,
    profile: str = DEFAULT_EXECUTOR_PROFILE,
    architect_profile: str = DEFAULT_ARCHITECT_PROFILE,
    reference_profile: str | None = None,
    sandbox: str = "git",
    max_turns: int = 30,
    max_seconds: int = 360,
    architect_rounds: int = 2,
    rl_capture: bool = False,
    exclusions: Path | None = None,
    tinker_base_url: str | None = None,
    key_file: str | Path | None = None,
    seed: int = 42,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Run ``natlang evolve run domains/game-arenas`` on a filtered slice of worlds with Tinker profiles."""
    clean_split = validate_split(split)
    out_dir = Path(out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    try:
        all_tasks = load_arena_tasks(tasks_path=tasks_path, tasks_dir=tasks_dir, split=None if tasks_path else clean_split)
        sliced = filter_arena_tasks(
            all_tasks,
            split=clean_split,
            family=family,
            world_ids=world_ids,
            limit=limit,
            seed=seed,
            sample=False,
        )
    except FileNotFoundError:
        if not dry_run:
            raise
        sliced = _synthesize_dry_run_tasks(worlds=limit or 4, split=clean_split, family=family)

    if not sliced:
        raise ValueError(f"No tasks matched filters (split={clean_split}, family={family}, world_ids={world_ids})")

    sliced_tasks_path = out_dir / f"tasks_{clean_split}_slice.json"
    write_json_durable(sliced_tasks_path, sliced)

    cmd = build_evolve_run_command(
        tasks_file=sliced_tasks_path,
        out_dir=out_dir,
        domain_dir=domain_dir,
        profile=profile,
        architect_profile=architect_profile,
        reference_profile=reference_profile,
        split=clean_split,
        sandbox=sandbox,
        max_turns=max_turns,
        max_seconds=max_seconds,
        architect_rounds=architect_rounds,
        rl_capture=rl_capture,
        exclusions=exclusions,
    )

    if dry_run:
        return {
            "ok": True,
            "dry_run": True,
            "split": clean_split,
            "task_count": len(sliced),
            "tasks_file": str(sliced_tasks_path),
            "out_dir": str(out_dir),
            "command": cmd,
            "tinker_oai_base_url": tinker_base_url or TINKER_OAI_BASE_URL,
        }

    env = build_tinker_subprocess_env(tinker_base_url=tinker_base_url, key_file=key_file)

    proc = subprocess.run(cmd, cwd=str(REPO_ROOT), env=env, capture_output=True, text=True, check=False)
    result_payload: Any = None
    if proc.stdout.strip():
        try:
            result_payload = json.loads(proc.stdout.strip())
        except json.JSONDecodeError:
            result_payload = {"stdout": proc.stdout[-4000:]}
    return {
        "ok": proc.returncode == 0,
        "returncode": proc.returncode,
        "split": clean_split,
        "task_count": len(sliced),
        "tasks_file": str(sliced_tasks_path),
        "out_dir": str(out_dir),
        "command": cmd,
        "result": result_payload,
        "stderr": proc.stderr[-2000:] if proc.stderr else "",
    }


# --------------------------------------------------------------------------- CLI


def _parse_csv_ints(raw: str) -> tuple[int, ...]:
    vals = [int(tok.strip()) for tok in str(raw).split(",") if tok.strip()]
    if not vals:
        raise ValueError(f"Expected comma-separated integers, got {raw!r}")
    return tuple(vals)


def _parse_csv_strs(raw: str | None) -> tuple[str, ...]:
    if not raw:
        return ()
    return tuple(tok.strip() for tok in str(raw).split(",") if tok.strip())


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="tinker_game_selfplay.py",
        description="Multi-Agent Swarm Self-Play Evolution & natlang evolve integration for the 120-World Game Arena Suite.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    # 1. build-tasks
    p_build = sub.add_parser("build-tasks", help="Materialize natlang evolve task suites & starter workspaces for all 120 worlds.")
    p_build.add_argument("--dry-run", action="store_true", help="Show command and target paths without executing build-tasks.mjs.")
    p_build.add_argument("--json", action="store_true", help="Print structured JSON output.")

    # 2. swarm-step
    p_swarm = sub.add_parser("swarm-step", help="Run multi-faction swarm self-play evolution across sampled game worlds.")
    p_swarm.add_argument("--worlds", type=int, default=4, help="Number of worlds sampled per generation (default: 4).")
    p_swarm.add_argument("--generations", type=int, default=1, help="Number of swarm generations to run (default: 1).")
    p_swarm.add_argument("--factions-per-swarm", type=int, default=3, help="Competing faction lineages evolved in parallel (default: 3).")
    p_swarm.add_argument("--split", choices=VALID_SPLITS, default="train", help="World split (default: train).")
    p_swarm.add_argument("--family", choices=ENGINE_FAMILY_IDS, default=None, help="Optional single engine family filter.")
    p_swarm.add_argument("--world-ids", default=None, help="Optional comma-separated explicit world IDs.")
    p_swarm.add_argument("--tasks", type=Path, default=None, help="Optional explicit task JSON file.")
    p_swarm.add_argument("--tasks-dir", type=Path, default=DEFAULT_TASKS_DIR, help="Directory holding train/sanity/holdout JSON files.")
    p_swarm.add_argument("--domain-dir", type=Path, default=DEFAULT_DOMAIN_DIR, help="Living natlang evolve domain directory.")
    p_swarm.add_argument(
        "--evolution-mode",
        choices=("tinker-direct", "natlang-evolve", "dry-run"),
        default="tinker-direct",
        help="How each faction Commander evolves its codebase (default: tinker-direct).",
    )
    p_swarm.add_argument("--worker", choices=("sim", "tinker"), default="sim", help="Weaker tactical worker backend (default: sim).")
    p_swarm.add_argument("--profile", default=DEFAULT_EXECUTOR_PROFILE, help="Executor profile when evolution-mode=natlang-evolve.")
    p_swarm.add_argument("--architect-profile", default=DEFAULT_ARCHITECT_PROFILE, help="Architect profile when evolution-mode=natlang-evolve.")
    p_swarm.add_argument("--tinker-base-url", default=None, help=f"Optional Tinker OpenAI base URL (default: local proxy or {TINKER_OAI_BASE_URL}).")
    p_swarm.add_argument("--tinker-model", default=None, help=f"Optional Tinker model ID (default: {TINKER_FREE_MODEL}).")
    p_swarm.add_argument("--key-file", type=Path, default=None, help="Optional Tinker API key file.")
    p_swarm.add_argument("--seeds", default="11,29", help="Comma-separated diagnostic match seeds (default: 11,29).")
    p_swarm.add_argument("--seed", type=int, default=42, help="Master deterministic PRNG seed (default: 42).")
    p_swarm.add_argument("--k-factor", type=float, default=DEFAULT_ELO_K_FACTOR, help="Elo K-factor (default: 24.0).")
    p_swarm.add_argument("--max-workers", type=int, default=3, help="Parallel faction evolution worker threads (default: 3).")
    p_swarm.add_argument("--out-dir", type=Path, default=None, help="Experimental output/ledger directory.")
    p_swarm.add_argument("--collection", default=DEFAULT_COLLECTION_NAME, help="Experimental collection label recorded on episodes.")
    p_swarm.add_argument("--allow-holdout-eval", action="store_true", help="Allow eval-only execution on split=holdout (evolution stays disabled).")
    p_swarm.add_argument("--dry-run", action="store_true", help="Run full deterministic orchestration without external Node/Tinker calls.")
    p_swarm.add_argument("--json", action="store_true", help="Print structured JSON output.")

    # 3. evolve-run
    p_evo = sub.add_parser("evolve-run", help="Run `natlang evolve run domains/game-arenas` on a chosen slice of game worlds via Tinker.")
    p_evo.add_argument("--split", choices=VALID_SPLITS, default="train", help="World split (default: train).")
    p_evo.add_argument("--family", choices=ENGINE_FAMILY_IDS, default=None, help="Optional engine family filter.")
    p_evo.add_argument("--world-ids", default=None, help="Optional comma-separated explicit world IDs.")
    p_evo.add_argument("--limit", type=int, default=4, help="Max worlds in slice (default: 4).")
    p_evo.add_argument("--tasks", type=Path, default=None, help="Optional explicit task JSON file.")
    p_evo.add_argument("--tasks-dir", type=Path, default=DEFAULT_TASKS_DIR, help="Directory holding train/sanity/holdout JSON files.")
    p_evo.add_argument("--domain-dir", type=Path, default=DEFAULT_DOMAIN_DIR, help="Living natlang evolve domain directory.")
    p_evo.add_argument("--profile", default=DEFAULT_EXECUTOR_PROFILE, help="Executor profile (default: tinker-inkling).")
    p_evo.add_argument("--architect-profile", default=DEFAULT_ARCHITECT_PROFILE, help="Architect profile (default: tinker-inkling-architect).")
    p_evo.add_argument("--reference-profile", default=None, help="Optional reference executor profile.")
    p_evo.add_argument("--sandbox", choices=("git", "docker"), default="git", help="Sandbox mode (default: git).")
    p_evo.add_argument("--max-turns", type=int, default=30, help="Executor max turns (default: 30).")
    p_evo.add_argument("--max-seconds", type=int, default=360, help="Per-task timeout seconds (default: 360).")
    p_evo.add_argument("--architect-rounds", type=int, default=2, help="Architect improvement rounds (default: 2).")
    p_evo.add_argument("--rl-capture", action="store_true", help="Enable exact RL capture during evolve run.")
    p_evo.add_argument("--exclusions", type=Path, default=None, help="Optional exclusions file.")
    p_evo.add_argument("--tinker-base-url", default=None, help="Optional Tinker OpenAI base URL override.")
    p_evo.add_argument("--key-file", type=Path, default=None, help="Optional Tinker API key file.")
    p_evo.add_argument("--out-dir", type=Path, default=None, help="Run output directory.")
    p_evo.add_argument("--seed", type=int, default=42, help="Seed for deterministic slicing.")
    p_evo.add_argument("--dry-run", action="store_true", help="Materialize task slice and print exact command without running.")
    p_evo.add_argument("--json", action="store_true", help="Print structured JSON output.")

    # 4. elo-report
    p_elo = sub.add_parser("elo-report", help="Print Elo leaderboard and 10-family breakdown from the league ledger.")
    p_elo.add_argument("--out-dir", type=Path, default=None, help="Experimental output directory containing league_state.json.")
    p_elo.add_argument("--ledger", type=Path, default=None, help="Explicit path to league_state.json.")
    p_elo.add_argument("--family", choices=ENGINE_FAMILY_IDS, default=None, help="Filter report to one engine family.")
    p_elo.add_argument("--top", type=int, default=25, help="Maximum leaderboard entries to print (default: 25).")
    p_elo.add_argument("--json", action="store_true", help="Print structured JSON output.")

    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.command == "build-tasks":
        res = run_build_tasks(dry_run=bool(args.dry_run))
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0 if res.get("ok") else 1

    if args.command == "swarm-step":
        out_dir = args.out_dir or default_experimental_root()
        res = run_swarm_step(
            out_dir=out_dir,
            split=args.split,
            worlds=args.worlds,
            generations=args.generations,
            factions_per_swarm=args.factions_per_swarm,
            family=args.family,
            world_ids=_parse_csv_strs(args.world_ids),
            tasks_path=args.tasks,
            tasks_dir=args.tasks_dir,
            domain_dir=args.domain_dir,
            evolution_mode=args.evolution_mode,
            worker_mode=args.worker,
            profile=args.profile,
            architect_profile=args.architect_profile,
            tinker_base_url=args.tinker_base_url,
            tinker_model=args.tinker_model,
            key_file=args.key_file,
            seeds=_parse_csv_ints(args.seeds),
            seed=args.seed,
            k_factor=args.k_factor,
            max_workers=args.max_workers,
            allow_holdout_eval=bool(args.allow_holdout_eval),
            dry_run=bool(args.dry_run or args.evolution_mode == "dry-run"),
            collection=args.collection,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0 if res.get("ok") else 1

    if args.command == "evolve-run":
        out_dir = args.out_dir or (default_experimental_root() / f"evolve-{args.split}")
        res = run_evolve_wrapper(
            out_dir=out_dir,
            split=args.split,
            family=args.family,
            world_ids=_parse_csv_strs(args.world_ids),
            limit=args.limit,
            tasks_path=args.tasks,
            tasks_dir=args.tasks_dir,
            domain_dir=args.domain_dir,
            profile=args.profile,
            architect_profile=args.architect_profile,
            reference_profile=args.reference_profile,
            sandbox=args.sandbox,
            max_turns=args.max_turns,
            max_seconds=args.max_seconds,
            architect_rounds=args.architect_rounds,
            rl_capture=bool(args.rl_capture),
            exclusions=args.exclusions,
            tinker_base_url=args.tinker_base_url,
            key_file=args.key_file,
            seed=args.seed,
            dry_run=bool(args.dry_run),
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0 if res.get("ok") else 1

    if args.command == "elo-report":
        ledger_path = args.ledger or ((args.out_dir or default_experimental_root()) / "league_state.json")
        state = load_league_ledger(ledger_path)
        summary = summarize_league(state, family_filter=args.family)
        if args.json:
            print(json.dumps(summary, indent=2, ensure_ascii=False))
        else:
            print(format_elo_report(summary, top_n=args.top))
        return 0

    parser.error(f"Unknown command: {args.command}")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
