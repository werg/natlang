"""Targeted tests for ``evolve_game_arena`` RL integration (180-world self-play arena suite)."""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / "training" / "neuralese"), str(REPO / "scripts" / "neuralese_data"), str(REPO)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import tinker_game_selfplay as tgs  # noqa: E402
import tinker_rl_loop as trl  # noqa: E402
from natlang_neuralese.rl.tinker_rubrics import (  # noqa: E402
    parse_rubric_mix,
    score_episode_by_rubric,
    score_evolve_game_arena_rubric,
)


def test_evolve_game_arena_rubric_gates_and_continuous_spread() -> None:
    mix = parse_rubric_mix("evolve_swe=0.8,evolve_game_arena=0.2")
    assert mix == pytest.approx({"evolve_swe": 0.8, "evolve_game_arena": 0.2})

    # Strict zero-reward gates: type/JSON error, runtime error, zero delegation, timeout, truncation.
    assert score_evolve_game_arena_rubric(
        passed=False, game_reward=0.72, total_delegations=4, has_type_or_json_error=True
    ).reward == 0.0
    assert score_evolve_game_arena_rubric(
        passed=False, game_reward=0.72, total_delegations=4, total_runtime_errors=1
    ).reward == 0.0
    assert score_evolve_game_arena_rubric(
        passed=False, game_reward=0.72, total_delegations=0
    ).reward == 0.0
    assert score_evolve_game_arena_rubric(
        passed=True, game_reward=0.90, total_delegations=8, timed_out=True
    ).reward == 0.0
    assert score_evolve_game_arena_rubric(
        passed=True, game_reward=0.90, total_delegations=8, truncated=True
    ).reward == 0.0

    # Smooth continuous [0, 1] spread on valid delegating attempts + Elo lift + pass dominance.
    r_low = score_evolve_game_arena_rubric(
        passed=False, game_reward=0.28, total_delegations=3, elo_before=1200.0, elo_after=1192.0
    )
    r_mid = score_evolve_game_arena_rubric(
        passed=False, game_reward=0.51, total_delegations=5, elo_before=1200.0, elo_after=1206.0
    )
    r_pass = score_evolve_game_arena_rubric(
        passed=True, game_reward=0.68, total_delegations=6, elo_before=1200.0, elo_after=1216.0
    )
    assert 0.0 < r_low.reward < r_mid.reward < r_pass.reward
    assert not r_low.passed and not r_mid.passed and r_pass.passed

    # Unified dispatcher routes evolve_game_arena cleanly.
    _, disp = score_episode_by_rubric(
        "evolve_game_arena",
        scored_row={
            "outcome": "task_success",
            "game_arena_report": {
                "ok": True,
                "reward": 0.64,
                "winRate": 0.667,
                "improvementOverBaseline": 18.5,
                "legalityRate": 0.98,
                "totalDelegations": 6,
                "totalRuntimeErrors": 0,
                "hasTypeOrJsonError": False,
            },
            "elo_before": 1200.0,
            "elo_after": 1212.0,
        },
    )
    assert disp.family == "evolve_game_arena"
    assert disp.passed is True
    assert disp.reward > 0.79


