"""Live Model-Backed Trading Policy Driver, Trainer Exporters (Seesaw Lattice + Disaggregated RL), and Persistent Daemon.

Closes the gap between simulation scaffolding and a live end-to-end production trading RL system:
  1. **ModelTradingPolicyDriver**: Calls any OpenAI-compatible / NatLang native / SGLang / Tinker
     inference endpoint with the compressed market + news state (native state blocks when served,
     or compact text views) plus live Lattice KB recall hits, parses typed multi-horizon trade
     plans, captures exact ``prompt_ids``, ``completion_ids``, and ``sampling_logprobs``, and
     samples ``G`` diverse candidates for counterfactual shadow-portfolio GRPO.
  2. **Delayed KB Outcome Reporter**: Posts settled horizon outcomes directly to NatLang's
     ``POST /v1/natlang/compile-site/outcome`` endpoint so Lattice/KB weights learn from P&L.
  3. **Direct Trainer Artifact Exporters**:
     - ``export_seesaw_lattice_dataset()``: writes source-group-disjoint ``sources.jsonl``,
       ``consumers.jsonl``, and ``held.jsonl`` directly consumable by ``train_lattice_position_memory.py``.
     - ``export_disaggregated_rl_packet()``: writes ``natlang.disaggregated-rl-batch/1`` JSON
       carrying real sampled token streams, actor logprobs, lag-aware advantages, and JOLT+
       privileged hindsight blocks.
  4. **TradingLiveDaemon**: Persistent crash-safe live paper-trading & settlement supervisor with
     SQLite WAL checkpointing, broker reconciliation, corporate-action & expiry settlement,
     and an optional local ``/health`` + ``/metrics`` HTTP monitoring endpoint.
"""
from __future__ import annotations

import hashlib
import inspect
import json
import math
import os
import re
import signal
import subprocess
import threading
import time
import urllib.error
import urllib.request
import uuid
from collections import defaultdict
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import numpy as np

from .catalog import PointInTimeCatalog
from .compression import (
    CompressedMarketState,
    MarketFirehoseCompressor,
    ReadoutSFTDatasetBuilder,
    ReadoutSFTRow,
)
from .execution import (
    ContingencyType,
    MarketQuote,
    Order,
    OrderSide,
    OrderStatus,
    OrderType,
    PaperExecutionEngine,
)
from .feeds import AlpacaPaperClient, ReplayFrame
from .horizon_ledger import (
    BracketOrderSpec,
    CandidateTradePlan,
    PendingHorizonDecision,
    PendingHorizonLedger,
    ShadowPortfolioGroupManager,
    build_lag_aware_grpo_batch,
    detect_failure_clusters,
    export_settled_to_four_channel,
)
from .instruments import (
    AssetClass,
    InstrumentSpec,
    MultiLegStrategy,
    OptionRight,
    build_iron_condor,
    build_pairs_spread,
    build_vertical_spread,
    infer_instrument_spec,
)
from .live_feeds import LiveFeedOrchestrator
from .production_oms import (
    BrokerSlippageAuditor,
    CorporateAction,
    DurableTradingStateStore,
    ProductionOrderGuard,
    apply_corporate_action,
    settle_expired_derivatives,
)

_JSON_FENCE_RE = re.compile(r"```(?:json)?\s*(\{.*?\})\s*```", re.DOTALL)
_FRONTMATTER_RE = re.compile(r"^---\s*\n.*?\n---\s*\n?", re.DOTALL)
_AUTHORITATIVE_CLAIM_HEADER = "## AUTHORITATIVE_CLAIM_STATE"


def _chat_completions_url(base_url: str) -> str:
    """Normalize an OpenAI-compatible base URL into a canonical ``.../chat/completions`` URL."""
    u = str(base_url or "").strip().rstrip("/")
    if not u:
        return "/v1/chat/completions"
    if u.endswith("/chat/completions"):
        return u
    if u.endswith("/v1"):
        return f"{u}/chat/completions"
    return f"{u}/v1/chat/completions"


def _default_trading_domain_root() -> Path:
    return Path(__file__).resolve().parents[4] / "domains" / "trading"


def load_trading_domain_playbook(
    domain_root: str | Path | None = None,
    *,
    max_chars: int = 8000,
    selected_packages: Sequence[str] | None = None,
) -> str:
    """Load the living natural-language SKILL.md playbooks from ``domains/trading/``.

    When ``selected_packages`` is provided, mounts only the root playbook plus those specialist
    packages to keep prompt tokens tight and focused. Executable ``.nl`` functions are invoked
    directly via :class:`NatLangFunctionRuntime` rather than pasted as raw text.
    """
    root = Path(domain_root) if domain_root is not None else _default_trading_domain_root()
    if not root.is_dir():
        return ""
    sections: list[str] = []

    root_skill = root / "SKILL.md"
    if root_skill.is_file():
        sections.append(root_skill.read_text(encoding="utf-8", errors="ignore").strip())

    allowed = {str(p).strip() for p in selected_packages if str(p).strip()} if selected_packages is not None else None
    pkgs_dir = root / "packages"
    if pkgs_dir.is_dir():
        for pkg_skill in sorted(pkgs_dir.glob("*/SKILL.md")):
            pkg_name = pkg_skill.parent.name
            if allowed is not None and pkg_name not in allowed:
                continue
            txt = pkg_skill.read_text(encoding="utf-8", errors="ignore").strip()
            if txt:
                sections.append(f"## Package Playbook ({pkg_name})\n{txt}")

    combined = "\n\n".join(s for s in sections if s)
    if len(combined) > max_chars:
        return combined[:max_chars]
    return combined


@dataclass(frozen=True)
class ParsedNatLangFunction:
    """Parsed specification of an executable ``.nl`` natural-language function."""

    rel_name: str
    path: Path
    description: str
    returns_spec: str
    readout: str
    arg_names: tuple[str, ...]
    body: str


def parse_nl_function(nl_path: Path, *, domain_root: Path | None = None) -> ParsedNatLangFunction:
    """Parse a NatLang ``.nl`` file's frontmatter contract and instruction body."""
    raw = nl_path.read_text(encoding="utf-8", errors="ignore").strip()
    fm_match = _FRONTMATTER_RE.match(raw)
    fm_text = fm_match.group(0) if fm_match else ""
    body = _FRONTMATTER_RE.sub("", raw, count=1).strip()

    description = ""
    returns_spec = ""
    readout = "json"
    arg_names: list[str] = []
    in_args = False
    for line in fm_text.splitlines():
        s = line.strip()
        if s == "---" or not s:
            continue
        if line.startswith("  ") and in_args and ":" in s:
            arg_names.append(s.split(":", 1)[0].strip())
            continue
        in_args = False
        if s.startswith("description:"):
            description = s.split(":", 1)[1].strip().strip('"').strip("'")
        elif s.startswith("returns:"):
            returns_spec = s.split(":", 1)[1].strip().strip('"').strip("'")
        elif s.startswith("readout:"):
            readout = s.split(":", 1)[1].strip().strip('"').strip("'")
        elif s == "args:":
            in_args = True

    rel_name = str(nl_path.relative_to(domain_root)) if domain_root and nl_path.is_relative_to(domain_root) else nl_path.name
    return ParsedNatLangFunction(
        rel_name=rel_name.replace("\\", "/"),
        path=nl_path,
        description=description,
        returns_spec=returns_spec,
        readout=readout,
        arg_names=tuple(arg_names),
        body=body,
    )


class NatLangFunctionRuntime:
    """Executes real NatLang ``.nl`` functions from ``domains/trading/``.

    Supports two execution backends:
      1. ``use_cli=True``: invokes the real TypeScript NatLang CLI (``node ts-host/bin/natlang.mjs call <file.nl> --json``)
         pointed at the configured OpenAI-compatible server via ``NATLANG_SERVER`` / ``NATLANG_MODEL``.
      2. ``use_cli=False`` (default for exact ``x_natlang_rl_capture`` token/logprob capture): compiles the ``.nl``
         frontmatter contract + body into a typed JSON function call against the live endpoint while preserving
         full ``prompt_ids``, ``completion_ids``, and ``sampling_logprobs``.
    """

    def __init__(
        self,
        *,
        domain_root: Path,
        base_url: str,
        model: str,
        api_key: str = "",
        timeout_s: float = 120.0,
        use_cli: bool = False,
    ) -> None:
        self.domain_root = domain_root
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.api_key = api_key
        self.timeout_s = float(timeout_s)
        self.use_cli = bool(use_cli)
        self._repo_root = Path(__file__).resolve().parents[4]
        self._natlang_bin = self._repo_root / "ts-host" / "bin" / "natlang.mjs"
        self._cache: dict[str, ParsedNatLangFunction] = {}

    def resolve_fn(self, rel_path: str) -> ParsedNatLangFunction | None:
        if rel_path in self._cache:
            return self._cache[rel_path]
        full = self.domain_root / rel_path
        if not full.is_file():
            return None
        parsed = parse_nl_function(full, domain_root=self.domain_root)
        self._cache[rel_path] = parsed
        return parsed

    def invoke_via_cli(
        self,
        fn: ParsedNatLangFunction,
        inputs: Mapping[str, Any],
    ) -> dict[str, Any] | None:
        """Invoke a ``.nl`` file through ``node ts-host/bin/natlang.mjs call <file.nl> --json``."""
        if not self._natlang_bin.is_file():
            return None
        env = dict(os.environ)
        env["NATLANG_SERVER"] = self.base_url
        env["NATLANG_MODEL"] = self.model
        if self.api_key:
            env["OPENAI_API_KEY"] = self.api_key
        try:
            proc = subprocess.run(
                ["node", str(self._natlang_bin), "call", str(fn.path), "--json"],
                input=json.dumps(dict(inputs), ensure_ascii=False),
                capture_output=True,
                text=True,
                timeout=max(10.0, self.timeout_s),
                cwd=str(self.domain_root),
                env=env,
            )
            if proc.returncode != 0:
                return None
            return _extract_json_object(proc.stdout)
        except (OSError, subprocess.SubprocessError):
            return None

    def build_nl_messages(
        self,
        fn: ParsedNatLangFunction,
        inputs: Mapping[str, Any],
        *,
        extra_system_note: str = "",
    ) -> list[dict[str, Any]]:
        """Compile a parsed ``.nl`` function and typed input bindings into exact NatLang JSON messages."""
        sys_parts = [
            f"Execute NatLang function `{fn.rel_name}`.",
            f"Description: {fn.description}" if fn.description else "",
            f"Required JSON return type: {fn.returns_spec}" if fn.returns_spec else "",
            "Instructions:",
            fn.body,
            extra_system_note,
            "Return STRICT JSON ONLY matching the declared return type.",
        ]
        sys_text = "\n".join(p for p in sys_parts if p).strip()
        user_payload = json.dumps(dict(inputs), ensure_ascii=False)
        return [
            {"role": "system", "content": sys_text},
            {"role": "user", "content": user_payload},
        ]


def _slice_preserving_authoritative_claims(text: str, max_chars: int = 16000) -> str:
    """Slice long firehose text without ever truncating ``## AUTHORITATIVE_CLAIM_STATE``."""
    if len(text) <= max_chars:
        return text
    idx = text.find(_AUTHORITATIVE_CLAIM_HEADER)
    if idx < 0:
        return text[:max_chars]
    tail = text[idx:]
    if len(tail) >= max_chars:
        return tail
    head_budget = max(0, max_chars - len(tail) - 24)
    return f"{text[:head_budget].rstrip()}\n...[truncated]...\n{tail}"

TRADING_SYSTEM_PROMPT = (
    "You are an institutional multi-asset trading agent running inside NatLang Evolve. "
    "Read the exact crisp portfolio anchor, the compressed full-market ticker, the bi-temporal "
    "news firehose, and Lattice KB recall hits. Respect authority-aware supersession (never let "
    "unconfirmed rumors override official filings; ignore SUPERSEDED/EXPIRED claims) and check "
    "whether price moved before the news. Emit STRICT JSON ONLY:\n"
    '{"action":"trade"|"hold","strategyTag":"...","horizonSeconds":14400,'
    '"orders":[{"symbol":"...","side":"buy"|"sell","targetWeightDelta":0.08,"orderType":"market"|"limit"|"twap"|"vwap"|"bracket","stopLossPct":0.03,"takeProfitPct":0.06}],'
    '"multiLegStrategies":[{"strategyType":"pairs_spread"|"vertical_spread"|"iron_condor","symbols":["..."],"ratios":[1,-1],"strikes":[],"daysToExpiry":30,"right":"call"}],'
    '"thesis":"...","invalidationCondition":"..."}'
)


def _extract_json_object(text: str) -> dict[str, Any] | None:
    s = (text or "").strip()
    if not s:
        return None
    m = _JSON_FENCE_RE.search(s)
    if m:
        s = m.group(1).strip()
    start = s.find("{")
    end = s.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        parsed = json.loads(s[start : end + 1])
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


