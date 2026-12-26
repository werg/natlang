#!/usr/bin/env python3
"""Unit and dry-run CLI tests for scripts/neuralese_data/tinker_game_selfplay.py."""
from __future__ import annotations

import io
import json
import math
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = REPO_ROOT / "scripts" / "neuralese_data"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import tinker_game_selfplay as tgs  # noqa: E402


class TestEloMath(unittest.TestCase):
    def test_two_player_equal_rating_win_loss_and_draw(self) -> None:
        base = {"alpha": 1200.0, "beta": 1200.0}
        after_win = tgs.compute_elo_update(
            base,
            [{"factionId": "alpha", "score": 150.0}, {"factionId": "beta", "score": 90.0}],
            k_factor=24.0,
        )
        self.assertAlmostEqual(after_win["alpha"], 1212.0, places=6)
        self.assertAlmostEqual(after_win["beta"], 1188.0, places=6)
        self.assertAlmostEqual(after_win["alpha"] + after_win["beta"], 2400.0, places=9)

        after_draw = tgs.compute_elo_update(
            base,
            [{"factionId": "alpha", "score": 100.0}, {"factionId": "beta", "score": 100.0}],
            k_factor=24.0,
        )
        self.assertAlmostEqual(after_draw["alpha"], 1200.0, places=6)
        self.assertAlmostEqual(after_draw["beta"], 1200.0, places=6)

    def test_upset_rewards_larger_elo_delta_than_favorite_win(self) -> None:
        ratings = {"underdog": 1000.0, "favorite": 1400.0}
        upset = tgs.compute_elo_update(ratings, [("underdog", 200.0), ("favorite", 100.0)], k_factor=24.0)
        chalk = tgs.compute_elo_update(ratings, [("favorite", 200.0), ("underdog", 100.0)], k_factor=24.0)
        upset_gain = upset["underdog"] - ratings["underdog"]
        chalk_gain = chalk["favorite"] - ratings["favorite"]
        self.assertGreater(upset_gain, 20.0)
        self.assertLess(chalk_gain, 4.0)
        self.assertGreater(upset_gain, chalk_gain)

    def test_multiplayer_zero_sum_order_invariance_and_untouched_preservation(self) -> None:
        ratings = {"a": 1250.0, "b": 1200.0, "c": 1180.0, "d": 1150.0, "bystander": 1333.0}
        standings_1 = [
            {"competitor_id": "d", "score": 300.0},
            {"competitor_id": "b", "score": 210.0},
            {"competitor_id": "c", "score": 210.0},
            {"competitor_id": "a", "score": 120.0},
        ]
        standings_2 = list(reversed(standings_1))

        out1 = tgs.compute_elo_update(ratings, standings_1, k_factor=24.0)
        out2 = tgs.compute_elo_update(ratings, standings_2, k_factor=24.0)

        self.assertAlmostEqual(out1["bystander"], 1333.0, places=9)
        for cid in ("a", "b", "c", "d"):
            self.assertAlmostEqual(out1[cid], out2[cid], places=9)

        delta_sum = sum(out1[cid] - ratings[cid] for cid in ("a", "b", "c", "d"))
        self.assertAlmostEqual(delta_sum, 0.0, places=9)
        self.assertGreater(out1["d"], ratings["d"])
        self.assertLess(out1["a"], ratings["a"])

    def test_duplicate_competitor_raises(self) -> None:
        with self.assertRaises(ValueError):
            tgs.compute_elo_update({}, [("dup", 10.0), ("dup", 20.0)])