def test_load_game_arena_tasks_fail_closed_holdout_and_sanity(tmp_path: Path) -> None:
    train_path = REPO / "domains" / "game-arenas" / "tasks" / "train.json"
    sanity_path = REPO / "domains" / "game-arenas" / "tasks" / "sanity.json"
    holdout_path = REPO / "domains" / "game-arenas" / "tasks" / "holdout.json"

    holdout_excl = trl.load_game_arena_holdout_exclusions(holdout_path=holdout_path)
    assert len(holdout_excl) >= 30

    # Fail-closed when holdout file is missing.
    with pytest.raises(FileNotFoundError):
        trl.load_game_arena_holdout_exclusions(holdout_path=tmp_path / "missing_holdout.json")

    # Train loads all 260 train worlds across all 26 families and excludes holdout + sanity.
    tasks = trl.load_game_arena_tasks(
        [train_path, holdout_path, sanity_path],
        excluded=frozenset(),
        holdout_path=holdout_path,
        allow_sanity=False,
        seed=7,
    )
    assert len(tasks) == 260
    families = {t["family"] for t in tasks}
    assert len(families) == 26
    assert all(t["rubric_kind"] == "evolve_game_arena" for t in tasks)
    assert all(t["id"] not in holdout_excl for t in tasks)

    # include_generalization=True additionally mixes multi-world generalization_train.json tasks.
    tasks_with_gen = trl.load_game_arena_tasks(
        [train_path, holdout_path, sanity_path],
        excluded=frozenset(),
        holdout_path=holdout_path,
        allow_sanity=False,
        include_generalization=True,
        seed=7,
    )
    assert len(tasks_with_gen) > len(tasks)
    assert all(t["id"] not in holdout_excl for t in tasks_with_gen)

    # Even if a holdout world is falsely relabeled split="train", fail-closed ID/group check drops it.
    holdout_rows = json.loads(holdout_path.read_text(encoding="utf-8"))
    forged = [{**holdout_rows[0], "split": "train"}]
    forged_path = tmp_path / "forged.json"
    forged_path.write_text(json.dumps(forged), encoding="utf-8")
    assert trl.load_game_arena_tasks([forged_path], excluded=frozenset(), holdout_path=holdout_path) == []

    # Explicit allow_sanity=True loads all 26 sanity worlds (still excluding holdout).
    sanity_tasks = trl.load_game_arena_tasks(
        [sanity_path, holdout_path],
        excluded=frozenset(),
        holdout_path=holdout_path,
        allow_sanity=True,
        seed=7,
    )
    assert len(sanity_tasks) == 26
    assert all(t["original_split"] == "sanity" for t in sanity_tasks)


def test_generate_mutated_game_arena_tasks_and_verify_world_file(tmp_path: Path) -> None:
    holdout_path = REPO / "domains" / "game-arenas" / "tasks" / "holdout.json"
    holdout_excl = trl.load_game_arena_holdout_exclusions(holdout_path=holdout_path)

    mutated = trl.generate_mutated_game_arena_tasks(
        tmp_path / "mutated",
        count=3,
        epoch=1,
        seed=101,
        excluded=holdout_excl,
        worker_mode="sim",
    )
    assert len(mutated) == 3
    first = mutated[0]
    meta = first["metadata"]
    assert meta["mutated"] is True
    assert meta["baseWorldId"] not in holdout_excl
    assert Path(meta["worldFile"]).is_file()
    assert Path(first["sourceDir"]).is_dir()

    # Run verify-match.mjs directly on the mutated world with --world-file, --report-file, --capture-dir.
    report_file = tmp_path / "report.json"
    capture_dir = tmp_path / "capture"
    cmd = trl._rewrite_game_arena_verifier_cmd(
        first["verifierCommand"],
        worker_mode="sim",
        report_file=report_file,
        capture_dir=capture_dir,
        node_bin=tgs.find_dev_node_bin(),
    )
    proc = subprocess.run(cmd, cwd=first["sourceDir"], capture_output=True, text=True, timeout=30)
    assert proc.returncode in (0, 1)
    assert report_file.is_file()
    rep = json.loads(report_file.read_text(encoding="utf-8"))
    assert rep["worldId"] == meta["worldId"]
    assert rep["hasTypeOrJsonError"] is False
    assert (capture_dir / "doctrine.ts").is_file()
    assert (capture_dir / "worker_directives.json").is_file()


