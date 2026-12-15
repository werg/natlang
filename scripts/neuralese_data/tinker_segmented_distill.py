#!/usr/bin/env python3
"""Trace audit CLI and masked training helpers for segmented distillation.

Sampling is supplied by the caller. The CLI only audits recorded traces.

Implements ``plans/AI_AS_FUNCTION_COEVOLUTION_PLAN.md`` §5:
  1. **History & repair-turn hygiene (``extract_segments_from_trajectory``):**
     Splits verified winning multi-turn trajectories (including repaired episodes) into independent
     single-turn segments ``(h_t, a_t*)``. Strips frontier ``<think>`` / ``reasoning_content`` from
     ``h_t`` so training conditions strictly on observable history, preserves failed edits and
     diagnostics inside ``h_t``, and masks out earlier broken edit turns from the supervised
     action-NLL target so the controller learns how to *recover* rather than how to break syntax.
  2. **On-policy thought sampling & dense teacher-likelihood reward (E-step):**
     Accepts ``K = 4..8`` on-policy thoughts ``r_t^(k)`` from Inkling-2-Mini given ``h_t`` and scores
     each thought by Inkling's mean per-token log-likelihood of generating the fixed teacher action
     ``a_t*`` immediately after ``r_t^(k)`` via Tinker ``compute_logprobs``, minus excess-length and
     n-gram anti-echo overlap penalties.
  3. **Automatic leverage filtering:**
     Drops trivial actions (``|a_t*| < min_action_tokens``) and low-sensitivity groups where
     ``max_k R_k - min_k R_k < min_spread``.
  4. **Exact Two-Pass Masked Tinker M-step:**
     - Pass 1 (``loss_fn="gspo"``): group-normalized advantages with nonzero loss weights ONLY on
       ``<think>`` tokens (``0.0`` on ``h_t`` and ``a_t*``).
     - Pass 2 (``loss_fn="cross_entropy"``): masked supervised NLL ONLY on ``a_t*`` tokens (``0.0``
       on ``h_t`` and ``<think>``), conditioned on top-1/top-2 highest-reward sampled thoughts,
       scaled by ``w_act`` (``0.25..0.5``), before a single ``optim_step``.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
import math
from pathlib import Path
import re
import sys
from typing import Any, Mapping, Sequence


HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO), str(HERE)):
    if _p not in sys.path:
        sys.path.insert(0, _p)


_THINK_TAG_RE = re.compile(r'<think>.*?(?:</think>|$)', re.DOTALL | re.IGNORECASE)
_BROKEN_TURN_PATTERNS = (
    'syntax error',
    'type error',
    'compile-error',
    '"ok": false',
    '"ok":false',
    'no-such-path',
    'rejected',
)


@dataclass(frozen=True)
class SegmentedTurn:
    """One sanitized training segment ``(h_t, a_t*)`` extracted from a winning multi-turn trace."""

    episode_id: str
    workflow_id: str
    turn_index: int
    history_messages: tuple[dict[str, Any], ...]
    tools: tuple[dict[str, Any], ...]
    teacher_action: dict[str, Any]
    include_action_nll: bool
    is_repair_turn: bool
    episode_val_score: float


@dataclass(frozen=True)
class ScoredThought:
    thought_tokens: tuple[int, ...]
    thought_logprobs: tuple[float, ...]
    thought_text: str
    mean_action_logprob: float
    echo_overlap: float
    excess_len_penalty: float
    reward: float


def strip_reasoning_from_message(msg: Mapping[str, Any]) -> dict[str, Any]:
    """Strip frontier reasoning/think blocks so ``h_t`` contains strictly observable history."""
    out = dict(msg)
    if out.get('role') != 'assistant':
        return out
    out.pop('broken_edit_turn', None)
    out.pop('reasoning_content', None)
    out.pop('reasoning', None)
    out.pop('thinking', None)
    content = out.get('content')
    if isinstance(content, list):
        out['content'] = [
            {**block, 'text': _THINK_TAG_RE.sub('', block['text'])}
            if isinstance(block, Mapping) and isinstance(block.get('text'), str) else block
            for block in content
            if not isinstance(block, Mapping) or block.get('type') not in ('thinking', 'reasoning', 'redacted_thinking')
        ]
    if isinstance(content, str):
        cleaned = _THINK_TAG_RE.sub('', content)
        out['content'] = cleaned if cleaned else (None if out.get('tool_calls') else '')
    return out


def _turn_triggered_syntax_or_check_error(tool_results_after_turn: Sequence[Mapping[str, Any]]) -> bool:
    for msg in tool_results_after_turn:
        text = str(msg.get('content') or '').lower()
        try:
            result = json.loads(text)
        except ValueError:
            result = None
        if isinstance(result, dict) and isinstance(result.get('ok'), bool):
            if not result['ok']:
                return True
            continue
        if re.search(r'\bts[0-9]{4}\b', text) or any(pat in text for pat in _BROKEN_TURN_PATTERNS):
            return True
    return False


def extract_segments_from_trajectory(
    episode: Mapping[str, Any],
    *,
    min_val_score: float = 0.0,
) -> list[SegmentedTurn]:
    """Split a verified winning trajectory into sanitized ``(h_t, a_t*)`` segments with repair hygiene.

    - Strips frontier reasoning from all messages in ``h_t``.
    - Keeps failed edits and diagnostics in ``h_t`` as context for subsequent turns.
    - Marks broken edit turns (whose immediate tool output reports a compile/edit rejection)
      with ``include_action_nll=False`` while marking subsequent recovery turns ``is_repair_turn=True``.
    """
    recorded = episode.get('schema') == 'natlang.rollout/1'
    if episode.get('timed_out') or episode.get('passed') is False or (recorded and episode.get('passed') is not True):
        return []
    score = episode.get('episode_val_score', episode.get('val_score', episode.get('reward')))
    if score is None:
        return []
    val_score = float(score)
    if not math.isfinite(val_score) or val_score < float(min_val_score):
        return []
    messages = list(episode.get('messages') or ())
    tools = tuple(dict(t) for t in (episode.get('tools') or ()))
    episode_id = str(episode.get('episode_id') or episode.get('id') or 'ep')
    workflow_id = str(episode.get('workflow_id') or episode.get('task_id') or 'workflow')

    if recorded:
        # Recorder snapshots contain the prompt and one target. Concatenating prompts
        # would duplicate history and leak child observations into the parent.
        turns = [t for t in episode['turns'] if t.get('invocation_role', 'root') == 'root'
                 and t.get('actor_role') != 'worker' and not t.get('is_decision_score')]
        segments = []
        repair = False
        for index, turn in enumerate(turns):
            if turn.get('truncated'):
                continue
            target = turn['target']
            ids = {c['id'] for c in target.get('tool_calls') or () if c.get('id')}
            replies = [m for m in turns[index+1]['messages'] if m.get('role') == 'tool'
                       and m.get('tool_call_id') in ids] if index+1 < len(turns) else []
            broken = bool(target.get('broken_edit_turn') or _turn_triggered_syntax_or_check_error(replies))
            segments.append(SegmentedTurn(
                str((episode.get('metadata') or {}).get('episode_key') or episode_id), workflow_id, index,
                tuple(strip_reasoning_from_message(m) for m in turn['messages']),
                tuple(dict(t) for t in turn.get('tools') or ()), strip_reasoning_from_message(target),
                not broken, repair and not broken, val_score,
            ))
            repair = broken
        return segments

    segments: list[SegmentedTurn] = []
    prior_had_error = False
    turn_idx = 0
    for idx, raw_msg in enumerate(messages):
        if str(raw_msg.get('role') or '') != 'assistant':
            continue
        history = tuple(strip_reasoning_from_message(m) for m in messages[:idx])
        action = strip_reasoning_from_message(raw_msg)
        # Collect immediate tool responses before the next assistant turn.
        following_tools: list[Mapping[str, Any]] = []
        for nxt in messages[idx + 1:]:
            if str(nxt.get('role') or '') == 'assistant':
                break
            if str(nxt.get('role') or '') == 'tool':
                following_tools.append(nxt)
        caused_error = _turn_triggered_syntax_or_check_error(following_tools)
        # Mask out broken edit turns from action-NLL while keeping them in subsequent h_t!
        explicit_broken = bool(raw_msg.get('broken_edit_turn', False)) or caused_error
        segments.append(
            SegmentedTurn(
                episode_id=episode_id,
                workflow_id=workflow_id,
                turn_index=turn_idx,
                history_messages=history,
                tools=tools,
                teacher_action=action,
                include_action_nll=not explicit_broken,
                is_repair_turn=prior_had_error and (not explicit_broken),
                episode_val_score=val_score,
            )
        )
        prior_had_error = explicit_broken
        turn_idx += 1
    return segments


def ngram_echo_overlap(thought_text: str, action_text: str, *, n: int = 4) -> float:
    """Fraction of action n-grams verbatim-echoed inside ``<think>`` (catches copy-paste reward hacking)."""
    t_toks = re.findall(r'\w+|[^\w\s]', str(thought_text or '').lower())
    a_toks = re.findall(r'\w+|[^\w\s]', str(action_text or '').lower())
    if len(a_toks) < n or len(t_toks) < n:
        return 0.0
    t_grams = {tuple(t_toks[i:i + n]) for i in range(len(t_toks) - n + 1)}
    a_grams = [tuple(a_toks[i:i + n]) for i in range(len(a_toks) - n + 1)]
    if not a_grams:
        return 0.0
    hits = sum(1 for g in a_grams if g in t_grams)
    return float(hits / len(a_grams))


def score_sampled_thought(
    *,
    thought_tokens: Sequence[int],
    thought_logprobs: Sequence[float],
    thought_text: str,
    action_token_logprobs: Sequence[float],
    action_text: str,
    max_thought_tokens: int = 768,
    lambda_len: float = 0.002,
    lambda_echo: float = 1.5,
) -> ScoredThought:
    """Compute dense teacher-likelihood reward minus length and anti-echo penalties."""
    if not thought_tokens or len(thought_tokens) != len(thought_logprobs):
        raise ValueError('Require one sampling log probability per thought token')
    if not action_token_logprobs or not all(math.isfinite(x) for x in (*thought_logprobs, *action_token_logprobs)):
        raise ValueError('Require finite thought and action log probabilities')
    mean_lp = sum(action_token_logprobs) / len(action_token_logprobs)
    excess = max(0, len(thought_tokens) - int(max_thought_tokens))
    len_pen = float(lambda_len) * float(excess)
    echo = ngram_echo_overlap(thought_text, action_text, n=4)
    reward = float(mean_lp - len_pen - float(lambda_echo) * echo)
    return ScoredThought(
        thought_tokens=tuple(int(t) for t in thought_tokens),
        thought_logprobs=tuple(float(lp) for lp in thought_logprobs),
        thought_text=str(thought_text),
        mean_action_logprob=float(mean_lp),
        echo_overlap=float(echo),
        excess_len_penalty=float(len_pen),
        reward=reward,
    )


def filter_and_normalize_thought_group(
    scored: Sequence[ScoredThought],
    *,
    action_token_count: int,
    min_action_tokens: int = 8,
    min_spread: float = 0.03,
) -> tuple[list[float], bool]:
    """Filter trivial actions and low-sensitivity groups; return ``(group_advantages, kept)``."""
    if int(action_token_count) < int(min_action_tokens) or len(scored) < 2:
        return [], False
    rewards = [s.reward for s in scored]
    spread = max(rewards) - min(rewards)
    if not math.isfinite(spread) or spread < float(min_spread):
        return [], False
    mean_r = sum(rewards) / len(rewards)
    var_r = sum((r - mean_r) ** 2 for r in rewards) / len(rewards)
    std_r = math.sqrt(max(var_r, 1e-8))
    advs = [(r - mean_r) / std_r for r in rewards]
    return advs, True


def build_two_pass_masked_arrays(
    *,
    prompt_ids: Sequence[int],
    scored_thoughts: Sequence[ScoredThought],
    advantages: Sequence[float],
    action_ids: Sequence[int],
    include_action_nll: bool = True,
    top_k_em: int = 2,
    action_nll_weight: float = 0.35,
    is_repair_turn: bool = False,
    repair_boost: float = 1.25,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Build exact masked datum specifications for Tinker's two-pass M-step:
      - Pass 1 (``gspo_specs``): nonzero advantages ONLY on ``<think>`` tokens (``0.0`` on prompt & action).
      - Pass 2 (``em_nll_specs``): nonzero CE weights ONLY on ``a_t*`` tokens (``0.0`` on prompt & thought),
        conditioned on the top-``top_k_em`` highest-reward sampled thoughts (omitted for broken edits).
    """
    p_ids = [int(t) for t in prompt_ids]
    a_ids = [int(t) for t in action_ids]
    if not p_ids or len(scored_thoughts) != len(advantages):
        raise ValueError('Require a prompt and one advantage per sampled thought')
    scale = float(repair_boost) if is_repair_turn else 1.0

    gspo_specs: list[dict[str, Any]] = []
    for st, adv in zip(scored_thoughts, advantages):
        th_ids = list(st.thought_tokens)
        th_lps = list(st.thought_logprobs)
        if not th_ids or len(th_ids) != len(th_lps) or not all(math.isfinite(x) for x in (*th_lps, adv, st.reward)):
            raise ValueError('Invalid or misaligned sampled thought')
        full = p_ids + th_ids
        input_ids = full[:-1]
        target_ids = full[1:]
        n_prompt_targets = max(0, len(p_ids) - 1)
        logprobs = [0.0] * n_prompt_targets + th_lps
        adv_arr = [0.0] * n_prompt_targets + [float(adv) * scale] * len(th_ids)
        gspo_specs.append({
            'input_ids': input_ids,
            'target_ids': target_ids,
            'sampling_logprobs': logprobs,
            'sequence_ratio_mask': [0.0] * n_prompt_targets + [1.0] * len(th_ids),
            'advantages': adv_arr,
            'role': 'think_gspo',
        })

    em_nll_specs: list[dict[str, Any]] = []
    if include_action_nll and a_ids and float(action_nll_weight) > 0.0 and scored_thoughts:
        ranked = sorted(scored_thoughts, key=lambda s: s.reward, reverse=True)[:max(1, int(top_k_em))]
        per_weight = (float(action_nll_weight) * scale) / float(len(ranked))
        for st in ranked:
            th_ids = list(st.thought_tokens)
            prefix = p_ids + th_ids
            full = prefix + a_ids
            input_ids = full[:-1]
            target_ids = full[1:]
            n_zero = max(0, len(prefix) - 1)
            weights = [0.0] * n_zero + [per_weight] * len(a_ids)
            em_nll_specs.append({
                'input_ids': input_ids,
                'target_ids': target_ids,
                'weights': weights,
                'role': 'action_em_nll',
            })

    return gspo_specs, em_nll_specs


