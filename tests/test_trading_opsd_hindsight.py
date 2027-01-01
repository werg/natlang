"""Tests for Causal Best-Trades-of-the-Day Hindsight OPSD and Teacher Reasoning-RL Verifier."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "training" / "neuralese"))

from natlang_neuralese.rl.tinker_rubrics import score_episode_by_rubric
from natlang_neuralese.trading import (
    MarketQuote,
    NewsEvent,
    PointInTimeCatalog,
    attribute_causal_pre_entry_sources,
    build_opsd_privileged_block,
    enforce_train_only_custody,
    run_causal_best_trades_opsd_pipeline,
    scan_best_trades_of_day,
    synthesize_verified_causal_teacher_trace,
    verify_teacher_reasoning_rollout,
)


def _bars(sym: str, prices: list[float], t0: float = 1_750_000_000.0, step: float = 3600.0, vol: float = 1_000_000.0) -> list[MarketQuote]:
    out: list[MarketQuote] = []
    for i, p in enumerate(prices):
        out.append(
            MarketQuote(
                symbol=sym,
                timestamp=t0 + i * step,
                open=p,
                high=p * 1.003,
                low=p * 0.997,
                close=p,
                volume=vol,
            )
        )
    return out


def test_custody_fails_closed_on_non_train_splits(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="train"):
        enforce_train_only_custody("held")
    with pytest.raises(ValueError, match="train"):
        scan_best_trades_of_day(session_bars={}, split="dev")
    with pytest.raises(ValueError, match="train"):
        build_opsd_privileged_block(session_date="2025-06-15", t_entry=1_750_000_000.0, dossiers=[], split="test")
    cat = PointInTimeCatalog(tmp_path / "custody.sqlite")
    with pytest.raises(ValueError, match="train"):
        run_causal_best_trades_opsd_pipeline(cat, out_dir=tmp_path / "out", split="confirmation")


def test_best_trades_scanner_finds_multiple_clean_trades_and_penalizes_whipsaw() -> None:
    # SPY flat; NVDA clean +6% rally; LLY clean -5% drop; XOM choppy whipsaw (-8% drawdown then +3% close)
    session = {
        "SPY": _bars("SPY", [500.0, 500.5, 500.2, 500.8, 501.0]),
        "NVDA": _bars("NVDA", [100.0, 101.5, 103.0, 104.5, 106.0]),
        "AMD": _bars("AMD", [100.0, 99.6, 99.2, 98.8, 98.5]),
        "LLY": _bars("LLY", [800.0, 790.0, 780.0, 770.0, 760.0]),
        "XOM": _bars("XOM", [100.0, 92.0, 93.0, 97.0, 103.0]),
    }
    trades = scan_best_trades_of_day(
        session_bars=session,
        benchmark_symbol="SPY",
        split="train",
        top_k=4,
        min_net_alpha_bps=50.0,
        min_clean_score=0.8,
        include_pairs=True,
    )
    assert len(trades) >= 2
    syms_and_kinds = [(t.symbol, t.direction, t.trade_kind) for t in trades]
    assert ("NVDA", "buy", "single_long") in syms_and_kinds
    assert ("LLY", "sell", "single_short") in syms_and_kinds
    # Choppy whipsaw XOM (-8% adverse excursion for +3% end) must NOT beat clean NVDA/LLY
    assert trades[0].symbol != "XOM"
    assert all(t.symbol != "XOM" for t in trades[:2])


def test_causal_source_firewall_and_unforeseeable_shock_abstention() -> None:
    t_entry = 1_750_000_000.0
    session = {
        "SPY": _bars("SPY", [500.0, 500.2], t0=t_entry, step=86400.0),
        "NVDA": _bars("NVDA", [100.0, 107.0], t0=t_entry, step=86400.0),
        "LLY": _bars("LLY", [800.0, 860.0], t0=t_entry, step=86400.0),
    }
    trades = scan_best_trades_of_day(
        session_bars=session,
        benchmark_symbol="SPY",
        split="train",
        top_k=3,
        include_pairs=False,
    )
    by_sym = {t.symbol: t for t in trades}
    assert "NVDA" in by_sym and "LLY" in by_sym

    news = [
        # Pre-entry SEC 8-K + supply-chain spillover for NVDA (strictly <= t_entry)
        NewsEvent(
            event_id="sec_nvda_8k_pre",
            timestamp=t_entry - 3600.0,
            source="sec_edgar",
            headline="8-K Item 2.02: NVDA raises AI datacenter revenue guidance sharply above consensus",
            body="Official SEC filing pre-market.",
            symbols=("NVDA",),
            category="filing_8k",
            importance=0.92,
            authority_tier=4,
        ),
        NewsEvent(
            event_id="spillover_amd_pre",
            timestamp=t_entry - 7200.0,
            source="finnhub:reuters",
            headline="AMD reports surging GPU server orders across hyperscalers",
            body="Peer demand surge.",
            symbols=("AMD",),
            category="news",
            importance=0.75,
            authority_tier=3,
        ),
        # Post-entry surprise shock for LLY (strictly AFTER t_entry — unforeseeable!)
        NewsEvent(
            event_id="post_lly_fda_shock",
            timestamp=t_entry + 14400.0,
            source="sec_edgar",
            headline="8-K: LLY announces surprise mid-day FDA fast-track approval",
            body="Unannounced post-entry shock.",
            symbols=("LLY",),
            category="filing_8k",
            importance=0.95,
            authority_tier=4,
        ),
    ]

    nvda_dossier = attribute_causal_pre_entry_sources(by_sym["NVDA"], all_news=news)
    lly_dossier = attribute_causal_pre_entry_sources(by_sym["LLY"], all_news=news)

    # NVDA must be causally admitted with BOTH direct SEC filing and AMD spillover; ZERO post-entry leakage
    assert nvda_dossier.admissibility == "positive_trade_opsd"
    nvda_ids = {s.source_id for s in nvda_dossier.pre_entry_sources}
    assert "sec_nvda_8k_pre" in nvda_ids
    assert "spillover_amd_pre" in nvda_ids
    assert all(s.timestamp <= t_entry for s in nvda_dossier.pre_entry_sources)

    # LLY had ZERO pre-entry sources and 1 post-entry surprise shock -> MUST convert to HOLD abstention!
    assert lly_dossier.admissibility == "abstention_hold_opsd"
    assert lly_dossier.post_entry_surprise_count == 1
    assert "post_lly_fda_shock" not in {s.source_id for s in lly_dossier.pre_entry_sources}


def test_teacher_verifier_and_rubric_reject_leakage_and_reward_causal_derivation() -> None:
    t_entry = 1_750_000_000.0
    session = {
        "SPY": _bars("SPY", [500.0, 500.2], t0=t_entry, step=86400.0),
        "NVDA": _bars("NVDA", [100.0, 106.5], t0=t_entry, step=86400.0),
    }
    trade = scan_best_trades_of_day(session_bars=session, split="train", include_pairs=False)[0]
    ev_pre = NewsEvent(
        event_id="sec_nvda_202",
        timestamp=t_entry - 1800.0,
        source="sec_edgar",
        headline="8-K Item 2.02: NVDA beats earnings and raises guidance",
        body="Official 8-K.",
        symbols=("NVDA",),
        category="filing_8k",
        importance=0.90,
        authority_tier=4,
    )
    dossier = attribute_causal_pre_entry_sources(trade, all_news=[ev_pre])
    priv = build_opsd_privileged_block(session_date="2025-06-15", t_entry=t_entry, dossiers=[dossier], split="train")
    assert priv["mode"] == "positive_best_trades"
    assert priv["jolt_declaration"]["student_kl"] == "forward"

    # 1. Clean causal teacher trace passes and is admitted
    reasoning, actions, cited = synthesize_verified_causal_teacher_trace(privileged_block=priv, dossiers=[dossier])
    good = verify_teacher_reasoning_rollout(
        reasoning_text=reasoning,
        proposed_actions=actions,
        cited_source_ids=cited,
        privileged_block=priv,
        all_visible_pre_entry_ids=["sec_nvda_202"],
        post_entry_forbidden_ids=["post_close_recap_999"],
    )
    assert good.passed is True
    assert good.admit_to_student_opsd is True
    assert good.hindsight_leakage_detected is False
    assert good.reward > 0.85

    # 2. Hindsight-leaking teacher trace MUST be rejected with -1.0 reward
    leaky = verify_teacher_reasoning_rollout(
        reasoning_text="In hindsight, NVDA went on to rally +6.5% after sec_nvda_202 so we should buy NVDA.",
        proposed_actions=[{"symbol": "NVDA", "side": "buy"}],
        cited_source_ids=["sec_nvda_202"],
        privileged_block=priv,
        all_visible_pre_entry_ids=["sec_nvda_202"],
        post_entry_forbidden_ids=["post_close_recap_999"],
    )
    assert leaky.hindsight_leakage_detected is True
    assert leaky.admit_to_student_opsd is False
    assert leaky.reward == -1.0

    # 3. Hallucinated citation fails admission
    halluc = verify_teacher_reasoning_rollout(
        reasoning_text="Buying NVDA based on fabricated rumor source.",
        proposed_actions=[{"symbol": "NVDA", "side": "buy"}],
        cited_source_ids=["fake_id_does_not_exist"],
        privileged_block=priv,
        all_visible_pre_entry_ids=["sec_nvda_202"],
    )
    assert halluc.admit_to_student_opsd is False
    assert "fake_id_does_not_exist" in halluc.fabricated_citations

    # 4. Tinker rubric dispatch for 'evolve_trading_opsd_teacher' works end to end
    outcome, rub = score_episode_by_rubric(
        "evolve_trading_opsd_teacher",
        scored_row={
            "opsd_teacher_report": {
                "reasoning_text": reasoning,
                "proposed_actions": actions,
                "cited_source_ids": cited,
                "privileged_block": priv,
                "all_visible_pre_entry_ids": ["sec_nvda_202"],
                "post_entry_forbidden_ids": ["post_close_recap_999"],
            }
        },
    )
    assert outcome == "pass"
    assert rub.family == "evolve_trading_opsd_teacher"
    assert rub.reward > 0.85


def test_end_to_end_opsd_pipeline_on_catalog(tmp_path: Path) -> None:
    cat = PointInTimeCatalog(tmp_path / "mini_opsd.sqlite")
    t0 = 1_750_000_000.0
    # Build 12 daily bars for SPY, NVDA, LLY with clear catalyst days & quiet/shock days
    spy_px = [500.0 + 0.5 * i for i in range(12)]
    nvda_px = [100.0, 100.5, 101.0, 101.2, 101.5, 101.8, 102.0, 109.0, 109.5, 109.2, 110.0, 110.2]
    lly_px = [800.0, 801.0, 802.0, 801.5, 803.0, 802.0, 804.0, 805.0, 806.0, 855.0, 854.0, 856.0]
    cat.ingest_quotes(_bars("SPY", spy_px, t0=t0, step=86400.0))
    cat.ingest_quotes(_bars("NVDA", nvda_px, t0=t0, step=86400.0))
    cat.ingest_quotes(_bars("LLY", lly_px, t0=t0, step=86400.0))
    # Day 6 -> Day 7 NVDA rally has a pre-entry 8-K catalyst; Day 8 -> Day 9 LLY rally has NO pre-entry news (post-entry shock)
    cat.ingest_news(
        [
            NewsEvent(
                event_id="sec_nvda_day6",
                timestamp=t0 + 6 * 86400.0 - 1800.0,
                source="sec_edgar",
                headline="8-K Item 2.02: NVDA beats estimates and raises guidance",
                body="Official SEC filing.",
                symbols=("NVDA",),
                category="filing_8k",
                importance=0.92,
                authority_tier=4,
            ),
            NewsEvent(
                event_id="post_lly_day9_shock",
                timestamp=t0 + 8 * 86400.0 + 18000.0,
                source="sec_edgar",
                headline="8-K: LLY surprise midday FDA approval",
                body="Unannounced post-entry shock.",
                symbols=("LLY",),
                category="filing_8k",
                importance=0.95,
                authority_tier=4,
            ),
        ]
    )

    out_dir = tmp_path / "opsd_out"
    res = run_causal_best_trades_opsd_pipeline(
        cat,
        out_dir=out_dir,
        split="train",
        max_sessions=10,
        horizon_days=1,
        top_k_trades_per_day=3,
    )
    assert res["ok"] is True
    assert res["counts"]["causally_foreseeable_trades"] >= 1
    assert res["counts"]["admitted_positive_episodes"] >= 1
    assert res["counts"]["admitted_abstention_episodes"] >= 1
    assert res["counts"]["hindsight_leakage_rejections"] == 0

    jolt_packet = json.loads(Path(res["jolt_packet_path"]).read_text(encoding="utf-8"))
    assert jolt_packet["schema"] == "natlang.trading.opsd-jolt-packet/1"
    assert jolt_packet["jolt_declaration"]["student_kl"] == "forward"
    sft_lines = Path(res["verified_sft_path"]).read_text(encoding="utf-8").strip().splitlines()
    assert len(sft_lines) == res["counts"]["admitted_total"]
    grpo_batch = json.loads(Path(res["reasoning_rl_grpo_path"]).read_text(encoding="utf-8"))
    assert grpo_batch["schema"] == "natlang.trading.reasoning-rl-grpo-batch/1"
    assert res["counts"]["reasoning_rl_groups"] >= 1
    assert res["counts"]["reasoning_rl_rollouts"] >= 4
    tool_sft_lines = Path(res["reasoning_rl_tool_sft_path"]).read_text(encoding="utf-8").strip().splitlines()
    assert len(tool_sft_lines) >= 1


def test_reasoning_rl_sandbox_pit_wall_multihop_and_live_http_tool_loop(tmp_path: Path) -> None:
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    from natlang_neuralese.trading import (
        PointInTimeResearchSandbox,
        run_teacher_reasoning_rl_group,
        score_reasoning_rl_teacher_episode,
    )

    cat = PointInTimeCatalog(tmp_path / "rrl.sqlite")
    t_entry = 1_750_500_000.0
    # 10 trailing bars up to t_entry (with volume surge at t_entry) + 1 post-entry bar
    nvda_bars = _bars("NVDA", [100.0, 100.2, 100.4, 100.1, 100.3, 100.5, 100.8, 101.0, 101.2, 104.0], t0=t_entry - 9 * 3600.0, step=3600.0, vol=1_000_000.0)
    nvda_bars[-1] = MarketQuote("NVDA", t_entry, 101.2, 104.5, 101.0, 104.0, 3_500_000.0)
    spy_bars = _bars("SPY", [500.0 + 0.1 * i for i in range(10)], t0=t_entry - 9 * 3600.0, step=3600.0)
    cat.ingest_quotes(nvda_bars + spy_bars)
    cat.ingest_news(
        [
            NewsEvent("sec_nvda_pre", t_entry - 1800.0, "sec_edgar", "8-K Item 2.02: NVDA beats and raises AI guidance", "SEC 8-K", ("NVDA",), category="filing_8k", importance=0.9, authority_tier=4),
            NewsEvent("peer_amd_pre", t_entry - 3600.0, "finnhub:reuters", "AMD confirms surging AI GPU demand", "Reuters wire", ("AMD",), category="news", importance=0.8, authority_tier=3),
            NewsEvent("post_nvda_leak", t_entry + 1800.0, "sec_edgar", "Post-entry closing recap: NVDA jumped +6%", "Post-entry", ("NVDA",), category="news", importance=0.9, authority_tier=4),
        ]
    )

    sandbox = PointInTimeResearchSandbox(catalog=cat, t_entry=t_entry, benchmark_symbol="SPY")
    sec_res = sandbox.execute_tool_call("get_sec_filings", {"symbol": "NVDA"})
    peer_res = sandbox.execute_tool_call("get_supply_chain_and_peers", {"symbol": "NVDA"})
    micro_res = sandbox.execute_tool_call("get_market_microstructure", {"symbol": "NVDA"})
    assert sec_res["count"] == 1
    assert peer_res["count"] == 1
    assert len(micro_res["signals"]) >= 1
    # Hard PIT wall: post_nvda_leak MUST NEVER be returned by any sandbox tool!
    assert "post_nvda_leak" not in sandbox.retrieved_source_ids

    # Verify tool-grounding + multi-hop bonus scoring
    session = {
        "SPY": _bars("SPY", [500.9, 501.0], t0=t_entry, step=86400.0),
        "NVDA": _bars("NVDA", [104.0, 111.0], t0=t_entry, step=86400.0),
    }
    trade = scan_best_trades_of_day(session_bars=session, split="train", include_pairs=False)[0]
    dossier = attribute_causal_pre_entry_sources(trade, all_news=cat.news_between(t_entry - 86400.0, t_entry), pre_entry_bars_by_symbol={"NVDA": nvda_bars})
    priv = build_opsd_privileged_block(session_date="2025-06-21", t_entry=t_entry, dossiers=[dossier], split="train")
    _, grounding, mhop, total_r, action_ll = score_reasoning_rl_teacher_episode(
        reasoning_text="Pre-entry SEC filing [sec_nvda_pre] and peer demand [peer_amd_pre] support BUY NVDA.",
        proposed_actions=[{"symbol": "NVDA", "side": "buy"}],
        cited_source_ids=["sec_nvda_pre", "peer_amd_pre"],
        sandbox=sandbox,
        privileged_block=priv,
        all_visible_pre_entry_ids=["sec_nvda_pre", "peer_amd_pre"],
        post_entry_forbidden_ids=["post_nvda_leak"],
        student_prompt="Pre-entry market state",
    )
    assert grounding == 1.0
    assert mhop == 0.10
    assert action_ll is not None
    assert action_ll.likelihood_lift_nats > 0.5
    assert action_ll.contrast_margin_nats > 0.3
    assert total_r > 0.85

    # Verify live OpenAI-compatible multi-turn tool-calling HTTP loop with logprobs
    turn_counter = {"n": 0}

    class _MockLLM(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: object) -> None:
            return

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(length).decode("utf-8")
            req_json = json.loads(raw_body) if raw_body else {}
            if self.path.endswith("/completions") and "/chat/" not in self.path:
                prompt = str(req_json.get("prompt") or "")
                # Return exact higher logprob for target action when PRE_ENTRY_REASONING is present!
                has_z = "PRE_ENTRY_REASONING:" in prompt
                is_sell_contrast = '"side": "sell"' in prompt
                if has_z and not is_sell_contrast:
                    tok_lp = -0.18
                elif is_sell_contrast:
                    tok_lp = -2.40
                else:
                    tok_lp = -1.65
                idx_split = prompt.rfind("FINAL_ACTION_JSON:\n")
                suffix_start = idx_split + len("FINAL_ACTION_JSON:\n") if idx_split >= 0 else 0
                resp = {
                    "choices": [
                        {
                            "logprobs": {
                                "token_logprobs": [None, -0.5, tok_lp, tok_lp],
                                "text_offset": [0, 10, suffix_start, suffix_start + 5],
                            }
                        }
                    ]
                }
            else:
                turn_counter["n"] += 1
                if turn_counter["n"] == 1:
                    resp = {
                        "choices": [
                            {
                                "message": {
                                    "role": "assistant",
                                    "content": "",
                                    "tool_calls": [
                                        {"id": "tc1", "type": "function", "function": {"name": "get_sec_filings", "arguments": json.dumps({"symbol": "NVDA"})}}
                                    ],
                                },
                                "logprobs": {"content": [{"token": "get", "logprob": -0.15}]},
                            }
                        ]
                    }
                else:
                    resp = {
                        "choices": [
                            {
                                "message": {
                                    "role": "assistant",
                                    "content": "",
                                    "tool_calls": [
                                        {
                                            "id": "tc2",
                                            "type": "function",
                                            "function": {
                                                "name": "submit_causal_plan",
                                                "arguments": json.dumps(
                                                    {
                                                        "reasoning": "Pre-entry SEC 8-K [sec_nvda_pre] confirms AI guidance acceleration supporting BUY NVDA.",
                                                        "cited_source_ids": ["sec_nvda_pre"],
                                                        "actions": [{"symbol": "NVDA", "side": "buy", "notional_pct": 0.05}],
                                                    }
                                                ),
                                            },
                                        }
                                    ],
                                },
                                "logprobs": {"content": [{"token": "submit", "logprob": -0.10}]},
                            }
                        ]
                    }
            payload = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    srv = HTTPServer(("127.0.0.1", 0), _MockLLM)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        grp, best = run_teacher_reasoning_rl_group(
            catalog=cat,
            session_date="2025-06-21",
            t_entry=t_entry,
            benchmark_symbol="SPY",
            pre_bars_by_symbol={"NVDA": nvda_bars, "SPY": spy_bars},
            student_prompt="Pre-entry market state",
            privileged_block=priv,
            dossiers=[dossier],
            all_visible_pre_entry_ids=["sec_nvda_pre", "peer_amd_pre"],
            post_entry_forbidden_ids=["post_nvda_leak"],
            group_size=1,
            model_url=f"http://127.0.0.1:{port}/v1",
            model_name="mock-teacher",
        )
    finally:
        srv.shutdown()
        srv.server_close()

    assert len(grp) == 1
    assert best.verification.passed is True
    assert best.tool_grounding_ratio == 1.0
    assert len(best.sampling_logprobs) == 2
    assert len(best.tool_trace) == 2
    assert best.action_likelihood is not None
    assert best.action_likelihood.scoring_mode == "live_model_logprob"
    assert abs(best.action_likelihood.likelihood_lift_nats - (-0.18 - (-1.65))) < 1e-4
    assert abs(best.action_likelihood.contrast_margin_nats - (-0.18 - (-2.40))) < 1e-4
    assert best.segments["reasoning_segment"]["rl_gradient_enabled"] is True
    assert best.segments["action_eval_segment"]["rl_gradient_enabled"] is False
    assert best.segments["action_eval_segment"]["likelihood_reward_evaluator"] is True

    # Also verify rubric integration with segmented action-likelihood lift
    outcome_ll, rub_ll = score_episode_by_rubric(
        "evolve_trading_opsd_teacher",
        scored_row={
            "opsd_teacher_report": {
                "reasoning_text": best.reasoning,
                "proposed_actions": best.proposed_actions,
                "cited_source_ids": best.cited_source_ids,
                "privileged_block": priv,
                "all_visible_pre_entry_ids": ["sec_nvda_pre", "peer_amd_pre"],
                "action_likelihood_lift_nats": best.action_likelihood.likelihood_lift_nats,
                "contrast_margin_nats": best.action_likelihood.contrast_margin_nats,
            }
        },
    )
    assert outcome_ll == "pass"
    assert rub_ll.components["action_likelihood_lift_nats"] > 1.0
    assert rub_ll.reward > 0.85


def test_attribute_sources_handles_empty_symbols_and_none_authority_tier(tmp_path: Path) -> None:
    from natlang_neuralese.trading import PointInTimeResearchSandbox

    t_entry = 1_750_000_000.0
    session = {
        "SPY": _bars("SPY", [500.0, 500.2], t0=t_entry, step=86400.0),
        "NVDA": _bars("NVDA", [100.0, 107.0], t0=t_entry, step=86400.0),
    }
    trade = scan_best_trades_of_day(session_bars=session, split="train", include_pairs=False)[0]

    # Events with EMPTY symbols=() and authority_tier=None previously caused hard AttributeError / TypeError crashes!
    news = [
        NewsEvent(
            event_id="untagged_nvidia_pre",
            timestamp=t_entry - 1800.0,
            source="sec_edgar",
            headline="8-K Item 2.02: Nvidia raises Blackwell AI datacenter guidance",
            body="Official earnings release.",
            symbols=(),
            category="filing_8k",
            importance=0.90,
            authority_tier=None,
        ),
        NewsEvent(
            event_id="untagged_amd_spillover_pre",
            timestamp=t_entry - 3600.0,
            source="wire",
            headline="Advanced Micro Devices sees surging hyperscaler GPU demand",
            body="Semiconductor peer confirmation.",
            symbols=(),
            category="news",
            importance=0.75,
            authority_tier=None,
        ),
        NewsEvent(
            event_id="post_untagged_none_tier",
            timestamp=t_entry + 7200.0,
            source="wire",
            headline="Nvidia midday rumor",
            body="Post-entry item with None authority_tier.",
            symbols=(),
            category="rumor",
            importance=0.30,
            authority_tier=None,
        ),
    ]
    dossier = attribute_causal_pre_entry_sources(trade, all_news=news)
    assert dossier.admissibility == "positive_trade_opsd"
    src_ids = {s.source_id for s in dossier.pre_entry_sources}
    assert "untagged_nvidia_pre" in src_ids
    assert "untagged_amd_spillover_pre" in src_ids

    # Verify PointInTimeResearchSandbox also handles authority_tier=None cleanly
    cat = PointInTimeCatalog(tmp_path / "none_tier.sqlite")
    cat.ingest_news(
        [
            NewsEvent("nvda_none_tier", t_entry - 1200.0, "wire", "NVDA guidance beat", "Details", ("NVDA",), category="earnings", authority_tier=None),
            NewsEvent("amd_none_tier", t_entry - 2400.0, "wire", "AMD GPU ramp", "Details", ("AMD",), category="news", authority_tier=None),
        ]
    )
    sb = PointInTimeResearchSandbox(catalog=cat, t_entry=t_entry)
    s_res = sb.search_news(symbols=["NVDA"])
    assert s_res["count"] == 1 and s_res["items"][0]["authority_tier"] == 3
    p_res = sb.get_supply_chain_and_peers(symbol="NVDA")
    assert p_res["count"] == 1


def test_split_adjustment_and_futures_roll_discontinuity_guard(tmp_path: Path) -> None:
    from natlang_neuralese.trading.production_oms import CorporateAction

    t_entry = 1_750_000_000.0
    t_exit = t_entry + 86400.0
    cat = PointInTimeCatalog(tmp_path / "splits_rolls.sqlite")
    # 10-for-1 forward split for NVDA between t_entry and t_exit: $1000 -> $102 (+2% real, -89.8% raw!)
    cat.ingest_corporate_actions(
        [CorporateAction("spl_nvda", "NVDA", t_entry + 3600.0, "split", ratio=10.0)]
    )

    session = {
        "SPY": _bars("SPY", [500.0, 500.1], t0=t_entry, step=86400.0),
        "NVDA": _bars("NVDA", [1000.0, 102.0], t0=t_entry, step=86400.0),
        "NG.C.0": _bars("NG.C.0", [2.50, 4.10], t0=t_entry, step=86400.0),  # +64% futures roll discontinuity
        "BADSPL": _bars("BADSPL", [200.0, 40.0], t0=t_entry, step=86400.0),  # -80% unrecorded split without news
        "LLY": _bars("LLY", [800.0, 840.0], t0=t_entry, step=86400.0),  # clean +5% real move
    }
    trades = scan_best_trades_of_day(
        session_bars=session,
        benchmark_symbol="SPY",
        split="train",
        top_k=5,
        include_pairs=False,
        catalog=cat,
    )
    by_sym = {t.symbol: t for t in trades}
    # NVDA must be adjusted to +2% LONG (NOT -89.8% SHORT!)
    assert "NVDA" in by_sym
    assert by_sym["NVDA"].direction == "buy"
    assert abs(by_sym["NVDA"].gross_return - 0.02) < 1e-4
    # Continuous futures roll discontinuity and unrecorded equity split MUST be skipped
    assert "NG.C.0" not in by_sym
    assert "BADSPL" not in by_sym
    assert "LLY" in by_sym


def test_mixed_frequency_lookback_temporal_cutoff_and_instrument_inference(tmp_path: Path) -> None:
    from datetime import UTC, datetime

    from natlang_neuralese.trading.instruments import AssetClass, infer_instrument_spec
    from natlang_neuralese.trading.opsd_hindsight import (
        _build_pre_entry_bars_by_symbol,
        _group_catalog_bars_by_day,
    )

    # Verify infer_instrument_spec maps continuous futures to FUTURE, ETFs to ETF, equities to EQUITY
    assert infer_instrument_spec("ES.C.0").asset_class == AssetClass.FUTURE
    assert infer_instrument_spec("ES.C.0").multiplier == 50.0
    assert infer_instrument_spec("SPY").asset_class == AssetClass.ETF
    assert infer_instrument_spec("NVDA").asset_class == AssetClass.EQUITY

    cat = PointInTimeCatalog(tmp_path / "mixed_freq.sqlite")
    base_day = datetime(2025, 1, 1, 0, 0, tzinfo=UTC).timestamp()

    # Build 40 calendar days:
    # - ES.C.0 has 20 hourly bars per day (mixed-frequency futures!)
    # - SPY and NVDA have 1 daily close bar per day at 21:00 UTC
    quotes: list[MarketQuote] = []
    for d in range(40):
        day_ts = base_day + d * 86400.0
        for h in range(20):
            es_px = 5000.0 + d * 2.0 + h * 0.1
            quotes.append(MarketQuote("ES.C.0", day_ts + h * 3600.0, es_px, es_px + 1.0, es_px - 1.0, es_px, volume=10_000.0))
        spy_px = 500.0 + d * 0.2
        nvda_px = 100.0 + (7.0 if d >= 25 else 0.0) + (15.0 if d >= 34 else 0.0)
        quotes.append(MarketQuote("SPY", day_ts + 21 * 3600.0, spy_px, spy_px + 0.5, spy_px - 0.5, spy_px, volume=5_000_000.0))
        quotes.append(MarketQuote("NVDA", day_ts + 21 * 3600.0, nvda_px, nvda_px + 0.5, nvda_px - 0.5, nvda_px, volume=8_000_000.0))
    cat.ingest_quotes(quotes)

    # Mixed-frequency lookback check: daily mode MUST return 25 true daily bars spanning 25 distinct dates
    # for BOTH hourly ES.C.0 and daily SPY (not ~2 days of hourly timestamps!)
    t_day28 = base_day + 28 * 86400.0 + 21 * 3600.0
    pre_daily = _build_pre_entry_bars_by_symbol(cat, t_entry=t_day28, intraday_mode=False)
    assert len(pre_daily["ES.C.0"]) == 25
    assert len(pre_daily["SPY"]) == 25
    es_dates = {datetime.fromtimestamp(q.timestamp, tz=UTC).strftime("%Y-%m-%d") for q in pre_daily["ES.C.0"]}
    assert len(es_dates) == 25
    assert (pre_daily["ES.C.0"][-1].timestamp - pre_daily["ES.C.0"][0].timestamp) >= 23.0 * 86400.0

    # Pre-entry catalyst on day 24 (inside train window) AND held-out catalyst on day 33 (AFTER train cutoff)
    train_start = base_day
    train_end = base_day + 30 * 86400.0 - 1.0  # strictly ends before Day 30 (days 30..39 are held-out!)
    cat.ingest_news(
        [
            NewsEvent("sec_train_day24", base_day + 24 * 86400.0 + 18 * 3600.0, "sec_edgar", "8-K Item 2.02: NVDA beats guidance", "Train filing", ("NVDA",), category="filing_8k", importance=0.92, authority_tier=4),
            NewsEvent("sec_heldout_day33", base_day + 33 * 86400.0 + 18 * 3600.0, "sec_edgar", "8-K Item 2.02: NVDA held-out rally", "Held-out filing", ("NVDA",), category="filing_8k", importance=0.95, authority_tier=4),
        ]
    )

    # Verify _group_catalog_bars_by_day respects [start_ts, end_ts] strictly
    windows = _group_catalog_bars_by_day(cat, max_days=30, horizon_days=1, start_ts=train_start, end_ts=train_end)
    assert len(windows) >= 10
    assert all(t_entry >= train_start and t_exit <= train_end for _, t_entry, t_exit, _ in windows)

    # Run full pipeline with strict temporal cutoff and verify zero held-out leakage
    res = run_causal_best_trades_opsd_pipeline(
        cat,
        out_dir=tmp_path / "cutoff_out",
        split="train",
        max_sessions=15,
        horizon_days=1,
        start_ts=train_start,
        end_ts=train_end,
    )
    assert res["ok"] is True
    jolt = json.loads(Path(res["jolt_packet_path"]).read_text(encoding="utf-8"))
    assert len(jolt["episodes"]) >= 1
    for ep in jolt["episodes"]:
        assert float(ep["t_entry"]) >= train_start
        assert float(ep["t_exit"]) <= train_end
        assert "sec_heldout_day33" not in ep["student_view"]["prompt"]
        assert "ES.C.0|" in ep["student_view"]["prompt"]


def test_live_llm_url_normalizer_retry_reasoning_content_json_plan_and_require_live_model(tmp_path: Path) -> None:
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    from natlang_neuralese.trading import PointInTimeResearchSandbox
    from natlang_neuralese.trading.opsd_hindsight import _openai_url, _run_live_llm_reasoning_rollout

    # 1. URL normalization across all OpenAI base_url formats
    assert _openai_url("http://127.0.0.1:8000", "/chat/completions") == "http://127.0.0.1:8000/v1/chat/completions"
    assert _openai_url("http://127.0.0.1:8000/v1", "/chat/completions") == "http://127.0.0.1:8000/v1/chat/completions"
    assert _openai_url("http://127.0.0.1:8000/v1/chat/completions", "/completions") == "http://127.0.0.1:8000/v1/completions"
    assert _openai_url("http://127.0.0.1:8000", "completions") == "http://127.0.0.1:8000/v1/completions"

    # 2. require_live_model=True refuses missing model_url
    cat = PointInTimeCatalog(tmp_path / "req_live.sqlite")
    with pytest.raises(RuntimeError, match="require_live_model=True"):
        run_causal_best_trades_opsd_pipeline(cat, out_dir=tmp_path / "out", split="train", require_live_model=True)

    # 3. Live rollout retries cleanly without logprobs on HTTP 400, handles reasoning_content, and parses JSON plan directly
    seen_reqs: list[dict] = []

    class _MockRetryServer(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: object) -> None:
            return

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            seen_reqs.append(body)
            if body.get("logprobs"):
                err = json.dumps({"error": "logprobs unsupported"}).encode("utf-8")
                self.send_response(400)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(err)))
                self.end_headers()
                self.wfile.write(err)
                return
            resp = {
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "reasoning_content": "Inspecting [sec_nvda_pre] indicates strong datacenter demand.",
                            "content": json.dumps(
                                {
                                    "reasoning": "Pre-entry filing [sec_nvda_pre] supports buying NVDA.",
                                    "cited_source_ids": ["sec_nvda_pre"],
                                    "actions": [{"symbol": "NVDA", "side": "buy", "notional_pct": 0.05}],
                                }
                            ),
                        }
                    }
                ]
            }
            payload = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    srv = HTTPServer(("127.0.0.1", 0), _MockRetryServer)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        sb = PointInTimeResearchSandbox(catalog=cat, t_entry=1_750_000_000.0)
        msgs, reasoning, actions, cited, lps = _run_live_llm_reasoning_rollout(
            sandbox=sb,
            model_url=f"http://127.0.0.1:{port}",  # no /v1 suffix — exercises _openai_url!
            model_name="nemotron-550b",
            api_key="",
            temperature=0.2,
            system_prompt="sys",
            user_prompt="user",
            max_turns=3,
        )
    finally:
        srv.shutdown()
        srv.server_close()

    assert len(seen_reqs) == 2
    assert seen_reqs[0].get("logprobs") is True
    assert "logprobs" not in seen_reqs[1]
    assert msgs[-1].get("reasoning_content") == "Inspecting [sec_nvda_pre] indicates strong datacenter demand."
    assert "sec_nvda_pre" in reasoning
    assert cited == ["sec_nvda_pre"]
    assert actions == [{"symbol": "NVDA", "side": "buy", "notional_pct": 0.05}]
    assert lps == []


def test_lattice_kb_pit_multiday_recall_and_zero_future_leakage() -> None:
    import threading
    from datetime import UTC, datetime
    from http.server import BaseHTTPRequestHandler, HTTPServer

    from natlang_neuralese.trading.compression import MULTI_SCALE_LATTICE_DECAYS, MarketFirehoseCompressor
    from natlang_neuralese.trading.execution import PaperExecutionEngine
    from natlang_neuralese.trading.feeds import ReplayFrame
    from natlang_neuralese.trading.instruments import infer_instrument_spec

    written_entries: list[dict] = []
    query_payloads: list[dict] = []

    class _MockLattice(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: object) -> None:
            return

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if self.path == "/v1/kb/write":
                written_entries.extend(body.get("entries") or [])
                resp = {"ok": True, "written": len(body.get("entries") or []), "removed": 0}
            else:
                query_payloads.append(body)
                allowed = set(body.get("scopes") or [])
                hits = [
                    {"recordId": e["recordId"], "scope": e["scope"], "text": e["text"]}
                    for e in written_entries
                    if e["scope"] in allowed
                ]
                resp = {"ok": True, "hits": hits}
            payload = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    srv = HTTPServer(("127.0.0.1", 0), _MockLattice)
    port = srv.server_address[1]
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        comp = MarketFirehoseCompressor(lattice_sidecar_url=f"http://127.0.0.1:{port}")
        eng = PaperExecutionEngine(initial_cash=100_000.0)
        instruments = {"NVDA": infer_instrument_spec("NVDA"), "SPY": infer_instrument_spec("SPY")}
        for spec in instruments.values():
            eng.register_instrument(spec)

        t_d1 = datetime(2025, 6, 10, 21, 0, tzinfo=UTC).timestamp()
        t_d2 = datetime(2025, 6, 11, 21, 0, tzinfo=UTC).timestamp()
        t_d3 = datetime(2025, 6, 12, 21, 0, tzinfo=UTC).timestamp()

        # Day 1: write NVDA catalyst
        q1 = {"NVDA": MarketQuote("NVDA", t_d1, 100, 102, 99, 101, 1e6), "SPY": MarketQuote("SPY", t_d1, 500, 501, 499, 500, 5e6)}
        eng.on_market_update(q1)
        f1 = ReplayFrame(0, t_d1, q1, (NewsEvent("ev_d1", t_d1 - 600, "sec_edgar", "NVDA beats guidance", "Details", ("NVDA",), category="filing_8k", authority_tier=4),), benchmark_symbol="SPY")
        s1 = comp.compress_decision_state(frame=f1, engine=eng, instruments=instruments)
        assert s1.lattice_scope == "pit_day:2025-06-10"
        assert len(s1.lattice_hits) == 1

        # Day 2: NO new events — MUST still recall Day 1 event via past PIT scopes!
        q2 = {"NVDA": MarketQuote("NVDA", t_d2, 101, 104, 100, 103, 1e6), "SPY": MarketQuote("SPY", t_d2, 500, 502, 499, 501, 5e6)}
        eng.on_market_update(q2)
        f2 = ReplayFrame(1, t_d2, q2, (), benchmark_symbol="SPY")
        s2 = comp.compress_decision_state(frame=f2, engine=eng, instruments=instruments)
        assert s2.lattice_scope == "pit_day:2025-06-11"
        assert any(h["recordId"] == "ev_d1" for h in s2.lattice_hits)
        assert query_payloads[-1]["scopes"] == ["pit_day:2025-06-10", "pit_day:2025-06-11"]
        assert query_payloads[-1]["as_of_ts"] == t_d2
        assert query_payloads[-1]["multi_scale_decays"] == list(MULTI_SCALE_LATTICE_DECAYS)

        # Day 3: write future event, then verify recall at as_of_ts=t_d2 NEVER leaks Day 3!
        q3 = {"NVDA": MarketQuote("NVDA", t_d3, 103, 106, 102, 105, 1e6), "SPY": MarketQuote("SPY", t_d3, 501, 503, 500, 502, 5e6)}
        eng.on_market_update(q3)
        f3 = ReplayFrame(2, t_d3, q3, (NewsEvent("ev_d3_future", t_d3 - 300, "sec_edgar", "Day 3 future event", "", ("NVDA",), category="filing_8k", authority_tier=4),), benchmark_symbol="SPY")
        comp.compress_decision_state(frame=f3, engine=eng, instruments=instruments)
        past_at_d2 = comp.pit_recall_scopes(as_of_ts=t_d2)
        assert "pit_day:2025-06-10" in past_at_d2
        assert "pit_day:2025-06-11" in past_at_d2
        assert "pit_day:2025-06-12" not in past_at_d2
    finally:
        srv.shutdown()
        srv.server_close()


def test_tinker_segmented_distill_trading_schemas_and_custody_split_guard() -> None:
    scripts_dir = str(ROOT / "scripts" / "neuralese_data")
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    import tinker_segmented_distill as tsd

    # 1. natlang.trading.opsd-verified-sft/1
    opsd_train = {
        "schema": "natlang.trading.opsd-verified-sft/1",
        "episode_id": "opsd_2025-06-15_abc",
        "custody_split": "train",
        "opsd_mode": "positive_best_trades",
        "verification_reward": 0.94,
        "messages": [
            {"role": "system", "content": "PM"},
            {"role": "user", "content": "State snapshot"},
            {"role": "assistant", "content": '{"actions": [{"symbol": "NVDA", "side": "buy"}]}'},
        ],
    }
    segs_opsd = tsd.extract_segments_from_trajectory(opsd_train, min_val_score=0.5)
    assert len(segs_opsd) == 1
    assert segs_opsd[0].episode_id == "opsd_2025-06-15_abc"
    assert abs(segs_opsd[0].episode_val_score - 0.94) < 1e-6
    # Default verification_reward=1.0 when omitted
    opsd_default = {k: v for k, v in opsd_train.items() if k != "verification_reward"}
    assert tsd.extract_segments_from_trajectory(opsd_default)[0].episode_val_score == 1.0
    # Fail-closed custody_split guard
    assert tsd.extract_segments_from_trajectory({**opsd_train, "custody_split": "held"}) == []

    # 2. natlang.trading.reasoning-rl-tool-sft/1 (multi-turn tool trace + privileged hindsight strip + "rejected" headline safe)
    rrl_train = {
        "schema": "natlang.trading.reasoning-rl-tool-sft/1",
        "rollout_id": "rrl_2025-06-15_0_catalyst",
        "custody_split": "train",
        "strategy_name": "catalyst_sec_hunter",
        "total_reward": 0.88,
        "messages": [
            {"role": "system", "content": "Analyst"},
            {"role": "user", "content": "<|natlang_privileged_hindsight|>SECRET ORACLE</|natlang_privileged_hindsight|>\nMarket state"},
            {
                "role": "assistant",
                "content": "",
                "reasoning_content": "Checking news first.",
                "tool_calls": [{"id": "c1", "type": "function", "function": {"name": "search_news", "arguments": '{"symbols":["LLY"]}'}}],
            },
            {"role": "tool", "tool_call_id": "c1", "name": "search_news", "content": '{"count": 1, "items": [{"headline": "Board rejected buyout offer"}]}'},
            {
                "role": "assistant",
                "content": "",
                "tool_calls": [{"id": "c2", "type": "function", "function": {"name": "submit_causal_plan", "arguments": '{"reasoning":"Hold","cited_source_ids":[],"actions":[]}'}}],
            },
            {"role": "tool", "tool_call_id": "c2", "name": "submit_causal_plan", "content": '{"ok": true, "submitted": true}'},
        ],
    }
    segs_rrl = tsd.extract_segments_from_trajectory(rrl_train, min_val_score=0.5)
    assert len(segs_rrl) == 2
    assert all(s.episode_id == "rrl_2025-06-15_0_catalyst" for s in segs_rrl)
    assert all(abs(s.episode_val_score - 0.88) < 1e-6 for s in segs_rrl)
    assert all(s.include_action_nll is True for s in segs_rrl)
    # Privileged hindsight block MUST be stripped from student history
    assert "SECRET ORACLE" not in json.dumps([dict(m) for m in segs_rrl[0].history_messages])
    assert tsd.extract_segments_from_trajectory({**rrl_train, "custody_split": "val"}) == []

    # 3. natlang.trading.readout-sft/1 and /2
    for ver in ("1", "2"):
        ro = {
            "schema": f"natlang.trading.readout-sft/{ver}",
            "row_id": f"readout_row_{ver}",
            "custody_split": "train",
            "task_kind": "top_movers",
            "messages": [
                {"role": "system", "content": "Readout"},
                {"role": "user", "content": "Top mover?"},
                {"role": "assistant", "content": '{"top_symbol": "NVDA"}'},
            ],
        }
        segs_ro = tsd.extract_segments_from_trajectory(ro)
        assert len(segs_ro) == 1
        assert segs_ro[0].episode_id == f"readout_row_{ver}"
        assert segs_ro[0].episode_val_score == 1.0
        assert tsd.extract_segments_from_trajectory({**ro, "custody_split": "confirmation"}) == []