@dataclass
class ModelEndpointConfig:
    """Configuration for a real OpenAI-compatible / NatLang native / SGLang / Tinker model endpoint."""

    base_url: str
    model: str = "lfm3-trading"
    api_key: str = ""
    temperature: float = 0.7
    top_p: float = 0.95
    max_tokens: int = 768
    timeout_s: float = 120.0
    request_logprobs: bool = True
    request_rl_capture: bool = True
    use_native_state_blocks: bool = True
    use_natlang_pipeline: bool = True
    use_natlang_cli: bool = False


class ModelTradingPolicyDriver:
    """Live model-backed trading policy executing the NatLang ``.nl`` trading kernel and sampling ``G`` candidate plans."""

    def __init__(
        self,
        config: ModelEndpointConfig,
        *,
        domain_root: str | Path | None = None,
    ) -> None:
        self.config = config
        self.base_url = config.base_url.rstrip("/")
        self.domain_root = Path(domain_root) if domain_root is not None else _default_trading_domain_root()
        self.default_playbook = load_trading_domain_playbook(domain_root=self.domain_root)
        self.nl_runtime = NatLangFunctionRuntime(
            domain_root=self.domain_root,
            base_url=self.base_url,
            model=config.model,
            api_key=config.api_key,
            timeout_s=config.timeout_s,
            use_cli=config.use_natlang_cli,
        )
        self.nl_function_calls: dict[str, int] = {}
        self.total_calls = 0
        self.parse_failures = 0
        self.transport_failures = 0

    def _invoke_nl_stage(
        self,
        rel_path: str,
        inputs: Mapping[str, Any],
        *,
        temperature: float = 0.1,
        seed: int | None = None,
    ) -> tuple[dict[str, Any] | None, list[dict[str, Any]], str, list[float], dict[str, Any]]:
        """Execute a single ``.nl`` function and return ``(parsed_json, messages, raw_text, logprobs, rl_capture)``."""
        fn = self.nl_runtime.resolve_fn(rel_path)
        if fn is None:
            return None, [], "", [], {}
        self.nl_function_calls[fn.rel_name] = self.nl_function_calls.get(fn.rel_name, 0) + 1
        messages = self.nl_runtime.build_nl_messages(fn, inputs)
        if self.config.use_natlang_cli:
            cli_out = self.nl_runtime.invoke_via_cli(fn, inputs)
            if cli_out is not None:
                return cli_out, messages, json.dumps(cli_out, ensure_ascii=False), [], {}
        self.total_calls += 1
        resp = self._call_chat_completion(messages, temperature=temperature, seed=seed)
        choice = (resp.get("choices") or [{}])[0]
        msg = choice.get("message") or {}
        content = str(msg.get("content") or msg.get("reasoning_content") or "").strip()
        logprobs, capture = self._extract_rl_capture(resp, choice)
        parsed = _extract_json_object(content)
        return parsed, messages, content, logprobs, capture

    def build_messages(
        self,
        *,
        compressed_state: CompressedMarketState,
        risk_limits_summary: str,
        extra_playbook: str = "",
        default_horizon_seconds: float | None = None,
    ) -> list[dict[str, Any]]:
        """Assemble chat messages using native_state parts when available, else compact text views."""
        kb_lines = [
            f"- [{h.get('recordId', 'kb')}] {str(h.get('text', ''))[:240]}"
            for h in compressed_state.lattice_hits[:6]
        ]
        kb_block = "LATTICE_KB_RECALL:\n" + ("\n".join(kb_lines) if kb_lines else "(none)")
        horizon_val = round(default_horizon_seconds) if default_horizon_seconds is not None and default_horizon_seconds > 0 else 14400
        horizon_line = f"TARGET_HORIZON_SECONDS: {horizon_val}\n" if default_horizon_seconds is not None else ""

        if self.config.use_native_state_blocks and compressed_state.market_state_block_id and compressed_state.news_state_block_id:
            user_content: Any = [
                {"type": "text", "text": f"{compressed_state.crisp_portfolio_anchor}\n{horizon_line}RISK_LIMITS: {risk_limits_summary}\n{kb_block}\nMarket State: "},
                {"type": "native_state", "id": compressed_state.market_state_block_id},
                {"type": "text", "text": "\nNews Firehose State: "},
                {"type": "native_state", "id": compressed_state.news_state_block_id},
                {"type": "text", "text": "\nEmit your typed multi-horizon JSON trade plan now."},
            ]
        else:
            mkt_text = compressed_state.raw_market_ticker_text[:16000]
            news_text = _slice_preserving_authoritative_claims(
                compressed_state.raw_news_firehose_text,
                max_chars=16000,
            )
            user_content = (
                f"{compressed_state.crisp_portfolio_anchor}\n"
                f"{horizon_line}"
                f"RISK_LIMITS: {risk_limits_summary}\n"
                f"{kb_block}\n\n"
                f"{mkt_text}\n\n"
                f"{news_text}\n\n"
                "Emit your typed multi-horizon JSON trade plan now."
            )

        playbook = extra_playbook if extra_playbook else self.default_playbook
        base_sys = TRADING_SYSTEM_PROMPT.replace('"horizonSeconds":14400', f'"horizonSeconds":{horizon_val}')
        sys_text = base_sys + (f"\n\nDOMAIN_PLAYBOOK:\n{playbook[:8000]}" if playbook else "")
        return [
            {"role": "system", "content": sys_text},
            {"role": "user", "content": user_content},
        ]

    def _call_chat_completion(
        self,
        messages: list[dict[str, Any]],
        *,
        temperature: float,
        seed: int | None = None,
    ) -> dict[str, Any]:
        url = _chat_completions_url(self.base_url)
        payload: dict[str, Any] = {
            "model": self.config.model,
            "messages": messages,
            "temperature": float(temperature),
            "top_p": float(self.config.top_p),
            "max_tokens": int(self.config.max_tokens),
        }
        if seed is not None:
            payload["seed"] = int(seed)
        if self.config.request_logprobs:
            payload["logprobs"] = True
            payload["top_logprobs"] = 4
        if self.config.request_rl_capture:
            payload["x_natlang_rl_capture"] = True
        headers = {"Content-Type": "application/json"}
        if self.config.api_key:
            headers["Authorization"] = f"Bearer {self.config.api_key}"

        def _post(body: dict[str, Any]) -> dict[str, Any]:
            req = urllib.request.Request(
                url,
                data=json.dumps(body).encode("utf-8"),
                method="POST",
                headers=headers,
            )
            with urllib.request.urlopen(req, timeout=self.config.timeout_s) as resp:
                return dict(json.loads(resp.read().decode("utf-8")))

        try:
            return _post(payload)
        except urllib.error.HTTPError as exc:
            if exc.code in (400, 422) and any(k in payload for k in ("logprobs", "top_logprobs", "x_natlang_rl_capture")):
                retry_payload = {
                    k: v
                    for k, v in payload.items()
                    if k not in ("logprobs", "top_logprobs", "x_natlang_rl_capture")
                }
                return _post(retry_payload)
            raise

    def _extract_rl_capture(self, resp: Mapping[str, Any], choice: Mapping[str, Any]) -> tuple[list[float], dict[str, Any]]:
        """Extract exact sampling logprobs & token IDs from native/SGLang/Tinker/OpenAI responses."""
        logprobs: list[float] = []
        capture: dict[str, Any] = {}
        # Native / Tinker exact RL capture fields if returned by server
        rl_cap = (
            resp.get("x_natlang_rl_capture")
            or choice.get("x_natlang_rl_capture")
            or choice.get("rl_capture")
            or resp.get("rl_capture")
            or choice.get("native_capture")
        )
        if isinstance(rl_cap, Mapping):
            capture.update(rl_cap)
            raw_lps = rl_cap.get("sampling_logprobs") or rl_cap.get("logprobs")
            if isinstance(raw_lps, list):
                logprobs = [float(x) for x in raw_lps if isinstance(x, (int, float))]
        if not logprobs:
            lp_obj = choice.get("logprobs")
            if isinstance(lp_obj, Mapping):
                content = lp_obj.get("content")
                if isinstance(content, list):
                    for tok_entry in content:
                        if isinstance(tok_entry, Mapping) and isinstance(tok_entry.get("logprob"), (int, float)):
                            logprobs.append(float(tok_entry["logprob"]))
                elif isinstance(lp_obj.get("token_logprobs"), list):
                    logprobs = [float(x) for x in lp_obj["token_logprobs"] if isinstance(x, (int, float))]
        if "prompt_ids" not in capture and isinstance(resp.get("prompt_token_ids"), list):
            capture["prompt_ids"] = [int(x) for x in resp["prompt_token_ids"]]
        if "completion_ids" not in capture and isinstance(choice.get("token_ids"), list):
            capture["completion_ids"] = [int(x) for x in choice["token_ids"]]
        return logprobs, capture

    def _parse_plan_json(
        self,
        *,
        parsed: Mapping[str, Any],
        engine: PaperExecutionEngine,
        quotes: Mapping[str, MarketQuote],
        instruments: Mapping[str, InstrumentSpec],
        default_horizon_seconds: float,
        strict_horizon: bool = False,
        reject_stale_quotes: bool = False,
        risk_scale: float = 1.0,
        pair_correlations: Mapping[tuple[str, str], float] | None = None,
        auto_vol_brackets: bool = False,
    ) -> CandidateTradePlan:
        action = str(parsed.get("action") or "hold").strip().lower()
        def_h = max(300.0, float(default_horizon_seconds))
        if strict_horizon:
            horizon_s = def_h
        else:
            raw_h = parsed.get("horizonSeconds")
            try:
                parsed_h = float(raw_h) if raw_h is not None else def_h
            except (TypeError, ValueError):
                parsed_h = def_h
            # Clamp horizon around the configured target window so a hardcoded prompt example
            # (e.g. 14400) never collapses a 5-day swing or explodes a 1-hour live loop.
            lo_h = max(300.0, def_h * 0.25)
            hi_h = max(lo_h, def_h * 4.0)
            horizon_s = max(lo_h, min(hi_h, parsed_h))
        strat_tag = str(parsed.get("strategyTag") or ("hold" if action == "hold" else "model_policy"))
        thesis = str(parsed.get("thesis") or "")

        if action != "trade":
            return CandidateTradePlan(
                horizon_seconds=horizon_s,
                strategy_tag=strat_tag,
                is_hold=True,
                thesis=thesis,
            )

        eq = max(1.0, engine.equity())
        max_single_w = float(engine.rms.limits.max_single_position_weight)
        eff_risk_scale = max(0.35, min(1.0, float(risk_scale)))
        corr_map = pair_correlations or {}
        max_quote_ts = max((float(q.timestamp) for q in quotes.values()), default=0.0)

        def _is_quote_stale(q: MarketQuote) -> bool:
            return bool(reject_stale_quotes and max_quote_ts > 0.0 and (max_quote_ts - float(q.timestamp)) > 7200.0)

        def _vol_calibrated_stops(q: MarketQuote) -> tuple[float, float]:
            # Scale default bracket stop/target to instrument's realized horizon volatility
            daily_v = max(0.006, min(0.12, float(q.daily_vol or 0.02)))
            hor_days = max(0.15, horizon_s / 86400.0)
            hor_v = daily_v * math.sqrt(hor_days)
            sl = max(0.012, min(0.08, 1.5 * hor_v))
            tp = max(0.025, min(0.16, 2.5 * hor_v))
            return sl, tp

        orders: list[Order] = []
        bracket_specs: list[BracketOrderSpec] = []
        for raw_o in (parsed.get("orders") or []):
            if not isinstance(raw_o, Mapping):
                continue
            sym = str(raw_o.get("symbol") or "").strip().upper()
            q = quotes.get(sym)
            if not sym or q is None or q.mid <= 0.0 or _is_quote_stale(q):
                continue
            raw_w = raw_o.get("targetWeightDelta")
            if raw_w is None:
                raw_w = raw_o.get("target_weight", raw_o.get("weightDelta", raw_o.get("weight", 0.0)))
            try:
                signed_w = float(raw_w or 0.0)
            except (TypeError, ValueError):
                continue
            raw_side = str(raw_o.get("side") or "").strip().lower()
            if raw_side in ("buy", "long"):
                side = OrderSide.BUY
            elif raw_side in ("sell", "short"):
                side = OrderSide.SELL
            else:
                side = OrderSide.SELL if signed_w < 0.0 else OrderSide.BUY
            w_delta = abs(signed_w)
            if w_delta <= 1e-5:
                continue
            spec = instruments.get(sym) or infer_instrument_spec(sym)
            cur_pos = engine.positions.get(sym)
            cur_qty = cur_pos.qty if cur_pos else 0.0
            is_reducing = (cur_qty > 0.0 and side == OrderSide.SELL) or (cur_qty < 0.0 and side == OrderSide.BUY)
            if not is_reducing:
                # Apply smooth drawdown/vol throttle and anti-pile-up correlation dampening
                corr_damp = 1.0
                for held_sym, held_pos in engine.positions.items():
                    if held_sym == sym or abs(held_pos.qty) <= 1e-12:
                        continue
                    same_dir = (held_pos.qty > 0.0 and side == OrderSide.BUY) or (held_pos.qty < 0.0 and side == OrderSide.SELL)
                    if same_dir and corr_map.get((sym, held_sym), 0.0) >= 0.72:
                        corr_damp = min(corr_damp, 0.60)
                w_delta = w_delta * eff_risk_scale * corr_damp
                # Clamp requested weight inside RMS single-name headroom to avoid accidental RMS rejection
                cur_w = abs(cur_qty) * q.mid * spec.multiplier / eq
                headroom_w = max(0.0, max_single_w * 0.96 - cur_w)
                if headroom_w <= 1e-4:
                    continue
                w_delta = min(w_delta, headroom_w)
            unit_notional = max(1e-6, q.mid * spec.multiplier)
            raw_qty = (eq * w_delta) / unit_notional
            qty = spec.round_qty(raw_qty)
            if qty <= 0.0:
                # Handle high-multiplier futures cleanly: allow 1 lot only if it fits within single-name cap & >=50% of target
                if raw_qty >= 0.5 and (spec.lot_size * unit_notional) <= (eq * max_single_w * 0.96):
                    qty = spec.lot_size
                else:
                    continue
            # Liquidity-aware volume cap: prevent massive partial-fill / Almgren-Chriss blowups on thin bars
            ot_raw = str(raw_o.get("orderType") or "market").strip().lower()
            if q.volume > 0.0:
                max_liq_qty = spec.round_qty(max(spec.lot_size, q.volume * (0.24 if ot_raw in ("twap", "vwap") else 0.09)))
                if max_liq_qty > 0.0 and qty > max_liq_qty:
                    qty = max_liq_qty
            if qty <= 0.0:
                continue

            raw_sl = raw_o.get("stopLossPct")
            raw_tp = raw_o.get("takeProfitPct")
            sl_pct = abs(float(raw_sl)) if isinstance(raw_sl, (int, float)) and abs(float(raw_sl)) > 1e-6 else None
            tp_pct = abs(float(raw_tp)) if isinstance(raw_tp, (int, float)) and abs(float(raw_tp)) > 1e-6 else None

            use_bracket = (
                ot_raw == "bracket"
                or sl_pct is not None
                or tp_pct is not None
                or (auto_vol_brackets and not is_reducing and ot_raw == "market")
            )
            if use_bracket:
                vol_sl, vol_tp = _vol_calibrated_stops(q)
                eff_sl = sl_pct if sl_pct is not None else (max(0.008, tp_pct * 0.5) if tp_pct is not None else vol_sl)
                eff_tp = tp_pct if tp_pct is not None else max(vol_tp, eff_sl * 1.8)
                if side == OrderSide.BUY:
                    sl_px = spec.round_price(q.mid * (1.0 - eff_sl))
                    tp_px = spec.round_price(q.mid * (1.0 + eff_tp))
                else:
                    sl_px = spec.round_price(q.mid * (1.0 + eff_sl))
                    tp_px = spec.round_price(q.mid * (1.0 - eff_tp))
                raw_lim = raw_o.get("limitPrice")
                entry_lim = (
                    spec.round_price(float(raw_lim))
                    if isinstance(raw_lim, (int, float)) and float(raw_lim) > 0.0
                    else None
                )
                bracket_specs.append(
                    BracketOrderSpec(
                        symbol=sym,
                        side=side,
                        qty=qty,
                        stop_loss_price=sl_px,
                        take_profit_price=tp_px,
                        entry_limit_price=entry_lim,
                        horizon_seconds=horizon_s,
                        strategy_tag=strat_tag,
                        thesis=thesis,
                    )
                )
                continue

            otype = {
                "market": OrderType.MARKET,
                "limit": OrderType.LIMIT,
                "twap": OrderType.TWAP,
                "vwap": OrderType.VWAP,
                "post_only": OrderType.POST_ONLY,
            }.get(ot_raw, OrderType.MARKET)
            lim_px = q.mid * (0.999 if side == OrderSide.BUY else 1.001) if otype in (OrderType.LIMIT, OrderType.POST_ONLY) else None
            orders.append(
                Order(
                    symbol=sym,
                    side=side,
                    qty=qty,
                    order_type=otype,
                    limit_price=lim_px,
                    slices_total=3 if otype in (OrderType.TWAP, OrderType.VWAP) else 1,
                    horizon_seconds=horizon_s,
                    strategy_tag=strat_tag,
                    thesis=thesis,
                )
            )

        strategies: list[MultiLegStrategy] = []
        for raw_s in (parsed.get("multiLegStrategies") or []):
            if not isinstance(raw_s, Mapping):
                continue
            stype = str(raw_s.get("strategyType") or "").strip().lower()
            syms = [str(x).strip().upper() for x in (raw_s.get("symbols") or ()) if x]
            if stype == "pairs_spread" and len(syms) >= 2 and syms[0] in quotes and syms[1] in quotes:
                ratios = [float(x) for x in (raw_s.get("ratios") or (1.0, -1.0))]
                s0, s1 = (syms[1], syms[0]) if (len(ratios) >= 2 and ratios[0] < 0.0 and ratios[1] > 0.0) else (syms[0], syms[1])
                if s0 == s1 or _is_quote_stale(quotes[s0]) or _is_quote_stale(quotes[s1]):
                    continue
                spec0 = instruments.get(s0) or infer_instrument_spec(s0)
                spec1 = instruments.get(s1) or infer_instrument_spec(s1)
                leg_n = eq * min(0.08, max_single_w * 0.45)
                q0 = spec0.round_qty(leg_n / max(1e-6, quotes[s0].mid * spec0.multiplier))
                q1 = spec1.round_qty(leg_n / max(1e-6, quotes[s1].mid * spec1.multiplier))
                if quotes[s0].volume > 0.0:
                    q0 = min(q0, spec0.round_qty(max(spec0.lot_size, quotes[s0].volume * 0.08)))
                if quotes[s1].volume > 0.0:
                    q1 = min(q1, spec1.round_qty(max(spec1.lot_size, quotes[s1].volume * 0.08)))
                if q0 <= 0.0 or q1 <= 0.0:
                    continue
                strategies.append(
                    build_pairs_spread(
                        long_spec=spec0,
                        short_spec=spec1,
                        long_qty=q0,
                        short_qty=q1,
                        horizon_seconds=horizon_s,
                        thesis=thesis,
                    )
                )
            elif stype == "vertical_spread" and syms and syms[0] in quotes:
                u = syms[0]
                strikes = [float(x) for x in (raw_s.get("strikes") or ())]
                spot = quotes[u].mid
                k1, k2 = (strikes[0], strikes[1]) if len(strikes) >= 2 else (round(spot, 1), round(spot * 1.05, 1))
                dte = max(5.0, float(raw_s.get("daysToExpiry") or 30.0))
                right = OptionRight(str(raw_s.get("right") or "call").lower())
                strategies.append(
                    build_vertical_spread(
                        underlying=u,
                        expiry_ts=engine.now_ts + dte * 86400.0,
                        long_strike=k1,
                        short_strike=k2,
                        right=right,
                        contracts=1,
                        horizon_seconds=horizon_s,
                        thesis=thesis,
                    )
                )
            elif stype == "iron_condor" and syms and syms[0] in quotes:
                u = syms[0]
                spot = quotes[u].mid
                strikes = sorted(float(x) for x in (raw_s.get("strikes") or ()))
                if len(strikes) == 4 and len(set(strikes)) == 4:
                    lp, sp, sc, lc = strikes
                else:
                    lp, sp, sc, lc = round(spot * 0.90, 1), round(spot * 0.95, 1), round(spot * 1.05, 1), round(spot * 1.10, 1)
                dte = max(5.0, float(raw_s.get("daysToExpiry") or 30.0))
                strategies.append(
                    build_iron_condor(
                        underlying=u,
                        expiry_ts=engine.now_ts + dte * 86400.0,
                        long_put=lp,
                        short_put=sp,
                        short_call=sc,
                        long_call=lc,
                        contracts=1,
                        horizon_seconds=horizon_s,
                        thesis=thesis,
                    )
                )

        # Deduplicate standalone orders that duplicate a symbol already opened in multiLegStrategies
        strategy_syms: set[str] = {
            leg.instrument.symbol for st in strategies for leg in st.legs
        }
        if strategy_syms:
            orders = [o for o in orders if o.symbol not in strategy_syms]
            bracket_specs = [b for b in bracket_specs if b.symbol not in strategy_syms]

        return CandidateTradePlan(
            orders=orders,
            bracket_specs=bracket_specs,
            strategies=strategies,
            horizon_seconds=horizon_s,
            strategy_tag=strat_tag,
            is_hold=(not orders and not bracket_specs and not strategies),
            thesis=thesis,
        )

    def _select_routed_playbook(
        self,
        *,
        regime_json: Mapping[str, Any],
        triage_json: Mapping[str, Any],
        mkt_summary: str,
        extra_playbook: str,
    ) -> str:
        """Mount only the specialist package playbooks relevant to the active regime, catalysts, and quant signals."""
        if extra_playbook:
            return extra_playbook[:4500]
        selected: list[str] = ["portfolio-risk-and-execution"]
        catalysts = triage_json.get("catalysts") if isinstance(triage_json, Mapping) else None
        if isinstance(catalysts, list) and len(catalysts) > 0:
            selected.append("event-catalyst-alpha")
        regime = str((regime_json or {}).get("regime") or "").lower()
        favored = [str(x).lower() for x in ((regime_json or {}).get("favoredStrategies") or ())]
        if "TOP_PAIRS_SIGNALS:" in mkt_summary or regime in ("sideways_mean_revert", "macro_rate_shock", "bear_drawdown") or any("pair" in f for f in favored):
            selected.append("cross-asset-stat-arb")
        if any("option" in f or "vol" in f for f in favored) or regime in ("earnings_shock", "vol_crush"):
            selected.append("options-volatility-surface")
        routed = load_trading_domain_playbook(
            domain_root=self.domain_root,
            max_chars=4500,
            selected_packages=selected,
        )
        return routed if routed else self.default_playbook[:4500]

    def sample_candidates(
        self,
        *,
        num_candidates: int,
        compressed_state: CompressedMarketState,
        engine: PaperExecutionEngine,
        quotes: Mapping[str, MarketQuote],
        instruments: Mapping[str, InstrumentSpec],
        default_horizon_seconds: float = 14400.0,
        risk_limits_summary: str = "maxSingle=20%, maxSector=40%, maxGross=2.0x, maxNet=1.25x",
        extra_playbook: str = "",
        strict_horizon: bool = False,
        reject_stale_quotes: bool = False,
        open_theses: Mapping[str, Mapping[str, Any]] | None = None,
        risk_scale: float = 1.0,
        pair_correlations: Mapping[tuple[str, str], float] | None = None,
        auto_vol_brackets: bool = False,
        sleeve_mandate: str = "",
    ) -> list[CandidateTradePlan]:
        """Execute the NatLang ``.nl`` trading kernel and sample ``G`` candidate trade plans with RL capture."""
        retrieved_kb_ids = [str(h.get("recordId") or "") for h in compressed_state.lattice_hits if h.get("recordId")]
        kb_lines = [
            f"- [{h.get('recordId', 'kb')}] {str(h.get('text', ''))[:240]}"
            for h in compressed_state.lattice_hits[:6]
        ]
        kb_block = "\n".join(kb_lines) if kb_lines else "(none)"
        horizon_val = round(default_horizon_seconds) if default_horizon_seconds > 0 else 14400
        base_seed = int(compressed_state.timestamp) & 0x7FFFFFFF

        called_nl_fns: list[str] = []
        stage_graph_nodes: list[dict[str, Any]] = []
        plan_fn = self.nl_runtime.resolve_fn("kernel/constructTradePlan.nl") if self.config.use_natlang_pipeline else None

        if plan_fn is not None:
            mkt_summary = compressed_state.raw_market_ticker_text[:10000]
            news_summary = _slice_preserving_authoritative_claims(
                compressed_state.raw_news_firehose_text,
                max_chars=10000,
            )
            regime_json: dict[str, Any] = {}
            triage_json: dict[str, Any] = {}
            audit_json: dict[str, Any] = {}
            # Stage 1: kernel/classifyMarketRegime.nl
            if self.nl_runtime.resolve_fn("kernel/classifyMarketRegime.nl") is not None:
                try:
                    r_parsed, _, _, _, _ = self._invoke_nl_stage(
                        "kernel/classifyMarketRegime.nl",
                        {
                            "portfolioAnchor": compressed_state.crisp_portfolio_anchor,
                            "compressedMarketSummary": mkt_summary,
                            "compressedNewsSummary": news_summary,
                        },
                        temperature=0.1,
                        seed=base_seed + 11,
                    )
                    if r_parsed is not None:
                        regime_json = r_parsed
                    called_nl_fns.append("kernel/classifyMarketRegime.nl")
                    stage_graph_nodes.append({"kind": "nl_call", "function": "kernel/classifyMarketRegime.nl", "ok": r_parsed is not None})
                except (OSError, ValueError):
                    pass

            # Stage 2: kernel/triageNewsFirehose.nl (receives compressedMarketSummary so priceMovedBeforeNews works;
            # skip redundant LLM call when firehose explicitly reports count=0 and Lattice recall is empty)
            has_news_or_kb = (
                bool(compressed_state.lattice_hits)
                or (
                    bool(news_summary.strip())
                    and "count=0: (no new catalysts" not in news_summary
                )
            )
            if has_news_or_kb and self.nl_runtime.resolve_fn("kernel/triageNewsFirehose.nl") is not None:
                try:
                    t_parsed, _, _, _, _ = self._invoke_nl_stage(
                        "kernel/triageNewsFirehose.nl",
                        {
                            "compressedNewsSummary": news_summary,
                            "compressedMarketSummary": mkt_summary[:6000],
                            "latticeRecallHits": kb_block,
                            "activeRegime": json.dumps(regime_json, ensure_ascii=False) if regime_json else "unknown",
                        },
                        temperature=0.1,
                        seed=base_seed + 23,
                    )
                    if t_parsed is not None:
                        triage_json = t_parsed
                    called_nl_fns.append("kernel/triageNewsFirehose.nl")
                    stage_graph_nodes.append({"kind": "nl_call", "function": "kernel/triageNewsFirehose.nl", "ok": t_parsed is not None})
                except (OSError, ValueError):
                    pass
            elif not has_news_or_kb:
                triage_json = {"catalysts": [], "filteredNoiseCount": 0, "supersededClaimsIgnored": 0}

            # Stage 2.5: kernel/auditThesisInvalidation.nl (runs ONLY when the portfolio has active open positions!)
            active_pos_lines: list[str] = []
            for sym, pos in sorted(engine.positions.items()):
                if abs(pos.qty) <= 1e-12:
                    continue
                mk = engine.mark_price(sym)
                ret_pct = ((mk / max(1e-6, pos.avg_cost)) - 1.0) * (1.0 if pos.qty > 0 else -1.0) * 100.0
                th = (open_theses or {}).get(sym) or {}
                age_h = max(0.0, (compressed_state.timestamp - float(th.get("entry_ts", compressed_state.timestamp))) / 3600.0)
                rem_h = (float(th.get("settle_ts", compressed_state.timestamp + horizon_val)) - compressed_state.timestamp) / 3600.0
                active_pos_lines.append(
                    f"- {sym}: qty={pos.qty:+.2f} entry={pos.avg_cost:.2f} mark={mk:.2f} pnl={ret_pct:+.2f}% "
                    f"age={age_h:.1f}h rem={rem_h:+.1f}h tag={th.get('strategy_tag', 'open')} "
                    f"thesis={str(th.get('thesis', 'n/a'))[:160]} invalidation={str(th.get('invalidation_condition', 'n/a'))[:120]}"
                )
            if active_pos_lines and self.nl_runtime.resolve_fn("kernel/auditThesisInvalidation.nl") is not None:
                try:
                    a_parsed, _, _, _, _ = self._invoke_nl_stage(
                        "kernel/auditThesisInvalidation.nl",
                        {
                            "openPositionsWithOriginalThesis": "\n".join(active_pos_lines),
                            "latestMarketAndNewsState": f"{mkt_summary[:4500]}\n\n{news_summary[:2500]}",
                        },
                        temperature=0.1,
                        seed=base_seed + 37,
                    )
                    if a_parsed is not None:
                        audit_json = a_parsed
                    called_nl_fns.append("kernel/auditThesisInvalidation.nl")
                    stage_graph_nodes.append({"kind": "nl_call", "function": "kernel/auditThesisInvalidation.nl", "ok": a_parsed is not None})
                except (OSError, ValueError):
                    pass

            routed_playbook = self._select_routed_playbook(
                regime_json=regime_json,
                triage_json=triage_json,
                mkt_summary=mkt_summary,
                extra_playbook=extra_playbook,
            )

            # Stage 3 inputs for kernel/constructTradePlan.nl — ALWAYS include full compressedMarketSummary + Lattice KB + open position audit!
            anchor_text = f"{compressed_state.crisp_portfolio_anchor}\nTARGET_HORIZON_SECONDS: {horizon_val}"
            if sleeve_mandate:
                anchor_text += f"\n{sleeve_mandate}"
            if audit_json:
                anchor_text += f"\nPOSITION_THESIS_AUDIT: {json.dumps(audit_json, ensure_ascii=False)[:1500]}"
            plan_inputs = {
                "portfolioAnchor": anchor_text,
                "compressedMarketSummary": mkt_summary,
                "regimeAssessment": json.dumps(regime_json, ensure_ascii=False) if regime_json else f"regime_hint={compressed_state.regime_hint}",
                "triagedCatalysts": json.dumps(triage_json, ensure_ascii=False) if triage_json else news_summary[:4000],
                "latticeRecallHits": kb_block,
                "riskLimitsSummary": risk_limits_summary,
                "mountedPlaybooks": routed_playbook,
            }
            messages = self.nl_runtime.build_nl_messages(
                plan_fn,
                plan_inputs,
                extra_system_note=f"Target horizonSeconds is around {horizon_val}.",
            )
            called_nl_fns.append(plan_fn.rel_name)
        else:
            messages = self.build_messages(
                compressed_state=compressed_state,
                risk_limits_summary=risk_limits_summary,
                extra_playbook=extra_playbook,
                default_horizon_seconds=default_horizon_seconds,
            )

        plans: list[CandidateTradePlan] = []

        for idx in range(max(1, int(num_candidates))):
            self.total_calls += 1
            if plan_fn is not None:
                self.nl_function_calls[plan_fn.rel_name] = self.nl_function_calls.get(plan_fn.rel_name, 0) + 1
            if idx == 0 and num_candidates == 1:
                temp = 0.0
            elif idx == 0:
                temp = max(0.2, float(self.config.temperature))
            else:
                # Mild temperature diversity on shadow exploration branches avoids zero-spread GRPO collapse
                temp = min(0.85, max(0.45, float(self.config.temperature) + 0.15 * idx))
            cand_seed = base_seed + idx * 997
            try:
                resp = self._call_chat_completion(messages, temperature=temp, seed=cand_seed)
                choices = resp.get("choices") or []
                choice = choices[0] if choices else {}
                msg = choice.get("message") or {}
                content = str(msg.get("content") or "").strip()
                reasoning_fallback = str(msg.get("reasoning_content") or msg.get("reasoning") or "").strip()
                if not content and reasoning_fallback:
                    content = reasoning_fallback
                logprobs, capture = self._extract_rl_capture(resp, choice)
                parsed = _extract_json_object(content)
                if parsed is None and reasoning_fallback and reasoning_fallback != content:
                    parsed = _extract_json_object(reasoning_fallback)
                if parsed is None:
                    # Single low-temperature recovery retry when sampling hits malformed JSON / token degeneration
                    retry_msgs = [
                        *messages,
                        {
                            "role": "user",
                            "content": "Return ONLY one valid JSON object matching the schema starting with '{' and ending with '}'.",
                        },
                    ]
                    try:
                        self.total_calls += 1
                        retry_resp = self._call_chat_completion(retry_msgs, temperature=0.1, seed=cand_seed + 17)
                        r_choice = (retry_resp.get("choices") or [{}])[0]
                        r_msg = r_choice.get("message") or {}
                        r_content = str(r_msg.get("content") or r_msg.get("reasoning_content") or "").strip()
                        r_parsed = _extract_json_object(r_content)
                        if r_parsed is not None:
                            parsed = r_parsed
                            content = r_content
                            logprobs, capture = self._extract_rl_capture(retry_resp, r_choice)
                    except (OSError, ValueError):
                        pass
                if parsed is None:
                    self.parse_failures += 1
                    plan = CandidateTradePlan(
                        horizon_seconds=default_horizon_seconds,
                        strategy_tag="parse_fallback_hold",
                        is_hold=True,
                        thesis="Model returned non-JSON; safely defaulted to HOLD",
                    )
                else:
                    plan = self._parse_plan_json(
                        parsed=parsed,
                        engine=engine,
                        quotes=quotes,
                        instruments=instruments,
                        default_horizon_seconds=default_horizon_seconds,
                        strict_horizon=strict_horizon,
                        reject_stale_quotes=reject_stale_quotes,
                        risk_scale=risk_scale,
                        pair_correlations=pair_correlations,
                        auto_vol_brackets=auto_vol_brackets,
                    )
                plan.sampling_logprobs = logprobs
                plan.retrieved_kb_ids = list(retrieved_kb_ids)
                plan.trajectory = [
                    {
                        "messages": messages,
                        "assistant": {"role": "assistant", "content": content},
                        "rl_capture": capture,
                        "sampling_logprobs": logprobs,
                        "called_nl_functions": list(called_nl_fns),
                    }
                ]
                plan.execution_graph = [
                    *stage_graph_nodes,
                    {
                        "kind": "nl_call" if plan_fn is not None else "model_turn",
                        **({"function": plan_fn.rel_name} if plan_fn is not None else {}),
                        "candidate_index": idx,
                        "called_nl_functions": list(called_nl_fns),
                        "market_state_block_id": compressed_state.market_state_block_id,
                        "news_state_block_id": compressed_state.news_state_block_id,
                        "lattice_scope": compressed_state.lattice_scope,
                    },
                ]
                plans.append(plan)
            except (OSError, ValueError) as exc:
                self.transport_failures += 1
                plans.append(
                    CandidateTradePlan(
                        horizon_seconds=default_horizon_seconds,
                        strategy_tag="transport_fallback_hold",
                        is_hold=True,
                        thesis=f"Endpoint unavailable ({exc}); safely defaulted to HOLD",
                    )
                )
        return plans