class TestGameObjectiveReward(unittest.TestCase):
    def test_typecheck_failure_forces_strict_zero_reward(self) -> None:
        res = tgs.compute_game_reward(
            won=True,
            candidate_score=500.0,
            rival_top_score=50.0,
            actions_applied=20,
            actions_rejected=0,
            delegations=6,
            ticks_played=20,
            type_errors=1,
        )
        self.assertEqual(res["reward"], 0.0)
        self.assertTrue(res["zero_gated"])
        self.assertEqual(res["zero_reason"], "typecheck_failed")

    def test_illegal_actions_hard_zero_gates(self) -> None:
        all_illegal = tgs.compute_game_reward(
            won=True,
            candidate_score=200.0,
            rival_top_score=100.0,
            actions_applied=0,
            actions_rejected=5,
            delegations=4,
            ticks_played=20,
        )
        self.assertEqual(all_illegal["reward"], 0.0)
        self.assertTrue(all_illegal["zero_gated"])
        self.assertEqual(all_illegal["zero_reason"], "all_actions_illegal")

        strict_illegal = tgs.compute_game_reward(
            won=True,
            candidate_score=200.0,
            rival_top_score=100.0,
            actions_applied=19,
            actions_rejected=1,
            delegations=4,
            ticks_played=20,
            illegal_action_hard_fail=True,
        )
        self.assertEqual(strict_illegal["reward"], 0.0)
        self.assertTrue(strict_illegal["zero_gated"])
        self.assertEqual(strict_illegal["zero_reason"], "illegal_action")

    def test_margin_legality_delegation_and_runtime_error_scaling(self) -> None:
        strong = tgs.compute_game_reward(
            won=True,
            candidate_score=240.0,
            rival_top_score=120.0,
            baseline_score=100.0,
            actions_applied=20,
            actions_rejected=0,
            delegations=5,
            ticks_played=20,
            directive_max_chars=240,
        )
        narrow = tgs.compute_game_reward(
            won=True,
            candidate_score=125.0,
            rival_top_score=120.0,
            baseline_score=100.0,
            actions_applied=20,
            actions_rejected=0,
            delegations=5,
            ticks_played=20,
            directive_max_chars=240,
        )
        no_delegation = tgs.compute_game_reward(
            won=True,
            candidate_score=240.0,
            rival_top_score=120.0,
            actions_applied=20,
            actions_rejected=0,
            delegations=0,
            ticks_played=20,
        )
        bloated_directives = tgs.compute_game_reward(
            won=True,
            candidate_score=240.0,
            rival_top_score=120.0,
            actions_applied=20,
            actions_rejected=0,
            delegations=5,
            ticks_played=20,
            directive_max_chars=720,
        )
        with_errors = tgs.compute_game_reward(
            won=True,
            candidate_score=240.0,
            rival_top_score=120.0,
            actions_applied=16,
            actions_rejected=4,
            delegations=5,
            ticks_played=20,
            runtime_errors=2,
        )
        loss = tgs.compute_game_reward(
            won=False,
            candidate_score=60.0,
            rival_top_score=180.0,
            baseline_score=90.0,
            actions_applied=20,
            actions_rejected=0,
            delegations=5,
            ticks_played=20,
        )

        self.assertFalse(strong["zero_gated"])
        self.assertTrue(strong["beat_baseline"])
        self.assertAlmostEqual(strong["improvement_over_baseline"], 140.0, places=4)
        self.assertGreater(strong["reward"], narrow["reward"])
        self.assertGreater(strong["reward"], no_delegation["reward"])
        self.assertGreater(strong["reward"], bloated_directives["reward"])
        self.assertGreater(strong["reward"], with_errors["reward"])
        self.assertGreater(narrow["reward"], loss["reward"])
        self.assertFalse(loss["beat_baseline"])
        self.assertEqual(no_delegation["components"]["worker_delegation_efficiency"], 0.0)
        self.assertAlmostEqual(with_errors["components"]["legality_score"], 0.8, places=4)
        self.assertTrue(0.0 <= loss["reward"] <= strong["reward"] <= 1.0)