def test_run_evolve_game_arena_group_continuous_spread_elo_and_experimental_export(tmp_path: Path) -> None:
    sanity_path = REPO / "domains" / "game-arenas" / "tasks" / "sanity.json"
    holdout_path = REPO / "domains" / "game-arenas" / "tasks" / "holdout.json"
    sanity_tasks = trl.load_game_arena_tasks(
        [sanity_path],
        excluded=frozenset(),
        holdout_path=holdout_path,
        allow_sanity=True,
        seed=3,
    )
    task = next(t for t in sanity_tasks if t["metadata"]["worldId"] == "hex-11-ashen-crown-sanity")

    class _FakeProxy:
        worker_endpoint = None
        native_state_endpoint = None

        def configure_episode(self, *args, **kwargs):
            return None

        def get_sampling_client(self):
            return None, "fake-inkling"

        def episode_server_root(self, ep_key: str) -> str:
            return f"http://127.0.0.1:18999/ep/{ep_key}"

        def pop_episode_captures(self, ep_key: str):
            turn = {
                "prompt_ids": [1, 2, 3],
                "completion_ids": [4, 5],
                "sampling_logprobs": [-0.1, -0.2],
                "prompt_tokens": 3,
                "completion_tokens": 2,
                "truncated": False,
            }
            return [turn], []

    # Fake evolve CLI: attempt 0 = zero delegation (reward 0), attempt 1 = valid weak delegator,
    # attempt 2 = stronger valid delegating doctrine (passes ok=True).
    reports = {
        "evolve-s00": {
            "ok": False,
            "reward": 0.45,
            "winRate": 0.0,
            "improvementOverBaseline": -5.0,
            "legalityRate": 0.9,
            "totalDelegations": 0,
            "totalRuntimeErrors": 0,
            "hasTypeOrJsonError": False,
        },
        "evolve-s01": {
            "ok": False,
            "reward": 0.41,
            "winRate": 0.333,
            "improvementOverBaseline": 4.0,
            "legalityRate": 0.95,
            "totalDelegations": 6,
            "totalRuntimeErrors": 0,
            "hasTypeOrJsonError": False,
        },
        "evolve-s02": {
            "ok": True,
            "reward": 0.78,
            "winRate": 1.0,
            "improvementOverBaseline": 28.0,
            "legalityRate": 1.0,
            "totalDelegations": 9,
            "totalRuntimeErrors": 0,
            "hasTypeOrJsonError": False,
        },
    }

    def _fake_subprocess_run(cmd, **kwargs):
        task_json = Path(cmd[cmd.index("--tasks") + 1])
        out_dir = Path(cmd[cmd.index("--out") + 1])
        attempt_dir = task_json.parent
        ekey = attempt_dir.name
        specs = json.loads(task_json.read_text(encoding="utf-8"))
        vcmd = specs[0]["verifierCommand"]
        rep_path = Path(vcmd[vcmd.index("--report-file") + 1])
        cap_dir = Path(vcmd[vcmd.index("--capture-dir") + 1])
        rep = reports[ekey]
        rep_path.write_text(json.dumps(rep), encoding="utf-8")
        cap_dir.mkdir(parents=True, exist_ok=True)
        src_ws = Path(task["sourceDir"])
        (cap_dir / "doctrine.ts").write_text((src_ws / "doctrine.ts").read_text(encoding="utf-8"), encoding="utf-8")
        (cap_dir / "worker_directives.json").write_text(
            (src_ws / "worker_directives.json").read_text(encoding="utf-8"), encoding="utf-8"
        )
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "executor_trajectories.jsonl").write_text(
            json.dumps({
                "taskId": task["id"],
                "passed": bool(rep["ok"]),
                "reward": float(rep["reward"]),
                "criticalFailure": False,
                "verifierSummary": "verified",
                "traceSummary": "ok",
            }) + "\n",
            encoding="utf-8",
        )
        return subprocess.CompletedProcess(
            cmd,
            0,
            stdout=json.dumps({"results": [{"taskId": task["id"], "initialPassed": rep["ok"], "finalPassed": rep["ok"], "finalScore": rep["reward"]}]}),
            stderr="",
        )

    exp_dir = tmp_path / "exp-game-arenas"
    grpo_turns, episodes = trl.run_task_group(
        task,
        group_id="g-test-01",
        group_size=3,
        work_dir=tmp_path / "work",
        proxy=_FakeProxy(),
        step=1,
        rubric_kind="evolve_game_arena",
        evolve_domain_dropout=False,
        hindsight_opsd_retry=False,
        effort_delegation_conditioning="off",
        game_arena_worker="sim",
        game_arena_experimental_dir=exp_dir,
        evolve_subprocess_fn=_fake_subprocess_run,
    )
    assert len(episodes) == 3
    assert len(grpo_turns) == 3
    by_key = {ep["episode_key"]: ep for ep in episodes}
    assert by_key["evolve-s00"]["reward"] == 0.0  # zero-delegation gate enforced
    assert 0.25 < by_key["evolve-s01"]["reward"] < by_key["evolve-s02"]["reward"]
    assert by_key["evolve-s02"]["passed"] is True
    assert trl._count_spread_groups_in_episodes(episodes) == 1
    assert (exp_dir / "rl_league_state.json").is_file()
    assert (exp_dir / "rl_game_arena_episodes.jsonl").is_file()
    exp_lines = [json.loads(ln) for ln in (exp_dir / "rl_game_arena_episodes.jsonl").read_text().splitlines() if ln.strip()]
    assert len(exp_lines) == 3
    assert all(r["collection"] == "experimental/game-selfplay-arenas" for r in exp_lines)