# ---------------------------------------------------------------------------
# Direct Trainer Bridges: Delayed KB Outcomes, Seesaw/Lattice Dataset, Disaggregated RL
# ---------------------------------------------------------------------------


def report_delayed_outcomes_to_t3(
    settled_decisions: Sequence[PendingHorizonDecision],
    *,
    t3_server_url: str,
    timeout_s: float = 5.0,
) -> dict[str, int]:
    """POST settled horizon outcomes to NatLang's ``POST /v1/natlang/compile-site/outcome`` endpoint."""
    base = t3_server_url.rstrip("/")
    posted = 0
    failed = 0
    for rec in settled_decisions:
        if not rec.settled or rec.settlement_result is None or rec.split != "train":
            continue
        payload = {
            "task_id": rec.decision_id,
            "group": rec.shadow_group_id,
            "reward": float(rec.settlement_result["reward"]),
            "passed": bool(rec.settlement_result["passed"]),
            "split": "student_train",
            "retrieved_kb_ids": rec.retrieved_kb_ids,
        }
        try:
            req = urllib.request.Request(
                f"{base}/v1/natlang/compile-site/outcome",
                data=json.dumps(payload).encode("utf-8"),
                method="POST",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                if 200 <= resp.status < 300:
                    posted += 1
                else:
                    failed += 1
        except (OSError, ValueError):
            failed += 1
    return {"posted": posted, "failed": failed}


def report_delayed_outcomes_to_lattice(
    settled_decisions: Sequence[PendingHorizonDecision],
    *,
    lattice_sidecar_url: str,
    namespace: str = "trading-firehose",
    timeout_s: float = 5.0,
) -> dict[str, int]:
    """POST settled horizon outcomes directly to the Lattice KB sidecar ``POST /v1/kb/outcome`` endpoint."""
    base = lattice_sidecar_url.rstrip("/")
    posted = 0
    failed = 0
    updated_entries = 0
    for rec in settled_decisions:
        if not rec.settled or rec.settlement_result is None or rec.split != "train" or not rec.retrieved_kb_ids:
            continue
        payload = {
            "namespace": namespace,
            "retrieved_kb_ids": list(rec.retrieved_kb_ids),
            "reward": float(rec.settlement_result["reward"]),
            "passed": bool(rec.settlement_result["passed"]),
            "task_id": rec.decision_id,
        }
        try:
            req = urllib.request.Request(
                f"{base}/v1/kb/outcome",
                data=json.dumps(payload).encode("utf-8"),
                method="POST",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                if 200 <= resp.status < 300:
                    data = json.loads(resp.read().decode("utf-8"))
                    posted += 1
                    updated_entries += int(data.get("updated") or 0)
                else:
                    failed += 1
        except (OSError, ValueError):
            failed += 1
    return {"posted": posted, "failed": failed, "updated_entries": updated_entries}


def run_cohort_reflection_cycle(
    settled_decisions: Sequence[PendingHorizonDecision],
    *,
    compressor: MarketFirehoseCompressor,
    policy_driver: ModelTradingPolicyDriver | None = None,
    proposals_path: str | Path | None = None,
    as_of_ts: float | None = None,
    min_samples: int = 6,
    already_reflected_keys: set[str] | None = None,
) -> dict[str, Any]:
    """Closed-loop cluster-triggered reflection: diagnose failure & winning cohorts and write regime-scoped lessons to Lattice KB.

    - Invokes ``domains/trading/kernel/diagnoseSettledCohort.nl`` on statistically negative
      ``(regime, horizon_bucket, strategy_tag)`` cohorts when ``policy_driver`` is available,
      falling back to crisp statistical diagnosis offline.
    - Distills statistically positive winning clusters too so proven edges are reinforced in Lattice KB.
    - Appends proposed ``playbookEdits`` and ``crispHelperChanges`` to ``proposals_path`` for
      walk-forward multi-regime admission gating.
    """
    train_settled = [
        r for r in settled_decisions
        if r.settled and r.settlement_result is not None and r.split == "train" and not r.is_anchor_hold
    ]
    ts = float(as_of_ts) if as_of_ts is not None else max((float(r.settled_ts or r.decision_ts) for r in train_settled), default=time.time())
    seen = already_reflected_keys if already_reflected_keys is not None else set()

    failure_clusters = detect_failure_clusters(train_settled, min_samples=max(3, int(min_samples)))
    lessons_to_write: list[dict[str, Any]] = []
    proposals_written = 0
    diagnosed_clusters: list[dict[str, Any]] = []

    # 1. Diagnose statistically negative failure cohorts via kernel/diagnoseSettledCohort.nl
    for cl in failure_clusters:
        ckey = f"fail|{cl.regime_tag}|{cl.horizon_bucket}|{cl.strategy_tag}|{cl.sample_count // max(3, int(min_samples))}"
        if ckey in seen:
            continue
        seen.add(ckey)
        cohort_recs = [
            r for r in train_settled
            if r.regime_tag == cl.regime_tag and r.horizon_bucket == cl.horizon_bucket and r.strategy_tag == cl.strategy_tag
        ][-8:]
        autopsy_lines = [
            f"- {r.decision_id}: rew={float((r.settlement_result or {}).get('reward', 0.0)):+.3f} "
            f"alpha={float((r.settlement_result or {}).get('excess_return', 0.0)):+.4f} "
            f"dd={float(((r.settlement_result or {}).get('metrics') or {}).get('max_drawdown', 0.0)):.3f} "
            f"cost={float((r.settlement_result or {}).get('cost_drag_ratio', 0.0))*1e4:.1f}bps"
            for r in cohort_recs
        ]
        diag_json: dict[str, Any] | None = None
        if policy_driver is not None and policy_driver.nl_runtime.resolve_fn("kernel/diagnoseSettledCohort.nl") is not None:
            try:
                parsed, _, _, _, _ = policy_driver._invoke_nl_stage(
                    "kernel/diagnoseSettledCohort.nl",
                    {
                        "failureClusterSummary": json.dumps(cl.__dict__, ensure_ascii=False),
                        "settledAutopsies": "\n".join(autopsy_lines),
                        "currentDomainPlaybooks": policy_driver.default_playbook[:4000],
                    },
                    temperature=0.1,
                    seed=int(ts) & 0x7FFFFFFF,
                )
                if isinstance(parsed, dict):
                    diag_json = parsed
            except (OSError, ValueError):
                diag_json = None

        if diag_json and isinstance(diag_json.get("regimeKbLessons"), list) and diag_json["regimeKbLessons"]:
            for item in diag_json["regimeKbLessons"][:3]:
                if isinstance(item, Mapping) and item.get("lesson"):
                    lessons_to_write.append(
                        {
                            "regime": str(item.get("regime") or cl.regime_tag),
                            "horizonBucket": str(item.get("horizonBucket") or cl.horizon_bucket),
                            "lesson": str(item["lesson"]),
                            "weight": 2.0,
                            "observedLift": float(cl.mean_reward),
                        }
                    )
        else:
            lessons_to_write.append(
                {
                    "regime": cl.regime_tag,
                    "horizonBucket": cl.horizon_bucket,
                    "lesson": (
                        f"AVOID/THROTTLE {cl.strategy_tag} in regime={cl.regime_tag} ({cl.horizon_bucket}): "
                        f"n={cl.sample_count}, mean_reward={cl.mean_reward:+.3f}, win_rate={cl.win_rate:.0%}, t={cl.t_stat:.2f}. "
                        "Require stronger edge hurdle, tighter vol-targeted sizing, or market-neutral hedge."
                    ),
                    "weight": 2.0,
                    "observedLift": float(cl.mean_reward),
                }
            )

        proposal = {
            "schema": "natlang.trading.evolution-proposal/1",
            "timestamp": ts,
            "cluster": cl.__dict__,
            "diagnosis": diag_json,
            "status": "pending_walk_forward_gate",
        }
        diagnosed_clusters.append(proposal)
        if proposals_path is not None:
            p = Path(proposals_path)
            p.parent.mkdir(parents=True, exist_ok=True)
            with p.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(proposal, ensure_ascii=False) + "\n")
            proposals_written += 1

    # 2. Distill statistically positive winning clusters so proven edges are reinforced in Lattice KB
    win_buckets: dict[tuple[str, str, str], list[PendingHorizonDecision]] = defaultdict(list)
    for r in train_settled:
        win_buckets[(r.regime_tag, r.horizon_bucket, r.strategy_tag)].append(r)
    winning_clusters: list[dict[str, Any]] = []
    for (reg, hb, strat), recs in sorted(win_buckets.items()):
        if len(recs) < max(3, int(min_samples)):
            continue
        rews = np.asarray([float((r.settlement_result or {}).get("reward", 0.0)) for r in recs], dtype=np.float64)
        mean_r = float(np.mean(rews))
        std_r = float(np.std(rews, ddof=1)) if len(rews) > 1 else 0.0
        se = std_r / math.sqrt(len(rews)) if std_r > 1e-12 else 0.0
        t_stat = float(mean_r / se) if se > 1e-12 else (10.0 if mean_r > 0 else 0.0)
        if mean_r >= 0.10 and t_stat >= 1.5:
            wkey = f"win|{reg}|{hb}|{strat}|{len(recs) // max(3, int(min_samples))}"
            if wkey in seen:
                continue
            seen.add(wkey)
            winning_clusters.append({"regime": reg, "horizon_bucket": hb, "strategy_tag": strat, "n": len(recs), "mean_reward": round(mean_r, 4), "t_stat": round(t_stat, 2)})
            lessons_to_write.append(
                {
                    "regime": reg,
                    "horizonBucket": hb,
                    "lesson": (
                        f"FAVOR {strat} in regime={reg} ({hb}): proven positive edge "
                        f"(n={len(recs)}, mean_reward={mean_r:+.3f}, win_rate={float(np.mean(rews > 0)):.0%}, t={t_stat:+.2f})."
                    ),
                    "weight": 2.1,
                    "observedLift": mean_r,
                }
            )

    kb_write = compressor.write_regime_lessons_to_lattice(lessons=lessons_to_write, as_of_ts=ts)
    return {
        "failure_clusters_diagnosed": len(diagnosed_clusters),
        "winning_clusters_distilled": len(winning_clusters),
        "lessons_generated": len(lessons_to_write),
        "proposals_written": proposals_written,
        "lattice_write": kb_write,
        "diagnosed_clusters": diagnosed_clusters,
        "winning_clusters": winning_clusters,
    }


def judge_trading_checkpoint_promotion(
    regime_results: Sequence[Mapping[str, Any]],
    *,
    baseline_label: str = "incumbent",
    candidate_label: str = "candidate",
    min_aggregate_lift: float = 0.0,
    max_single_regime_regression: float = 0.12,
    max_allowed_drawdown: float = 0.12,
    min_active_trades: int = 2,
    min_active_pass_rate: float = 0.20,
    max_parse_failure_rate: float = 0.10,
    num_trials: int = 1,
    min_deflated_sharpe_prob: float = 0.0,
    receipt_path: str | Path | None = None,
) -> dict[str, Any]:
    """Gate promotion of a new trading model checkpoint on multi-regime held-out walk-forward performance.

    Each element of ``regime_results`` holds metrics for one held-out regime window::
        {
            "regime_tag": "2026_q1_chop",
            "baseline_reward": -0.08,
            "candidate_reward": +0.06,
            "baseline_active_trades": 6,
            "candidate_active_trades": 8,
            "candidate_active_pass_rate": 0.50,
            "candidate_max_drawdown": 0.025,
            "candidate_primary_return": 0.012,
            "candidate_parse_failure_rate": 0.0,
        }
    """
    from .catalog import deflated_sharpe_ratio

    rows = [dict(r) for r in regime_results]
    if not rows:
        verdict = {
            "schema": "natlang.trading.checkpoint-promotion/1",
            "admitted": False,
            "baseline_label": baseline_label,
            "candidate_label": candidate_label,
            "reasons": ["no held-out regime windows supplied"],
            "per_regime": [],
            "created_at": time.time(),
        }
        if receipt_path is not None:
            p = Path(receipt_path)
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(json.dumps(verdict, indent=2, ensure_ascii=False), encoding="utf-8")
        return verdict

    deltas: list[float] = []
    base_rews: list[float] = []
    cand_rews: list[float] = []
    total_active = 0
    weighted_active_pass = 0.0
    max_dd = 0.0
    max_parse_fail = 0.0
    enriched: list[dict[str, Any]] = []

    for r in rows:
        br = float(r.get("baseline_reward", 0.0))
        cr = float(r.get("candidate_reward", 0.0))
        delta = cr - br
        act_n = int(r.get("candidate_active_trades", 0))
        act_pr = float(r.get("candidate_active_pass_rate", 0.0))
        dd = float(r.get("candidate_max_drawdown", 0.0))
        pf = float(r.get("candidate_parse_failure_rate", 0.0))
        base_rews.append(br)
        cand_rews.append(cr)
        deltas.append(delta)
        total_active += act_n
        weighted_active_pass += act_n * act_pr
        max_dd = max(max_dd, dd)
        max_parse_fail = max(max_parse_fail, pf)
        enriched.append({**r, "delta": round(delta, 5)})

    mean_base = float(np.mean(base_rews))
    mean_cand = float(np.mean(cand_rews))
    agg_lift = mean_cand - mean_base
    worst_delta = float(min(deltas))
    agg_active_pass_rate = (weighted_active_pass / total_active) if total_active > 0 else 0.0
    dsr_info = deflated_sharpe_ratio(deltas, num_trials=max(1, int(num_trials)))

    reasons: list[str] = []
    if agg_lift < float(min_aggregate_lift):
        reasons.append(f"aggregate_lift {agg_lift:+.4f} < {min_aggregate_lift:+.4f}")
    if worst_delta < -float(max_single_regime_regression):
        reasons.append(f"worst_regime_delta {worst_delta:+.4f} < -{max_single_regime_regression:.4f}")
    if max_dd > float(max_allowed_drawdown):
        reasons.append(f"max_drawdown {max_dd:.4f} > {max_allowed_drawdown:.4f}")
    if total_active < int(min_active_trades):
        reasons.append(f"candidate_active_trades {total_active} < {min_active_trades} (possible HOLD collapse)")
    if total_active > 0 and agg_active_pass_rate < float(min_active_pass_rate):
        reasons.append(f"candidate_active_pass_rate {agg_active_pass_rate:.3f} < {min_active_pass_rate:.3f}")
    if max_parse_fail > float(max_parse_failure_rate):
        reasons.append(f"parse_failure_rate {max_parse_fail:.3f} > {max_parse_failure_rate:.3f}")
    if float(min_deflated_sharpe_prob) > 0.0 and dsr_info["dsr"] < float(min_deflated_sharpe_prob):
        reasons.append(f"deflated_sharpe_prob {dsr_info['dsr']:.3f} < {min_deflated_sharpe_prob:.3f}")

    verdict = {
        "schema": "natlang.trading.checkpoint-promotion/1",
        "admitted": len(reasons) == 0,
        "baseline_label": baseline_label,
        "candidate_label": candidate_label,
        "mean_baseline_reward": round(mean_base, 5),
        "mean_candidate_reward": round(mean_cand, 5),
        "aggregate_lift": round(agg_lift, 5),
        "worst_regime_delta": round(worst_delta, 5),
        "candidate_active_trades": total_active,
        "candidate_active_pass_rate": round(agg_active_pass_rate, 4),
        "max_drawdown_observed": round(max_dd, 5),
        "max_parse_failure_rate": round(max_parse_fail, 4),
        "deflated_sharpe_prob": round(float(dsr_info["dsr"]), 4),
        "num_trials": int(num_trials),
        "reasons": reasons if reasons else ["passed multi-regime walk-forward checkpoint admission gate"],
        "per_regime": enriched,
        "created_at": time.time(),
    }
    if receipt_path is not None:
        p = Path(receipt_path)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(verdict, indent=2, ensure_ascii=False), encoding="utf-8")
    return verdict