class TestSwarmMatchupsAndTaskFormatting(unittest.TestCase):
    def test_select_swarm_matchups_covers_baselines_and_peers(self) -> None:
        cands = ["swarm-a:fleet-armada", "swarm-b:fleet-armada", "swarm-c:fleet-armada"]
        ratings = {
            "swarm-a:fleet-armada": 1240.0,
            "swarm-b:fleet-armada": 1235.0,
            "swarm-c:fleet-armada": 1150.0,
        }
        matchups = tgs.select_swarm_matchups(
            cands,
            baselines=("weak_baseline", "balanced_baseline"),
            ratings=ratings,
            factions_per_match=2,
            peer_pairs_per_candidate=2,
            seed=77,
        )
        anchors = [m for m in matchups if m["match_kind"] == "baseline_anchor"]
        peers = [m for m in matchups if m["match_kind"] == "peer_selfplay"]

        # 3 candidates x 2 baselines = 6 anchor matches
        self.assertEqual(len(anchors), 6)
        self.assertGreaterEqual(len(peers), 3)

        # Every candidate appears in both anchor and peer matches with no self-play duplicates
        for c in cands:
            self.assertTrue(any(c in m["participants"] for m in anchors))
            self.assertTrue(any(c in m["participants"] for m in peers))
        seen_peer_sets = set()
        for m in peers:
            self.assertEqual(len(m["participants"]), 2)
            self.assertEqual(len(set(m["participants"])), 2)
            key = tuple(sorted(m["participants"]))
            self.assertNotIn(key, seen_peer_sets)
            seen_peer_sets.add(key)

        # Determinism check
        matchups_repeat = tgs.select_swarm_matchups(
            cands,
            baselines=("weak_baseline", "balanced_baseline"),
            ratings=ratings,
            factions_per_match=2,
            peer_pairs_per_candidate=2,
            seed=77,
        )
        self.assertEqual(matchups, matchups_repeat)

    def test_select_swarm_matchups_multi_seat(self) -> None:
        cands = ["a", "b", "c", "d"]
        matchups = tgs.select_swarm_matchups(
            cands,
            baselines=("weak_baseline", "balanced_baseline"),
            factions_per_match=4,
            peer_pairs_per_candidate=1,
            seed=19,
        )
        anchors = [m for m in matchups if m["match_kind"] == "baseline_anchor"]
        peers = [m for m in matchups if m["match_kind"] == "peer_selfplay"]
        self.assertEqual(len(anchors), 4)
        self.assertGreaterEqual(len(peers), 1)
        for m in matchups:
            self.assertEqual(len(m["participants"]), 4)
            self.assertEqual(len(set(m["participants"])), 4)

    def test_format_evolve_task_spec_structure_and_validation(self) -> None:
        spec = tgs.format_evolve_task_spec(
            world_id="hex-01-iron-isthmus",
            title="Iron Isthmus",
            family="grand-strategy-hex",
            faction_id="iron_pact",
            faction_name="Iron Pact",
            objective="Hold the central choke points and maintain supply lines.",
            workspace_dir="/tmp/ws-hex-01",
            split="train",
            faction_count=3,
            max_ticks=36,
            worker_mode="tinker",
            tags=["chokepoint"],
        )
        self.assertEqual(spec["id"], "game-arena:hex-01-iron-isthmus")
        self.assertEqual(spec["domain"], "game-arenas")
        self.assertEqual(spec["taskFamily"], "grand-strategy-hex")
        self.assertEqual(spec["sourceGroup"], "grand-strategy-hex:hex-01-iron-isthmus")
        self.assertEqual(spec["split"], "train")
        self.assertEqual(spec["packages"], ["spatial-grand-strategy", "swarm-delegation"])
        self.assertIn("--worker", spec["verifierCommand"])
        self.assertIn("tinker", spec["verifierCommand"])
        self.assertIn("chokepoint", spec["tags"])
        self.assertEqual(spec["metadata"]["factionCount"], 3)

        with self.assertRaises(ValueError):
            tgs.format_evolve_task_spec(
                world_id="bad",
                title="Bad",
                family="grand-strategy-hex",
                faction_id="f0",
                faction_name="F0",
                objective="Test",
                workspace_dir="/tmp/bad",
                split="invalid_split",
            )