def test_rubric_mix_needs_base_pool_skips_base_pool_for_game_arena_only() -> None:
    assert trl._rubric_mix_needs_base_pool({"evolve_game_arena": 1.0}) is False
    assert trl._rubric_mix_needs_base_pool({"evolve_swe": 0.75, "evolve_game_arena": 0.25}) is False
    assert trl._rubric_mix_needs_base_pool({"evolve_architect": 0.5, "evolve_game_arena": 0.5}) is False
    assert trl._rubric_mix_needs_base_pool({"natlang_grpo": 0.5, "evolve_game_arena": 0.5}) is True
    assert trl._rubric_mix_needs_base_pool({}) is True


def test_evolve_game_arena_verified_doctrine_not_zeroed_by_intermediate_truncation_or_soft_budget(tmp_path: Path) -> None:
    """An intermediate length-hit or soft wall-clock turn-limit must not zero out a verified delegating doctrine."""
    tasks = trl.load_game_arena_tasks(
        [str(REPO / "domains/game-arenas/tasks/sanity.json")],
        excluded=frozenset(),
        allow_sanity=True,
        seed=11,
    )
    task = tasks[0]

    class _FakeProxyWithTrunc:
        worker_endpoint = None

        def configure_episode(self, ep_key: str, **kwargs):
            return None

        def get_sampling_client(self):
            return None, "fake-inkling"

        def episode_server_root(self, ep_key: str) -> str:
            return f"http://127.0.0.1:18999/ep/{ep_key}"

        def pop_episode_captures(self, ep_key: str):
            # Sample 1 (better doctrine) hit an intermediate turn truncation; sample 0 (weaker) did not.
            is_trunc = ep_key.endswith("evolve-s01")
            return (
                [{
                    "prompt_ids": [1, 2, 3],
                    "completion_ids": [4, 5],
                    "sampling_logprobs": [-0.1, -0.2],
                    "prompt_tokens": 3,
                    "completion_tokens": 2,
                    "truncated": is_trunc,
                }],
                [],
            )

    def _fake_run(cmd, **kwargs):
        out_idx = cmd.index("--out") + 1
        out_dir = Path(cmd[out_idx])
        task_idx = cmd.index("--tasks") + 1
        t_data = json.loads(Path(cmd[task_idx]).read_text(encoding="utf-8"))[0]
        vcmd = t_data["verifierCommand"]
        rep_path = Path(vcmd[vcmd.index("--report-file") + 1])
        cap_dir = Path(vcmd[vcmd.index("--capture-dir") + 1])
        is_better = "evolve-s01" in str(out_dir)
        rep = {
            "ok": False,
            "reward": 0.43 if is_better else 0.16,
            "worldId": t_data["metadata"]["worldId"],
            "family": t_data["metadata"]["family"],
            "factionId": t_data["metadata"]["factionId"],
            "hasTypeOrJsonError": False,
            "winRate": 0.0,
            "avgCandidateScore": 470.0 if is_better else 340.0,
            "avgBaselineScore": 340.0,
            "improvementOverBaseline": 130.0 if is_better else 0.0,
            "legalityRate": 0.9,
            "totalDelegations": 120,
            "totalRuntimeErrors": 0,
        }
        rep_path.parent.mkdir(parents=True, exist_ok=True)
        rep_path.write_text(json.dumps(rep), encoding="utf-8")
        cap_dir.mkdir(parents=True, exist_ok=True)
        src_ws = Path(task["sourceDir"])
        (cap_dir / "doctrine.ts").write_text((src_ws / "doctrine.ts").read_text(encoding="utf-8"), encoding="utf-8")
        (cap_dir / "worker_directives.json").write_text(
            (src_ws / "worker_directives.json").read_text(encoding="utf-8"), encoding="utf-8"
        )
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "executor_trajectories.jsonl").write_text(
            json.dumps({
                "taskId": task["id"],
                "passed": False,
                "reward": float(rep["reward"]),
                "criticalFailure": False,
                "verifierSummary": "Independent verifier failed (exit 1).",
                "traceSummary": "Aborted due to timeout after 180s" if is_better else "completed",
            }) + "\n",
            encoding="utf-8",
        )
        return subprocess.CompletedProcess(
            cmd,
            0,
            stdout=json.dumps({"results": [{"taskId": task["id"], "initialPassed": False, "finalPassed": False, "finalScore": 0.0}]}),
            stderr="",
        )

    _, episodes = trl.run_task_group(
        task,
        group_id="g-trunc-test",
        group_size=2,
        work_dir=tmp_path / "work",
        proxy=_FakeProxyWithTrunc(),
        step=1,
        rubric_kind="evolve_game_arena",
        evolve_domain_dropout=False,
        hindsight_opsd_retry=False,
        effort_delegation_conditioning="off",
        game_arena_worker="sim",
        game_arena_experimental_dir=tmp_path / "exp",
        evolve_subprocess_fn=_fake_run,
    )
    by_key = {ep["episode_key"]: ep for ep in episodes}
    assert by_key["evolve-s01"]["timed_out"] is False
    assert by_key["evolve-s01"]["reward"] > by_key["evolve-s00"]["reward"] > 0.0