def export_seesaw_lattice_dataset(
    sft_rows: Sequence[ReadoutSFTRow],
    out_dir: str | Path,
    *,
    held_modulo: int = 10,
) -> dict[str, Any]:
    """Export source-group-disjoint ``sources.jsonl``, ``consumers.jsonl``, and ``held.jsonl`` for ``train_lattice_position_memory.py``."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    sources_p = out / "sources.jsonl"
    consumers_p = out / "consumers.jsonl"
    held_p = out / "held.jsonl"

    counts = {"sources": 0, "consumers": 0, "held": 0}
    seen_sources: set[str] = set()
    with (
        sources_p.open("w", encoding="utf-8") as f_src,
        consumers_p.open("w", encoding="utf-8") as f_con,
        held_p.open("w", encoding="utf-8") as f_held,
    ):
        for r in sft_rows:
            scope = f"pit:{int(r.timestamp)}"
            bucket = int.from_bytes(hashlib.sha256(scope.encode("utf-8")).digest()[:4], "big") % max(2, int(held_modulo))
            is_held = bucket == 0
            if not is_held and scope not in seen_sources:
                seen_sources.add(scope)
                src_row = {
                    "id": f"src_{int(r.timestamp)}",
                    "source_id": f"src_{int(r.timestamp)}",
                    "scope": scope,
                    "text": f"{r.source_ticker_text}\n\n{r.source_news_text}",
                }
                f_src.write(json.dumps(src_row, ensure_ascii=False) + "\n")
                counts["sources"] += 1

            rec = r.to_jsonl_record()
            consumer_row = {
                "id": r.row_id,
                "scope": scope,
                "task_kind": r.task_kind,
                "swapped_control_eligible": r.swapped_control_eligible,
                "messages": rec["messages"],
            }
            if is_held:
                f_held.write(json.dumps(consumer_row, ensure_ascii=False) + "\n")
                counts["held"] += 1
            else:
                f_con.write(json.dumps(consumer_row, ensure_ascii=False) + "\n")
                counts["consumers"] += 1

    return {
        "sources_path": str(sources_p),
        "consumers_path": str(consumers_p),
        "held_path": str(held_p),
        **counts,
    }


def export_disaggregated_rl_packet(
    settled_decisions: Sequence[PendingHorizonDecision],
    out_path: str | Path,
    *,
    step: int,
    current_policy_version: int,
    base_checkpoint_sha256: str = "trading-live",
    max_policy_lag: int = 32,
) -> dict[str, Any]:
    """Export settled shadow groups in ``natlang.disaggregated-rl-batch/1`` schema ready for GPU/TPU RL learners."""
    grpo = build_lag_aware_grpo_batch(
        settled_decisions,
        current_policy_version=current_policy_version,
        max_policy_lag=max_policy_lag,
    )
    chains: list[dict[str, Any]] = []
    for d in grpo["datums"]:
        traj = d.get("trajectory") or []
        first_turn = traj[0] if (traj and isinstance(traj[0], Mapping)) else {}
        cap = first_turn.get("rl_capture") if isinstance(first_turn.get("rl_capture"), Mapping) else {}
        chains.append({
            "episode_id": d["decision_id"],
            "group_id": d["shadow_group_id"],
            "horizon_bucket": d["horizon_bucket"],
            "regime_tag": d["regime_tag"],
            "advantage": d["weighted_advantage"],
            "raw_advantage": d["advantage"],
            "lag_weight": d["lag_weight"],
            "clip_low": d["clip_low"],
            "clip_high": d["clip_high"],
            "reward": d["reward"],
            "prompt_ids": cap.get("prompt_ids") or [],
            "completion_ids": cap.get("completion_ids") or [],
            "actor_logprobs": d.get("sampling_logprobs") or [],
            "messages": first_turn.get("messages") or [],
            "assistant": first_turn.get("assistant") or {},
            "privileged_hindsight_block": d.get("privileged_hindsight_block"),
        })

    packet = {
        "schema": "natlang.disaggregated-rl-batch/1",
        "step": int(step),
        "base_checkpoint_sha256": str(base_checkpoint_sha256),
        "actor_policy_version": int(current_policy_version),
        "chains": chains,
        "decisions": [],
        "scales": {c["episode_id"]: [1.0, 1.0] for c in chains},
        "summary": {
            "datum_count": grpo["datum_count"],
            "group_count": grpo["group_count"],
            "skipped_stale": grpo["skipped_stale"],
            "skipped_holdout": grpo["skipped_holdout"],
        },
        "created_at": time.time(),
    }
    p = Path(out_path)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(packet, indent=2, ensure_ascii=False), encoding="utf-8")
    return packet


# ---------------------------------------------------------------------------
# Persistent Crash-Safe Live Paper-Trading & Settlement Supervisor Daemon
# ---------------------------------------------------------------------------


@dataclass
class DaemonTelemetry:
    ticks_completed: int = 0
    groups_opened: int = 0
    decisions_settled: int = 0
    last_tick_ts: float = 0.0
    last_equity: float = 0.0
    kill_switch_active: bool = False
    reconciliation_halted: bool = False
    rl_packets_exported: int = 0
    non_empty_rl_packets: int = 0
    empty_rl_packets: int = 0
    active_trade_decisions: int = 0
    hold_decisions: int = 0
    parse_failures: int = 0
    transport_failures: int = 0
    lattice_writes: int = 0
    lattice_hits: int = 0
    exact_rl_captures: int = 0
    sft_rows_generated: int = 0
    kb_outcomes_posted: int = 0
    extra: dict[str, Any] = field(default_factory=dict)


class TradingLiveDaemon:
    """Crash-safe continuous live paper-trading & asynchronous RL settlement supervisor."""

    def __init__(
        self,
        *,
        work_dir: str | Path,
        benchmark_symbol: str = "SPY",
        initial_cash: float = 1_000_000.0,
        policy_driver: ModelTradingPolicyDriver | None = None,
        fallback_proposer: Callable[..., list[CandidateTradePlan]] | None = None,
        native_server_url: str | None = None,
        lattice_sidecar_url: str | None = None,
        t3_server_url: str | None = None,
        num_shadow_candidates: int = 3,
        default_horizon_seconds: float = 14400.0,
        swing_horizon_seconds: float | None = 259200.0,
        swing_every_decisions: int = 4,
        broker_client: Any | None = None,
        submit_live_broker_orders: bool = False,
        auto_adopt_broker_drift: bool = False,
    ) -> None:
        self.work_dir = Path(work_dir).resolve()
        self.work_dir.mkdir(parents=True, exist_ok=True)
        self.benchmark_symbol = benchmark_symbol
        self.policy_driver = policy_driver
        self.fallback_proposer = fallback_proposer
        self.t3_server_url = t3_server_url
        self.num_shadow_candidates = max(1, int(num_shadow_candidates))
        self.default_horizon_seconds = float(default_horizon_seconds)
        self.swing_horizon_seconds = (
            float(swing_horizon_seconds)
            if (swing_horizon_seconds is not None and float(swing_horizon_seconds) > 0.0)
            else None
        )
        self.swing_every_decisions = max(2, int(swing_every_decisions))
        self.broker_client = broker_client
        self.submit_live_broker_orders = bool(submit_live_broker_orders)
        self.auto_adopt_broker_drift = bool(auto_adopt_broker_drift)
        self.broker_order_log: list[dict[str, Any]] = []

        self.store = DurableTradingStateStore(self.work_dir / "trading_state.sqlite")
        restored = self.store.load_engine("primary")
        self.engine = restored if restored is not None else PaperExecutionEngine(initial_cash=initial_cash, portfolio_id="primary")
        self.guard = ProductionOrderGuard(self.engine)
        self.ledger = PendingHorizonLedger(self.work_dir / "pending_horizons.jsonl")
        self.shadows = ShadowPortfolioGroupManager(ledger=self.ledger, benchmark_symbol=benchmark_symbol)
        # Rehydrate any active shadow engines + exact equity/benchmark/timestamp/exposure paths surviving a process restart
        saved_eq_paths = self.store.get_kv("shadow_equity_paths", {}) or {}
        saved_bm_paths = self.store.get_kv("shadow_benchmark_paths", {}) or {}
        saved_ts_paths = self.store.get_kv("shadow_timestamps", {}) or {}
        saved_gross_paths = self.store.get_kv("shadow_gross_paths", {}) or {}
        saved_net_paths = self.store.get_kv("shadow_net_paths", {}) or {}
        for pid, sh_eng in self.store.load_all_shadows().items():
            self.shadows._shadows[pid] = sh_eng
            eq_hist = saved_eq_paths.get(pid)
            bm_hist = saved_bm_paths.get(pid)
            ts_hist = saved_ts_paths.get(pid)
            gross_hist = saved_gross_paths.get(pid)
            net_hist = saved_net_paths.get(pid)
            self.shadows._equity_paths[pid] = [float(x) for x in eq_hist] if eq_hist else [sh_eng.equity()]
            bm_mark = self.engine.mark_price(benchmark_symbol)
            self.shadows._benchmark_paths[pid] = (
                [float(x) for x in bm_hist] if bm_hist else ([float(bm_mark)] if bm_mark and bm_mark > 0.0 else [])
            )
            self.shadows._timestamps[pid] = [float(x) for x in ts_hist] if ts_hist else [sh_eng.now_ts]
            sh_eq = max(1e-6, sh_eng.equity())
            sh_g = sh_eng.portfolio_greeks()
            self.shadows._gross_paths[pid] = [float(x) for x in gross_hist] if gross_hist else [float(sh_g["gross_notional"]) / sh_eq]
            self.shadows._net_paths[pid] = [float(x) for x in net_hist] if net_hist else [float(sh_g["dollar_delta"]) / sh_eq]

        self.compressor = MarketFirehoseCompressor(
            native_server_url=native_server_url,
            lattice_sidecar_url=lattice_sidecar_url,
        )
        self.sft_builder = ReadoutSFTDatasetBuilder(seed=int(self.store.get_kv("seed", 42)))
        self.policy_version = int(self.store.get_kv("policy_version", 1))
        self.settlement_batch_counter = int(self.store.get_kv("settlement_batch_counter", 0))
        self.step_counter = int(self.store.get_kv("rl_step", 0))
        self.decision_cycle_counter = int(self.store.get_kv("decision_cycle_counter", 0))
        self.open_theses: dict[str, dict[str, Any]] = dict(self.store.get_kv("open_theses", {}) or {})
        self.reflected_cluster_keys: set[str] = set(self.store.get_kv("reflected_cluster_keys", []) or [])
        self.reflection_every_settled: int = 12
        self._settled_since_reflection: int = 0
        self.slippage_auditor = BrokerSlippageAuditor()
        self.archive_catalog = PointInTimeCatalog(self.work_dir / "live_archive_catalog.sqlite")
        self.telemetry = DaemonTelemetry(last_equity=self.engine.equity())
        self._health_server: ThreadingHTTPServer | None = None
        self._stop_event = threading.Event()

    def reload_policy_version(self, new_version: int | None = None) -> int:
        """Advance policy version explicitly when a new policy checkpoint is loaded."""
        self.policy_version = int(new_version) if new_version is not None else (self.policy_version + 1)
        self.store.put_kv("policy_version", self.policy_version, ts=self.engine.now_ts)
        return self.policy_version

    def _is_broker_routable_symbol(self, symbol: str, instruments: Mapping[str, InstrumentSpec]) -> bool:
        sym = str(symbol or "").strip().upper()
        if not sym or sym.endswith(("-PERP", "USDT", "USDC", "=F")) or ".C." in sym:
            return False
        spec = instruments.get(sym) or self.engine.instruments.get(sym) or infer_instrument_spec(sym)
        return spec.asset_class in (AssetClass.EQUITY, AssetClass.ETF)

    def _submit_guarded_bracket(
        self,
        brk: BracketOrderSpec,
        *,
        client_order_id: str,
        wall_now_ts: float,
    ) -> tuple[Order, Order | None, Order | None]:
        group = f"brk_{uuid.uuid4().hex[:10]}"
        entry = Order(
            symbol=brk.symbol,
            side=brk.side,
            qty=brk.qty,
            order_type=OrderType.LIMIT if brk.entry_limit_price is not None else OrderType.MARKET,
            limit_price=brk.entry_limit_price,
            contingency=ContingencyType.BRACKET,
            group_id=group,
            horizon_seconds=brk.horizon_seconds,
            strategy_tag=brk.strategy_tag,
            thesis=brk.thesis,
        )
        res = self.guard.submit_idempotent(entry, client_order_id=client_order_id, wall_now_ts=wall_now_ts)
        if res.status in (OrderStatus.REJECTED, OrderStatus.CANCELLED):
            return res, None, None
        exit_side = OrderSide.SELL if res.side == OrderSide.BUY else OrderSide.BUY
        sl = Order(
            symbol=res.symbol,
            side=exit_side,
            qty=res.qty,
            order_type=OrderType.STOP,
            stop_price=brk.stop_loss_price,
            contingency=ContingencyType.OCO,
            group_id=group,
            parent_order_id=res.order_id,
            strategy_tag=brk.strategy_tag,
            created_ts=wall_now_ts,
            status=OrderStatus.OPEN if res.status == OrderStatus.FILLED else OrderStatus.PENDING,
        )
        tp = Order(
            symbol=res.symbol,
            side=exit_side,
            qty=res.qty,
            order_type=OrderType.LIMIT,
            limit_price=brk.take_profit_price,
            contingency=ContingencyType.OCO,
            group_id=group,
            parent_order_id=res.order_id,
            strategy_tag=brk.strategy_tag,
            created_ts=wall_now_ts,
            status=OrderStatus.OPEN if res.status == OrderStatus.FILLED else OrderStatus.PENDING,
        )
        self.engine.orders[sl.order_id] = sl
        self.engine.orders[tp.order_id] = tp
        return res, sl, tp

    def _route_order_to_broker(
        self,
        order: Order,
        *,
        client_order_id: str,
        now_ts: float,
        instruments: Mapping[str, InstrumentSpec],
        bracket_spec: BracketOrderSpec | None = None,
    ) -> dict[str, Any] | None:
        if not self.submit_live_broker_orders or self.broker_client is None:
            return None
        if order.status in (OrderStatus.REJECTED, OrderStatus.CANCELLED):
            return None
        if not self._is_broker_routable_symbol(order.symbol, instruments):
            return None

        q = self.engine.quotes.get(order.symbol)
        expected_px = order.avg_fill_price if order.avg_fill_price > 0.0 else (q.mid if q else 0.0)
        try:
            resp: Mapping[str, Any]
            if hasattr(self.broker_client, "submit_order"):
                resp = self.broker_client.submit_order(
                    order,
                    client_order_id=client_order_id,
                    expected_shadow_price=expected_px if expected_px > 0.0 else None,
                )
            elif hasattr(self.broker_client, "submit_paper_order"):
                fn = self.broker_client.submit_paper_order
                sig = inspect.signature(fn)
                has_cid = "client_order_id" in sig.parameters or any(
                    p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()
                )
                is_unmocked_alpaca_rest = (
                    isinstance(self.broker_client, AlpacaPaperClient)
                    and type(self.broker_client).submit_paper_order is AlpacaPaperClient.submit_paper_order
                    and getattr(fn, "__func__", None) is AlpacaPaperClient.submit_paper_order
                )
                if is_unmocked_alpaca_rest:
                    otype = "limit" if order.order_type == OrderType.LIMIT and order.limit_price is not None else "market"
                    payload: dict[str, Any] = {
                        "symbol": order.symbol,
                        "side": order.side.value,
                        "qty": str(order.qty),
                        "type": otype,
                        "time_in_force": order.tif.value,
                        "client_order_id": client_order_id,
                    }
                    if otype == "limit" and order.limit_price is not None:
                        payload["limit_price"] = str(order.limit_price)
                    if bracket_spec is not None:
                        payload["order_class"] = "bracket"
                        payload["stop_loss"] = {"stop_price": str(bracket_spec.stop_loss_price)}
                        payload["take_profit"] = {"limit_price": str(bracket_spec.take_profit_price)}
                    resp = dict(self.broker_client._request(self.broker_client.trading_base, "/v2/orders", method="POST", body=payload))
                else:
                    otype = "limit" if order.order_type == OrderType.LIMIT and order.limit_price is not None else "market"
                    kwargs: dict[str, Any] = {
                        "symbol": order.symbol,
                        "side": order.side.value,
                        "qty": order.qty,
                        "order_type": otype,
                        "limit_price": order.limit_price if otype == "limit" else None,
                        "time_in_force": order.tif.value,
                    }
                    if has_cid:
                        kwargs["client_order_id"] = client_order_id
                    resp = dict(fn(**kwargs))
            else:
                return None

            broker_oid = str(resp.get("broker_order_id") or resp.get("id") or "")
            broker_status = str(resp.get("status") or "submitted")
            raw_fill_px = resp.get("filled_avg_price") or resp.get("avg_fill_price")
            fill_px = float(raw_fill_px) if raw_fill_px not in (None, "", 0, 0.0) else 0.0
            if fill_px > 0.0 and expected_px > 0.0:
                self.slippage_auditor.record_comparison(
                    timestamp=now_ts,
                    symbol=order.symbol,
                    side=order.side,
                    qty=order.qty,
                    shadow_fill_price=expected_px,
                    broker_fill_price=fill_px,
                )
            rec = {
                "timestamp": now_ts,
                "client_order_id": client_order_id,
                "broker_order_id": broker_oid,
                "symbol": order.symbol,
                "side": order.side.value,
                "qty": order.qty,
                "status": broker_status,
                "expected_price": expected_px,
                "broker_fill_price": fill_px if fill_px > 0.0 else None,
            }
            self.broker_order_log.append(rec)
            return rec
        except Exception as exc:  # noqa: BLE001
            rec = {
                "timestamp": now_ts,
                "client_order_id": client_order_id,
                "broker_order_id": "",
                "symbol": order.symbol,
                "side": order.side.value,
                "qty": order.qty,
                "status": "broker_rejected",
                "error": str(exc)[:240],
            }
            self.broker_order_log.append(rec)
            return rec

    def start_health_server(self, host: str = "127.0.0.1", port: int = 0) -> int:
        """Start lightweight local ``/health`` and ``/metrics`` HTTP monitoring endpoint; returns bound port."""
        daemon = self

        class _Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                payload = {
                    "ok": not daemon.telemetry.kill_switch_active and not daemon.telemetry.reconciliation_halted,
                    "policy_version": daemon.policy_version,
                    "pending_horizons": len(daemon.ledger.pending()),
                    "settled_horizons": len(daemon.ledger.settled()),
                    "telemetry": daemon.telemetry.__dict__,
                }
                raw = json.dumps(payload, indent=2).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def log_message(self, format: str, *args: Any) -> None:
                return

        srv = ThreadingHTTPServer((host, int(port)), _Handler)
        self._health_server = srv
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        return int(srv.server_address[1])

    def stop_health_server(self) -> None:
        if self._health_server is not None:
            self._health_server.shutdown()
            self._health_server.server_close()
            self._health_server = None

    def process_tick(
        self,
        *,
        frame: ReplayFrame,
        instruments: Mapping[str, InstrumentSpec],
        corporate_actions: Sequence[CorporateAction] = (),
        broker_snapshot: Mapping[str, Any] | None = None,
        open_new_group: bool = True,
        upcoming_catalysts_line: str | None = None,
        degraded_feeds: Sequence[str] = (),
        microstructure_line: str | None = None,
    ) -> dict[str, Any]:
        """Run one atomic crash-safe live/replay daemon tick: lifecycle -> reconcile -> settle -> decide -> checkpoint."""
        for spec in instruments.values():
            self.engine.register_instrument(spec)

        # 1. Apply corporate actions & settle expired options/futures on primary + active shadows
        for ca in corporate_actions:
            apply_corporate_action(self.engine, ca)
            for sh in self.shadows._shadows.values():
                apply_corporate_action(sh, ca)
        settle_expired_derivatives(self.engine, now_ts=frame.timestamp)
        for sh in self.shadows._shadows.values():
            settle_expired_derivatives(sh, now_ts=frame.timestamp)

        # 2. Optional broker reconciliation before allowing new risk
        if broker_snapshot is not None:
            self.guard.reconcile_with_broker_snapshot(
                broker_cash=float(broker_snapshot.get("cash", self.engine.cash)),
                broker_positions=broker_snapshot.get("positions") or {},
                auto_adopt_on_drift=self.auto_adopt_broker_drift,
                reconciled_symbols=broker_snapshot.get("reconciled_symbols"),
            )
            self.telemetry.reconciliation_halted = self.guard.reconciliation_halted

        # 3. Advance primary engine & all active shadow portfolios; unwind expired primary horizons; settle shadows
        self.engine.on_market_update(frame.quotes)
        horizon_unwinds: list[dict[str, Any]] = []
        if self.open_theses and not self.guard.reconciliation_halted:
            for sym in list(self.open_theses.keys()):
                pos = self.engine.positions.get(sym)
                if pos is None or abs(pos.qty) <= 1e-12:
                    self.open_theses.pop(sym, None)
                    continue
                th = self.open_theses[sym]
                settle_ts = float(th.get("settle_ts", 0.0))
                q_sym = frame.quotes.get(sym)
                is_live_q = q_sym is not None and (frame.timestamp - float(q_sym.timestamp)) <= 7200.0
                if settle_ts > 0.0 and frame.timestamp >= settle_ts and is_live_q:
                    close_side = OrderSide.SELL if pos.qty > 0.0 else OrderSide.BUY
                    close_ord = Order(
                        symbol=sym,
                        side=close_side,
                        qty=abs(pos.qty),
                        order_type=OrderType.MARKET,
                        strategy_tag="horizon_unwind",
                        thesis=f"Auto-unwind matured horizon ({th.get('strategy_tag', 'trade')})",
                    )
                    cid = f"unwind_{sym}_{int(frame.timestamp)}"
                    res_u = self.guard.submit_idempotent(close_ord, client_order_id=cid, wall_now_ts=frame.timestamp)
                    b_rec = self._route_order_to_broker(
                        res_u,
                        client_order_id=cid,
                        now_ts=frame.timestamp,
                        instruments=instruments,
                    )
                    horizon_unwinds.append({"symbol": sym, "qty": abs(pos.qty), "status": res_u.status.value, "broker": b_rec})
                    if res_u.filled_qty >= abs(pos.qty) - 1e-6:
                        self.open_theses.pop(sym, None)

        newly_settled = self.shadows.on_market_step(frame.quotes, frame.new_events)
        for dec in newly_settled:
            self.store.delete_engine(dec.decision_id)

        reflection_report: dict[str, Any] | None = None
        if newly_settled:
            self.settlement_batch_counter += 1
            self.step_counter += 1
            self.telemetry.decisions_settled += len(newly_settled)
            self._settled_since_reflection += len(newly_settled)
            export_settled_to_four_channel(newly_settled, self.work_dir / "four_channel")
            rl_packet = export_disaggregated_rl_packet(
                newly_settled,
                self.work_dir / "rl_packets" / f"step_{self.step_counter:06d}.json",
                step=self.step_counter,
                current_policy_version=self.policy_version,
            )
            self.telemetry.rl_packets_exported += 1
            if int((rl_packet.get("summary") or {}).get("datum_count", 0)) > 0:
                self.telemetry.non_empty_rl_packets += 1
            else:
                self.telemetry.empty_rl_packets += 1
            if self.t3_server_url:
                res_kb = report_delayed_outcomes_to_t3(newly_settled, t3_server_url=self.t3_server_url)
                self.telemetry.kb_outcomes_posted += res_kb["posted"]
            elif self.compressor.lattice_sidecar_url:
                res_kb = report_delayed_outcomes_to_lattice(
                    newly_settled,
                    lattice_sidecar_url=self.compressor.lattice_sidecar_url,
                    namespace=self.compressor.namespace,
                )
                self.telemetry.kb_outcomes_posted += res_kb["posted"]
            if self._settled_since_reflection >= self.reflection_every_settled:
                self._settled_since_reflection = 0
                reflection_report = run_cohort_reflection_cycle(
                    self.ledger.settled(),
                    compressor=self.compressor,
                    policy_driver=self.policy_driver,
                    proposals_path=self.work_dir / "evolution_proposals.jsonl",
                    as_of_ts=frame.timestamp,
                    min_samples=6,
                    already_reflected_keys=self.reflected_cluster_keys,
                )

        # 4. Compress market & news state + query Lattice KB + generate & persist live SFT readout rehearsal rows
        comp_state = self.compressor.compress_decision_state(
            frame=frame,
            engine=self.engine,
            instruments=instruments,
            pit_scope=f"pit:{int(frame.timestamp)}",
            upcoming_catalysts_line=upcoming_catalysts_line,
            degraded_feeds=degraded_feeds,
            option_catalog=self.archive_catalog,
            microstructure_line=microstructure_line,
        )
        ticker_text, feats = self.compressor.format_full_market_ticker(
            frame.quotes,
            instruments,
            benchmark_symbol=self.benchmark_symbol,
        )
        risk_audit = self.compressor.compute_portfolio_risk_audit(
            engine=self.engine,
            features=feats,
            benchmark_symbol=self.benchmark_symbol,
        )
        news_text, news_items = self.compressor.format_news_firehose(now_ts=frame.timestamp)
        sft_rows = self.sft_builder.generate_rows_for_snapshot(
            timestamp=frame.timestamp,
            ticker_text=ticker_text,
            features=feats,
            news_text=news_text,
            news_events=news_items,
            instruments=instruments,
            fact_ledger=self.compressor.fact_ledger,
            compressor=self.compressor,
        )
        if sft_rows:
            sft_path = self.work_dir / "live_sft_readout.jsonl"
            with sft_path.open("a", encoding="utf-8") as fh:
                for r in sft_rows:
                    fh.write(json.dumps(r.to_jsonl_record(), ensure_ascii=False) + "\n")
        self.telemetry.sft_rows_generated += len(sft_rows)

        # 5. Sample candidate plans via real model driver (or fallback) and open shadow GRPO group
        #    Supports dual-sleeve scheduling: fast intraday sleeve + multi-day swing sleeve when equities are LIVE.
        opened_group_id: str | None = None
        active_sleeve = "intraday"
        active_horizon_seconds = self.default_horizon_seconds
        broker_submissions: list[dict[str, Any]] = []
        if open_new_group and not self.guard.reconciliation_halted and not self.engine.kill_switch_active:
            self.decision_cycle_counter += 1
            live_equity_open = any(
                feats.get(s, {}).get("is_stale", 0.0) < 0.5
                and (instruments.get(s) or infer_instrument_spec(s)).asset_class in (AssetClass.EQUITY, AssetClass.ETF)
                for s in frame.quotes
            )
            if (
                self.swing_horizon_seconds is not None
                and self.swing_horizon_seconds > self.default_horizon_seconds * 1.5
                and live_equity_open
                and (self.decision_cycle_counter % self.swing_every_decisions == 0)
            ):
                active_sleeve = "swing"
                active_horizon_seconds = self.swing_horizon_seconds
                sleeve_mandate = (
                    f"SLEEVE_MANDATE: SWING ({round(active_horizon_seconds / 86400.0, 1)}d horizon) — "
                    "focus on LIVE equities/ETFs cross-sectional relative strength (RS20/MOMZ), post-earnings drift, "
                    "defined-risk options vol-surface trades, and multi-day sector pairs; avoid noisy short-horizon churn."
                )
            else:
                active_sleeve = "intraday"
                active_horizon_seconds = self.default_horizon_seconds
                sleeve_mandate = (
                    f"SLEEVE_MANDATE: INTRADAY ({round(active_horizon_seconds / 3600.0, 1)}h horizon) — "
                    "focus on breaking authoritative catalysts, short-term mean reversion, cointegrated pairs, "
                    "and 24/7 perpetual funding-carry / book-imbalance setups on LIVE instruments."
                )

            candidates: list[CandidateTradePlan] = []
            if self.policy_driver is not None:
                candidates = self.policy_driver.sample_candidates(
                    num_candidates=self.num_shadow_candidates,
                    compressed_state=comp_state,
                    engine=self.engine,
                    quotes=frame.quotes,
                    instruments=instruments,
                    default_horizon_seconds=active_horizon_seconds,
                    reject_stale_quotes=True,
                    open_theses=self.open_theses,
                    risk_scale=float(risk_audit["risk_scale"]),
                    pair_correlations=risk_audit["pair_correlations"],
                    auto_vol_brackets=True,
                    sleeve_mandate=sleeve_mandate,
                )
            elif self.fallback_proposer is not None:
                candidates = self.fallback_proposer(
                    frame=frame,
                    features=feats,
                    news_events=news_items,
                    instruments=instruments,
                    engine=self.engine,
                    horizon_seconds=active_horizon_seconds,
                )
            if candidates:
                eff_regime = (
                    frame.regime_label
                    if frame.regime_label and frame.regime_label not in ("unknown", "live")
                    else self.compressor.infer_regime_from_features(feats, benchmark_symbol=self.benchmark_symbol)
                )
                opened_group_id, opened_decs = self.shadows.open_shadow_group(
                    base_engine=self.engine,
                    candidates=candidates,
                    policy_version=self.policy_version,
                    regime_tag=eff_regime,
                    compressed_state_ref=comp_state.to_dict(),
                    include_hold_anchor=True,
                )
                self.telemetry.groups_opened += 1
                self.telemetry.active_trade_decisions += sum(1 for c in candidates if not c.is_hold)
                self.telemetry.hold_decisions += sum(1 for c in candidates if c.is_hold)
                self.telemetry.exact_rl_captures += sum(
                    1
                    for d in opened_decs
                    if d.sampling_logprobs
                    or any(
                        isinstance(t, Mapping)
                        and isinstance(t.get("rl_capture"), Mapping)
                        and bool((t.get("rl_capture") or {}).get("prompt_ids"))
                        for t in d.trajectory
                    )
                )
                # Execute primary candidate (candidate 0) on the guarded live paper engine (orders + brackets + strategies)
                primary_plan = candidates[0]
                if not primary_plan.is_hold:
                    def _record_open_thesis(sym_name: str, filled_order: Order) -> None:
                        pos_now = self.engine.positions.get(sym_name)
                        if pos_now is None or abs(pos_now.qty) <= 1e-12:
                            self.open_theses.pop(sym_name, None)
                            return
                        if filled_order.filled_qty > 0.0:
                            self.open_theses[sym_name] = {
                                "entry_ts": frame.timestamp,
                                "horizon_seconds": float(primary_plan.horizon_seconds),
                                "settle_ts": frame.timestamp + float(primary_plan.horizon_seconds),
                                "sleeve": active_sleeve,
                                "strategy_tag": primary_plan.strategy_tag,
                                "thesis": primary_plan.thesis[:240],
                                "entry_price": float(filled_order.avg_fill_price or pos_now.avg_cost),
                            }

                    for idx_o, o in enumerate(primary_plan.orders):
                        cid = f"{opened_group_id}_p_{idx_o}"
                        res_o = self.guard.submit_idempotent(o, client_order_id=cid, wall_now_ts=frame.timestamp)
                        _record_open_thesis(o.symbol, res_o)
                        b_rec = self._route_order_to_broker(
                            res_o,
                            client_order_id=cid,
                            now_ts=frame.timestamp,
                            instruments=instruments,
                        )
                        if b_rec is not None:
                            broker_submissions.append(b_rec)
                    for idx_b, brk in enumerate(primary_plan.bracket_specs):
                        cid = f"{opened_group_id}_pb_{idx_b}"
                        res_entry, _, _ = self._submit_guarded_bracket(
                            brk,
                            client_order_id=cid,
                            wall_now_ts=frame.timestamp,
                        )
                        _record_open_thesis(brk.symbol, res_entry)
                        b_rec = self._route_order_to_broker(
                            res_entry,
                            client_order_id=cid,
                            now_ts=frame.timestamp,
                            instruments=instruments,
                            bracket_spec=brk,
                        )
                        if b_rec is not None:
                            broker_submissions.append(b_rec)
                    for idx_s, strat in enumerate(primary_plan.strategies):
                        leg_orders = self.engine.submit_multi_leg_strategy(strat)
                        for idx_l, lo in enumerate(leg_orders):
                            _record_open_thesis(lo.symbol, lo)
                            cid = f"{opened_group_id}_ps_{idx_s}_{idx_l}"
                            b_rec = self._route_order_to_broker(
                                lo,
                                client_order_id=cid,
                                now_ts=frame.timestamp,
                                instruments=instruments,
                            )
                            if b_rec is not None:
                                broker_submissions.append(b_rec)

        # 6. Crash-safe SQLite WAL checkpoint of primary + all active shadows + exact shadow paths
        self.store.save_engine(self.engine, role="primary")
        active_shadow_ids = set(self.shadows._shadows.keys())
        for sh in self.shadows._shadows.values():
            self.store.save_engine(sh, role="shadow")
        self.store.put_kv(
            "shadow_equity_paths",
            {pid: self.shadows._equity_paths[pid] for pid in active_shadow_ids if pid in self.shadows._equity_paths},
            ts=frame.timestamp,
        )
        self.store.put_kv(
            "shadow_benchmark_paths",
            {pid: self.shadows._benchmark_paths[pid] for pid in active_shadow_ids if pid in self.shadows._benchmark_paths},
            ts=frame.timestamp,
        )
        self.store.put_kv(
            "shadow_timestamps",
            {pid: self.shadows._timestamps[pid] for pid in active_shadow_ids if pid in self.shadows._timestamps},
            ts=frame.timestamp,
        )
        self.store.put_kv(
            "shadow_gross_paths",
            {pid: self.shadows._gross_paths[pid] for pid in active_shadow_ids if pid in self.shadows._gross_paths},
            ts=frame.timestamp,
        )
        self.store.put_kv(
            "shadow_net_paths",
            {pid: self.shadows._net_paths[pid] for pid in active_shadow_ids if pid in self.shadows._net_paths},
            ts=frame.timestamp,
        )
        self.store.put_kv("policy_version", self.policy_version, ts=frame.timestamp)
        self.store.put_kv("settlement_batch_counter", self.settlement_batch_counter, ts=frame.timestamp)
        self.store.put_kv("rl_step", self.step_counter, ts=frame.timestamp)
        self.store.put_kv("decision_cycle_counter", self.decision_cycle_counter, ts=frame.timestamp)
        self.store.put_kv("open_theses", self.open_theses, ts=frame.timestamp)
        self.store.put_kv("reflected_cluster_keys", sorted(self.reflected_cluster_keys), ts=frame.timestamp)

        self.telemetry.ticks_completed += 1
        self.telemetry.last_tick_ts = frame.timestamp
        self.telemetry.last_equity = self.engine.equity()
        self.telemetry.kill_switch_active = self.engine.kill_switch_active
        self.telemetry.lattice_writes = self.compressor.total_lattice_writes
        self.telemetry.lattice_hits = self.compressor.total_lattice_hits
        if self.policy_driver is not None:
            self.telemetry.parse_failures = self.policy_driver.parse_failures
            self.telemetry.transport_failures = self.policy_driver.transport_failures

        return {
            "timestamp": frame.timestamp,
            "equity": self.engine.equity(),
            "opened_group_id": opened_group_id,
            "active_sleeve": active_sleeve,
            "active_horizon_seconds": active_horizon_seconds,
            "newly_settled": len(newly_settled),
            "pending_horizons": len(self.ledger.pending()),
            "lattice_hits": len(comp_state.lattice_hits),
            "sft_rows": len(sft_rows),
            "reconciliation_halted": self.guard.reconciliation_halted,
            "broker_submissions": broker_submissions,
            "horizon_unwinds": horizon_unwinds,
            "risk_scale": risk_audit["risk_scale"],
            "reflection": reflection_report,
            "slippage_audit": self.slippage_auditor.summary(),
        }

    def request_stop(self) -> None:
        self._stop_event.set()

    def run_continuous(
        self,
        *,
        orchestrator: LiveFeedOrchestrator,
        instruments_fn: Callable[[Mapping[str, MarketQuote]], Mapping[str, InstrumentSpec]] | None = None,
        broker_snapshot_fn: Callable[[], Mapping[str, Any] | None] | None = None,
        poll_interval_seconds: float = 60.0,
        decision_every_ticks: int = 1,
        max_ticks: int | None = None,
        install_signal_handlers: bool = False,
    ) -> list[dict[str, Any]]:
        """Continuous live supervisor loop polling ``LiveFeedOrchestrator`` with archival and graceful shutdown."""
        if orchestrator.archive_catalog is None:
            orchestrator.archive_catalog = self.archive_catalog
        if install_signal_handlers and threading.current_thread() is threading.main_thread():
            def _handle_sig(_signum: int, _frame: Any) -> None:
                self.request_stop()
            signal.signal(signal.SIGINT, _handle_sig)
            signal.signal(signal.SIGTERM, _handle_sig)

        reports: list[dict[str, Any]] = []
        tick = 0
        while not self._stop_event.is_set():
            if max_ticks is not None and tick >= int(max_ticks):
                break
            frame, diag = orchestrator.poll_frame()
            if frame.quotes:
                insts = (
                    instruments_fn(frame.quotes)
                    if instruments_fn is not None
                    else {s: InstrumentSpec.equity(s) for s in frame.quotes}
                )
                bsnap = broker_snapshot_fn() if broker_snapshot_fn is not None else None
                degraded = diag["feed_health"]["degraded_feeds"]
                quote_source_names = {name for name, _ in getattr(orchestrator, "_quote_sources", ())}
                degraded_quote_feeds = [f for f in degraded if f in quote_source_names]
                cat_line = orchestrator.calendar.format_anchor_line(now_ts=frame.timestamp)
                rep = self.process_tick(
                    frame=frame,
                    instruments=insts,
                    broker_snapshot=bsnap,
                    open_new_group=(tick % max(1, int(decision_every_ticks)) == 0) and not degraded_quote_feeds,
                    upcoming_catalysts_line=cat_line,
                    degraded_feeds=degraded,
                    microstructure_line=diag.get("microstructure_summary") or None,
                )
                rep["feed_diagnostics"] = diag
                reports.append(rep)
            tick += 1
            if max_ticks is not None and tick >= int(max_ticks):
                break
            if poll_interval_seconds > 0.0:
                self._stop_event.wait(timeout=float(poll_interval_seconds))
        return reports