def specs_to_tinker_datums(
    gspo_specs: Sequence[Mapping[str, Any]],
    em_nll_specs: Sequence[Mapping[str, Any]],
    tinker_mod: Any,
) -> tuple[list[Any], list[Any]]:
    """Convert masked array specs into native ``tinker.Datum`` objects for two-pass ``forward_backward``."""
    gspo_datums: list[Any] = []
    for sp in gspo_specs:
        mi = tinker_mod.ModelInput.from_ints(sp['input_ids'])
        gspo_datums.append(
            tinker_mod.Datum(
                model_input=mi,
                loss_fn_inputs={
                    'target_tokens': sp['target_ids'],
                    'logprobs': sp['sampling_logprobs'],
                    'sequence_ratio_mask': sp['sequence_ratio_mask'],
                    'advantages': sp['advantages'],
                },
            )
        )
    ce_datums: list[Any] = []
    for sp in em_nll_specs:
        mi = tinker_mod.ModelInput.from_ints(sp['input_ids'])
        ce_datums.append(
            tinker_mod.Datum(
                model_input=mi,
                loss_fn_inputs={
                    'target_tokens': sp['target_ids'],
                    'weights': sp['weights'],
                },
            )
        )
    return gspo_datums, ce_datums


def run_two_pass_tinker_step(
    training_client: Any,
    gspo_datums: Sequence[Any],
    ce_datums: Sequence[Any],
    *,
    tinker_mod: Any,
    lr: float = 5e-5,
    grad_clip_norm: float = 1.0,
    rl_loss_fn: str = 'gspo',
) -> dict[str, Any]:
    """Execute Tinker's two-pass masked M-step (Pass 1 GSPO on think + Pass 2 CE on a_t*) before one optim_step."""
    metrics: dict[str, Any] = {'gspo_datums': len(gspo_datums), 'ce_datums': len(ce_datums), 'updated': False}
    if not gspo_datums and not ce_datums:
        return metrics
    futs = []
    if gspo_datums:
        futs.append(('gspo', training_client.forward_backward(list(gspo_datums), loss_fn=str(rl_loss_fn))))
    if ce_datums:
        futs.append(('ce', training_client.forward_backward(list(ce_datums), loss_fn='cross_entropy')))
    for name, fut in futs:
        res = fut.result()
        metrics[f'{name}_metrics'] = dict(getattr(res, 'metrics', None) or {})
    training_client.optim_step(
        tinker_mod.AdamParams(learning_rate=float(lr), grad_clip_norm=float(grad_clip_norm))
    ).result()
    metrics['updated'] = True
    return metrics