def test_game_arena_mutator_handles_large_exclusion_set_and_duplicate_anchor_elo(tmp_path: Path) -> None:
    """Verify file-based exclusions avoid ARG_MAX overflow and peer Elo handles duplicate rival archetypes."""
    # Large exclusion set (>20k synthetic IDs) would overflow Linux ARG_MAX if passed inline on argv.
    huge_excl = trl.load_game_arena_holdout_exclusions() | frozenset(f"synthetic-excl-{i:06d}" for i in range(25000))
    mutated = trl.generate_mutated_game_arena_tasks(
        out_dir=tmp_path / "mut-huge",
        excluded=huge_excl,
        count=2,
        seed=77,
        epoch=1,
    )
    assert len(mutated) == 2

    # mkt-12-obsidian-league-holdout has multiple rival factions sharing the 'arbitrage' archetype.
    ws = REPO / "applications/selfplay-arenas/workspaces/mkt-12-obsidian-league-holdout"
    elo_map = trl._run_game_arena_peer_elo_tournament(
        world_id="mkt-12-obsidian-league-holdout",
        family="guild-markets",
        world_file=None,
        faction_id="amber_syndicate",
        valid_candidates=[("cand-a", ws), ("cand-b", ws)],
        league_state_path=tmp_path / "league.json",
        worker_mode="sim",
    )
    assert "cand-a" in elo_map and "cand-b" in elo_map
    assert elo_map["cand-a"]["elo_delta"] == elo_map["cand-b"]["elo_delta"]
    assert (tmp_path / "league.json").is_file()


def test_game_arena_holdout_families_exclude_unseen_engines_and_emit_typed_docs(tmp_path: Path) -> None:
    held_fams = ("bio-lab-crisis", "cyber-grid-wars", "rail-barons")
    loaded = trl.load_game_arena_tasks(
        [str(REPO / "domains/game-arenas/tasks/train.json")],
        excluded=frozenset(),
        holdout_families=held_fams,
        mutate_worlds=True,
        mutated_per_epoch=4,
        mutate_out_dir=tmp_path / "mut-hf",
        seed=99,
    )
    assert loaded
    fams = {r["family"] for r in loaded}
    assert not (fams & set(held_fams)), f"holdout families leaked: {fams & set(held_fams)}"
    mut_rows = [r for r in loaded if (r.get("metadata") or {}).get("mutated")]
    assert len(mut_rows) == 4
    ws = Path(mut_rows[0]["sourceDir"])
    assert (ws / "API_REFERENCE.md").is_file()
    assert (ws / "types.d.ts").is_file()


def test_game_arena_composed_engines_generate_and_verify_via_cli(tmp_path: Path) -> None:
    """Verify 1,024-recipe composed engines materialize strictly typed workspaces and run verify-match.mjs end-to-end."""
    rows = trl.generate_composed_game_arena_tasks(
        tmp_path / "composed-out",
        count=1,
        epoch=0,
        seed=123,
        excluded=frozenset(),
        worker_mode="sim",
    )
    assert len(rows) == 1
    row = rows[0]
    assert row["rubric_kind"] == "evolve_game_arena"
    assert (row.get("metadata") or {}).get("composed") is True
    ws = Path(row["sourceDir"])
    assert (ws / "world.json").is_file()
    assert (ws / "types.d.ts").is_file()
    assert (ws / "API_REFERENCE.md").is_file()
    assert (ws / "doctrine.ts").is_file()

    # Execute the materialized verifierCommand directly against the workspace
    proc = subprocess.run(
        row["evolve_spec"]["verifierCommand"],
        cwd=str(ws),
        capture_output=True,
        text=True,
        timeout=60,
    )
    # Weak baseline fails min-reward threshold (rc != 0), yet emits valid compact JSON with zero runtime/type errors
    payload = json.loads(proc.stdout)
    assert payload["hasTypeOrJsonError"] is False
    assert payload["totalRuntimeErrors"] == 0
    assert payload["totalDelegations"] > 0
    assert str(payload["family"]).startswith("comp-")
    assert len(proc.stdout) < 12000