class TestSplitIsolationAndEpisodeExport(unittest.TestCase):
    def _sample_record(self, *, world_id: str, split: str) -> dict:
        reward_info = tgs.compute_game_reward(
            won=True,
            candidate_score=180.0,
            rival_top_score=120.0,
            baseline_score=95.0,
            actions_applied=18,
            actions_rejected=1,
            delegations=4,
            ticks_played=20,
        )
        return tgs.export_selfplay_record(
            world_id=world_id,
            family="cyber-grid-wars",
            split=split,
            faction_id="blue_soc",
            lineage_id="swarm-a:cyber-grid-wars",
            generation=1,
            match_kind="baseline_anchor",
            participants=["swarm-a:cyber-grid-wars", "balanced_baseline"],
            seed=11,
            reward_info=reward_info,
            won=True,
            rank=1,
            candidate_score=180.0,
            rival_top_score=120.0,
            baseline_score=95.0,
            ticks_played=20,
            standings=[
                {"competitor_id": "swarm-a:cyber-grid-wars", "score": 180.0, "rank": 1},
                {"competitor_id": "balanced_baseline", "score": 120.0, "rank": 2},
            ],
            telemetry={"actionsApplied": 18, "actionsRejected": 1, "delegations": 4},
            elo_before=1200.0,
            elo_after=1212.0,
            doctrine="return [ctx.act('patch')];",
            worker_directives={"triage": "Prioritize zero-day containment; avoid false quarantines."},
            strategy="# Blue SOC playbook",
            git_commit="abc123",
        )

    def test_episode_schema_and_split_isolation(self) -> None:
        train_rec = self._sample_record(world_id="cyber-01", split="train")
        holdout_rec = self._sample_record(world_id="cyber-12-held", split="holdout")

        self.assertEqual(train_rec["schema"], "natlang.game-selfplay-episode/v1")
        self.assertEqual(train_rec["split"], "train")
        self.assertEqual(train_rec["collection"], "experimental/game-selfplay-arenas")
        self.assertEqual(train_rec["elo_delta"], 12.0)
        self.assertTrue(train_rec["passed"])
        self.assertEqual(len(train_rec["codebase"]["sha256"]), 64)

        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            # Refuses holdout when only train is allowed
            with self.assertRaises(ValueError):
                tgs.write_selfplay_episodes([train_rec, holdout_rec], tmp, allowed_splits=("train",))

            # Separates splits into distinct files and blocks excluded IDs on train
            blocked_rec = self._sample_record(world_id="cyber-blocked", split="train")
            report = tgs.write_selfplay_episodes(
                [train_rec, blocked_rec, holdout_rec],
                tmp,
                allowed_splits=("train", "holdout"),
                excluded_ids={"game-arena:cyber-blocked"},
            )
            self.assertEqual(report["counts"]["train"], 1)
            self.assertEqual(report["counts"]["holdout"], 1)
            self.assertEqual(report["skipped_excluded"], 1)

            train_lines = (tmp / "episodes_train.jsonl").read_text(encoding="utf-8").strip().splitlines()
            holdout_lines = (tmp / "episodes_holdout.jsonl").read_text(encoding="utf-8").strip().splitlines()
            self.assertEqual(len(train_lines), 1)
            self.assertEqual(len(holdout_lines), 1)
            self.assertEqual(json.loads(train_lines[0])["world_id"], "cyber-01")
            self.assertEqual(json.loads(holdout_lines[0])["world_id"], "cyber-12-held")

    def test_holdout_guards_on_swarm_step_and_evolve_run(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            # swarm-step refuses holdout unless allow_holdout_eval=True
            with self.assertRaises(ValueError):
                tgs.run_swarm_step(out_dir=tmp, split="holdout", worlds=1, dry_run=True)

            # With allow_holdout_eval=True, runs eval-only and writes only episodes_holdout.jsonl
            res = tgs.run_swarm_step(
                out_dir=tmp,
                split="holdout",
                worlds=1,
                generations=1,
                factions_per_swarm=2,
                allow_holdout_eval=True,
                dry_run=True,
            )
            self.assertTrue(res["ok"])
            self.assertTrue(res["eval_only"])
            self.assertTrue((tmp / "episodes_holdout.jsonl").is_file())
            self.assertFalse((tmp / "episodes_train.jsonl").exists())

            # build_evolve_run_command disables architect on holdout, enables on train
            cmd_holdout = tgs.build_evolve_run_command(
                tasks_file=tmp / "h.json",
                out_dir=tmp / "out-h",
                split="holdout",
            )
            self.assertIn("--no-architect", cmd_holdout)
            self.assertNotIn("--architect-profile", cmd_holdout)

            cmd_train = tgs.build_evolve_run_command(
                tasks_file=tmp / "t.json",
                out_dir=tmp / "out-t",
                split="train",
            )
            self.assertIn("--architect", cmd_train)
            self.assertIn("tinker-inkling-architect", cmd_train)
            self.assertIn("tinker-inkling", cmd_train)


class TestDryRunCLIAndLeagueReport(unittest.TestCase):
    def _run_cli(self, argv: list[str]) -> tuple[int, str]:
        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = tgs.main(argv)
        return rc, buf.getvalue()

    def test_build_tasks_dry_run_cli(self) -> None:
        rc, out = self._run_cli(["build-tasks", "--dry-run", "--json"])
        self.assertEqual(rc, 0)
        data = json.loads(out)
        self.assertTrue(data["ok"])
        self.assertTrue(data["dry_run"])
        self.assertTrue(any("build-tasks.mjs" in part for part in data["command"]))

    def test_swarm_step_and_elo_report_end_to_end_dry_run(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            out_dir = Path(td) / "exp-selfplay"
            rc, out = self._run_cli(
                [
                    "swarm-step",
                    "--worlds",
                    "2",
                    "--generations",
                    "2",
                    "--factions-per-swarm",
                    "3",
                    "--split",
                    "train",
                    "--out-dir",
                    str(out_dir),
                    "--dry-run",
                    "--json",
                ]
            )
            self.assertEqual(rc, 0)
            payload = json.loads(out)
            self.assertTrue(payload["ok"])
            self.assertEqual(len(payload["generations"]), 2)
            self.assertGreater(payload["export"]["counts"]["train"], 0)
            self.assertTrue((out_dir / "league_state.json").is_file())
            self.assertTrue((out_dir / "league_history.jsonl").is_file())
            self.assertTrue((out_dir / "episodes_train.jsonl").is_file())

            # Validate every exported JSONL row
            for line in (out_dir / "episodes_train.jsonl").read_text(encoding="utf-8").splitlines():
                row = json.loads(line)
                self.assertEqual(row["schema"], "natlang.game-selfplay-episode/v1")
                self.assertEqual(row["split"], "train")
                self.assertTrue(0.0 <= row["reward"] <= 1.0)
                self.assertIn("win_bonus", row["reward_components"])

            # Verify elo-report (JSON + human text) includes all 10 families
            rc_json, out_json = self._run_cli(["elo-report", "--out-dir", str(out_dir), "--json"])
            self.assertEqual(rc_json, 0)
            report_data = json.loads(out_json)
            self.assertEqual(len(report_data["families"]), len(tgs.ENGINE_FAMILY_IDS))
            self.assertGreater(report_data["total_matches"], 0)
            self.assertGreater(len(report_data["leaderboard"]), 0)

            rc_txt, out_txt = self._run_cli(["elo-report", "--out-dir", str(out_dir)])
            self.assertEqual(rc_txt, 0)
            self.assertIn(f"{len(tgs.ENGINE_FAMILY_IDS)} Engine Families Breakdown", out_txt)
            for fam_id in tgs.ENGINE_FAMILY_IDS:
                self.assertIn(fam_id, out_txt)

    def test_evolve_run_dry_run_cli(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            out_dir = Path(td) / "evolve-out"
            rc, out = self._run_cli(
                [
                    "evolve-run",
                    "--split",
                    "sanity",
                    "--family",
                    "guild-markets",
                    "--limit",
                    "2",
                    "--out-dir",
                    str(out_dir),
                    "--dry-run",
                    "--json",
                ]
            )
            self.assertEqual(rc, 0)
            payload = json.loads(out)
            self.assertTrue(payload["ok"])
            self.assertTrue(payload["dry_run"])
            self.assertEqual(payload["split"], "sanity")
            self.assertGreaterEqual(payload["task_count"], 1)
            self.assertLessEqual(payload["task_count"], 2)
            self.assertTrue(Path(payload["tasks_file"]).is_file())
            self.assertIn("tinker-inkling", payload["command"])
            self.assertIn("tinker-inkling-architect", payload["command"])

    def test_tinker_env_and_json_extraction_helpers(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            key_path = Path(td) / "tinker.key"
            key_path.write_text("export TINKER_API_KEY='secret-test-key'\n", encoding="utf-8")
            env = tgs.build_tinker_subprocess_env(key_file=key_path, base_env={})
            self.assertEqual(env["TINKER_API_KEY"], "secret-test-key")
            self.assertEqual(env["TINKER_OAI_BASE_URL"], tgs.TINKER_OAI_BASE_URL)

        fenced = 'Here is the upgrade:\n```json\n{"doctrine": "return [];", "worker_directives": {"scout": "Focus flanks"}}\n```'
        parsed = tgs._extract_json_block(fenced)
        self.assertIsNotNone(parsed)
        assert parsed is not None
        self.assertEqual(parsed["doctrine"], "return [];")
        self.assertEqual(parsed["worker_directives"]["scout"], "Focus flanks")


if __name__ == "__main__":
    unittest.main()