def load_segments_from_jsonl(path: Path, *, min_val_score: float = 0.0) -> list[SegmentedTurn]:
    segments: list[SegmentedTurn] = []
    with path.open('r', encoding='utf-8') as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            segments.extend(extract_segments_from_trajectory(json.loads(line), min_val_score=min_val_score))
    return segments


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Stage 2 segmented teacher-likelihood warmup RL on Tinker.')
    parser.add_argument('--traces', type=Path, required=True, help='JSONL of winning multi-turn teacher traces')
    parser.add_argument('--min-val-score', type=float, default=0.5, help='Minimum episode val score to admit')
    parser.add_argument('--dry-run-audit', action='store_true', help='Audit extracted segments & repair masks without calling Tinker')
    args = parser.parse_args(argv)

    if not args.dry_run_audit:
        parser.error('This command only audits traces. Pass --dry-run-audit to inspect them.')
    segs = load_segments_from_jsonl(args.traces, min_val_score=args.min_val_score)
    summary = {
        'segments_total': len(segs),
        'action_nll_included': sum(1 for s in segs if s.include_action_nll),
        'broken_edits_masked': sum(1 for s in segs if not s.include_action_nll),
        'repair_turns': sum(1 for s in segs if s.is_repair_turn),
    }
    print(json.dumps(summary, indent=2, sort_keys=True))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