def test_evolve_game_arena_untouched_baseline_zeroed_when_no_sibling_improves_and_prompt_contract(tmp_path: Path) -> None:
    """When no sibling improves over weak_baseline, an untouched workspace is zeroed (0.0) so giving up never wins GRPO."""
    tasks = trl.load_game_arena_tasks(
        [str(REPO / "domains/game-arenas/tasks/sanity.json")],
        excluded=frozenset(),
        allow_sanity=True,
        seed=13,
    )
    task = tasks[0]

    class _FakeProxy:
        worker_endpoint = None
        native_state_endpoint = None

        def configure_episode(self, *args, **kwargs):
            return None

        def get_sampling_client(self):
            return None, "fake-inkling"

        def episode_server_root(self, ep_key: str) -> str:
            return f"http://127.0.0.1:18999/ep/{ep_key}"

        def pop_episode_captures(self, ep_key: str):
            return ([{"prompt_ids": [1, 2], "completion_ids": [3, 4], "sampling_logprobs": [-0.1, -0.1], "truncated": False}], [])

    seen_cmds: list[list[str]] = []
    seen_prompts: list[str] = []

    def _fake_run(cmd, **kwargs):
        seen_cmds.append(list(cmd))
        task_json = Path(cmd[cmd.index("--tasks") + 1])
        out_dir = Path(cmd[cmd.index("--out") + 1])
        spec = json.loads(task_json.read_text(encoding="utf-8"))[0]
        seen_prompts.append(str(spec.get("prompt") or ""))
        vcmd = spec["verifierCommand"]
        rep_path = Path(vcmd[vcmd.index("--report-file") + 1])
        cap_dir = Path(vcmd[vcmd.index("--capture-dir") + 1])
        ekey = task_json.parent.name
        # s00 tried to edit and hit a TS error; s01 gave up and left baseline untouched (free 0.15 legality reward).
        rep = (
            {"ok": False, "reward": 0.0, "winRate": 0.0, "improvementOverBaseline": 0.0, "totalDelegations": 0, "totalRuntimeErrors": 0, "hasTypeOrJsonError": True}
            if ekey == "evolve-s00"
            else {"ok": False, "reward": 0.15, "winRate": 0.0, "improvementOverBaseline": 0.0, "legalityRate": 1.0, "totalDelegations": 72, "totalRuntimeErrors": 0, "hasTypeOrJsonError": False}
        )
        rep_path.write_text(json.dumps(rep), encoding="utf-8")
        cap_dir.mkdir(parents=True, exist_ok=True)
        src_ws = Path(task["sourceDir"])
        (cap_dir / "doctrine.ts").write_text((src_ws / "doctrine.ts").read_text(encoding="utf-8"), encoding="utf-8")
        (cap_dir / "worker_directives.json").write_text((src_ws / "worker_directives.json").read_text(encoding="utf-8"), encoding="utf-8")
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "executor_trajectories.jsonl").write_text(
            json.dumps({"taskId": task["id"], "passed": False, "reward": rep["reward"], "criticalFailure": False}) + "\n",
            encoding="utf-8",
        )
        return subprocess.CompletedProcess(cmd, 0, stdout=json.dumps({"results": [{"taskId": task["id"], "initialPassed": False, "finalPassed": False, "finalScore": rep["reward"]}]}), stderr="")

    _, episodes = trl.run_task_group(
        task,
        group_id="g-untouched-zero",
        group_size=2,
        work_dir=tmp_path / "work",
        proxy=_FakeProxy(),
        step=1,
        rubric_kind="evolve_game_arena",
        evolve_domain_dropout=False,
        hindsight_opsd_retry=False,
        effort_delegation_conditioning="off",
        game_arena_worker="sim",
        game_arena_max_turns=18,
        game_arena_experimental_dir=tmp_path / "exp",
        evolve_subprocess_fn=_fake_run,
    )
    assert all("--max-turns" in c and c[c.index("--max-turns") + 1] == "18" for c in seen_cmds)
    assert all("DO NOT use top-level import/export" in p and "verify-match.mjs" in p for p in seen_prompts)
    assert [ep["reward"] for ep in episodes] == [0.0, 0.0]






