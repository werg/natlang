"""JOLT+ self-teaching (TRAINING_INSIGHTS_20261028.md section 7): one policy as privileged teacher and as student.

Privileged blocks, custody and graph edits are the shared mechanism of ``rl/privileged_context.py`` and
``rl/privileged_scoring.py``; this module binds them into the whole-graph RL objective. Every admitted episode is
scored in ONE packed graph forward holding two views of the whole actual graph:

* the sampled view, exactly as the actor executed it (all producer/consumer turns, imports at their recorded
  positions, gradients through the real dependencies), and
* its twin: ``teacher_form(replay, blocks)`` for a student episode, ``student_form(replay, blocks)`` for a teacher
  attempt (blocks inserted/removed per invocation at their declared place; producer spans, import boundaries and
  spans rebased by the shared graph edit). The twin is a stop-gradient target, so its rows equal ``teacher_scores``
  of the same edited replay while sharing the student's forward batch.

Per sampled position of a role-r episode, with p the sampled view and p~ the twin under the actor's exact
temperature/mask law:

    loss_t = -A_r U_t(score-centered/1)  +  beta_r KL(p || sg[p~])

Student episodes: KL(pi(.|s) || sg pi(.|s,c)) is J_OPSD and A_S is the return minus the student group mean (the
JOLT+ outcome term). Teacher attempts (sampled with the blocks): A_T is the teacher group's centered return and
KL(pi(.|s,c) || sg pi(.|s)) keeps the guidance within the student's reach. The KL uses logit differences
(``reverse_kl``). A custody refusal or an unsupported graph (semantic codec) gives a student episode no privileged
term; it still trains on its outcome term and the refusal is recorded in the objective and metrics.
"""
from __future__ import annotations

import json
import re
import math
from pathlib import Path

import torch

JOLT_SCHEMA = 'jolt-plus/1'
PRIVILEGED_SUFFIX = {'student': '#privileged', 'teacher': '#unprivileged'}
# beta_S = 1: the dense reverse KL per token (typically 0.05-1 nat) and the std-scale outcome term enter at
# comparable magnitude. beta_T = 0.5: the reward-consistent teacher target pi_S exp(A/beta_T) tilts the
# student's policy by at most about e^2 for |A| <= 1, keeping teacher guidance followable. Development
# measurements tune both; they are recipe parameters.
# student_kl: the direction of the student episodes' twin term. 'forward' (default since 2026-11-20) is
# KL(sg pi(.|s,c) || pi(.|s)): its logit gradient p - p~ vanishes only where student and twin agree, while the reverse
# KL's gradient is weighted by the student's own probability and can vanish far from the twin, so it is slow to raise
# tokens the student finds unlikely, i.e. to take up what only the privileged context knows (Strauss, Fowl & Razin,
# arXiv 2611.23397, Prop. 2 / Thm. 2; DECISIONS 2026-11-20). 'reverse' (J_OPSD as first written) opts out. Teacher
# attempts keep KL(pi(.|s,c) || sg pi(.|s)): that term keeps guidance within the student's reach, a mode-seeking
# constraint by design.
DEFAULT_JOLT = {'schema': JOLT_SCHEMA, 'beta_s': 1.0, 'beta_t': 0.5, 'student_kl': 'forward',
                'outcome': {'schema': 'score-centered/1', 'k': 128, 'importance': 'tis', 'eps': 1e-6}}
STUDENT_KL = ('forward', 'reverse')
MAX_FEEDBACK_ATTEMPTS = 3
MAX_FEEDBACK_CHARS = 800


def jolt_declaration(value):
    """Canonical JOLT+ declaration or None when ``value`` is not a JOLT+ declaration."""
    if isinstance(value, str):
        value = json.loads(value)
    if not isinstance(value, dict) or value.get('schema') != JOLT_SCHEMA:
        return None
    if set(value) - set(DEFAULT_JOLT):
        raise ValueError('jolt-plus/1 accepts only beta_s, beta_t, student_kl and outcome')
    from .policy_math import policy_loss_declaration
    result = {**DEFAULT_JOLT, **value}
    outcome = policy_loss_declaration(result['outcome'])
    if outcome is None or outcome['schema'] != 'score-centered/1':
        raise ValueError('jolt-plus/1 outcome terms use the score-centered/1 estimator')
    result['outcome'] = outcome
    if result['student_kl'] not in STUDENT_KL:
        raise ValueError(f'jolt-plus/1 student_kl is one of {STUDENT_KL}')
    for name in ('beta_s', 'beta_t'):
        if type(result[name]) not in (int, float) or not math.isfinite(result[name]) or result[name] < 0:
            raise ValueError(f'jolt-plus/1 {name} must be a finite nonnegative number')
        result[name] = float(result[name])
    return result


class _ReverseKL(torch.autograd.Function):
    """KL(p || sg q) from logits, gradient g = p (delta - E_p delta) with delta from logit differences.

    delta_v = (z_v - z~_v) - (lse z - lse z~) is formed from the logits themselves rather than by subtracting two
    rounded log-probabilities, which matters near agreement (the self-teacher is the same model with extra
    context). Masked tokens (-inf in both laws) contribute nothing. Single switch point for the shared
    stable-softmax module.
    """
    @staticmethod
    def forward(ctx, logits, twin_logits):
        z, t = logits.float(), twin_logits.float()
        finite = torch.isfinite(z)
        if bool((finite != torch.isfinite(t)).any()):
            raise ValueError('JOLT+ twin and sampled view must share the exact token mask')
        lse = torch.logsumexp(z, -1, keepdim=True)
        p = torch.where(finite, (z - lse).exp(), torch.zeros_like(z))
        difference = torch.where(finite, z - t, torch.zeros_like(z))
        # lse(t) - lse(z) = log E_p exp(-(z - t)), evaluated as log1p(E_p expm1(-(z - t))) so that near agreement
        # the first-order terms cancel analytically instead of between two rounded log-normalizers. That form is
        # only accurate while E_p expm1(-(z - t)) is small: far from agreement expm1 overflows (an underflowed p
        # times inf), and a peaked p on a token the twin rates 16 lower drives the sum to -1 + 1e-7, which FP32
        # rounds to <= -1 so log1p gives NaN (both seen on a 56k-token LFM3 teacher twin). Elsewhere the
        # log-normalizer difference is itself well conditioned and is used directly.
        mean = (p * torch.expm1(-difference.clamp(min=-20., max=20.))).sum(-1, keepdim=True)
        near = (difference.abs().amax(-1, keepdim=True) <= 20.) & (mean.abs() <= .5)
        shift = torch.where(near, torch.log1p(mean.clamp(min=-.5)), torch.logsumexp(t, -1, keepdim=True) - lse)
        delta = torch.where(finite, difference + shift, torch.zeros_like(z))
        kl = (p * delta).sum(-1)
        ctx.save_for_backward(p, delta, kl)
        return kl

    @staticmethod
    def backward(ctx, grad):
        p, delta, kl = ctx.saved_tensors
        return grad[:, None] * p * (delta - kl[:, None]), None


def reverse_kl(logits, twin_logits):
    """KL(softmax(logits) || sg softmax(twin_logits)) per row; both are temperature-scaled masked logits."""
    return _ReverseKL.apply(logits, twin_logits.detach())


class _ForwardKL(torch.autograd.Function):
    """KL(sg q || p) from logits (q the twin), gradient p - q on the logits. Masked tokens (-inf in both laws)
    contribute nothing."""
    @staticmethod
    def forward(ctx, logits, twin_logits):
        z, t = logits.float(), twin_logits.float()
        finite = torch.isfinite(z)
        if bool((finite != torch.isfinite(t)).any()):
            raise ValueError('JOLT+ twin and sampled view must share the exact token mask')
        logp, logq = torch.log_softmax(z, -1), torch.log_softmax(t, -1)
        p = torch.where(finite, logp.exp(), torch.zeros_like(z))
        q = torch.where(finite, logq.exp(), torch.zeros_like(t))
        kl = torch.where(finite & (q > 0), q * (logq - logp), torch.zeros_like(z)).sum(-1)
        ctx.save_for_backward(p, q)
        return kl

    @staticmethod
    def backward(ctx, grad):
        p, q = ctx.saved_tensors
        return grad[:, None] * (p - q), None


def forward_kl(logits, twin_logits):
    """KL(sg softmax(twin_logits) || softmax(logits)) per row; both are temperature-scaled masked logits."""
    return _ForwardKL.apply(logits, twin_logits.detach())


def twin_kl(direction):
    """The twin term's divergence: ``forward_kl`` or ``reverse_kl`` (a declaration's ``student_kl``)."""
    return forward_kl if direction == 'forward' else reverse_kl


def jolt_terms(logits, twin_logits, labels, behavior_logp, top_ids, top_logq, advantage, *, beta, outcome,
               masked, tail_q=None, kl='reverse'):
    """Per-position JOLT+ loss pieces from scaled/masked logits: (outcome -A U, the twin KL (``kl`` 'reverse':
    KL(p || sg p~); 'forward': KL(sg p~ || p)), total, details)."""
    from .policy_math import score_centered_surrogate
    kl = twin_kl(kl)(logits, twin_logits)
    if advantage != 0:
        surrogate, details = score_centered_surrogate(torch.log_softmax(logits.float(), -1), labels, behavior_logp,
            top_ids, top_logq, importance=outcome['importance'], eps=outcome['eps'], masked=masked, tail_q=tail_q)
        outcome_loss = -float(advantage) * surrogate
    else:
        outcome_loss, details = torch.zeros_like(kl), {}
    return outcome_loss, kl, outcome_loss + beta * kl, details


def attempt_feedback(rollout):
    """Runtime error/repair feedback text of one scored earlier attempt (its reward details)."""
    reward = rollout.get('reward') or {}
    parts = []
    for key in ('feedback', 'diagnosis', 'errors', 'repair', 'failure'):
        if reward.get(key):
            value = reward[key]
            parts.append(f"{key}: {value if isinstance(value, str) else json.dumps(value, sort_keys=True)}")
    return '; '.join(parts)[:MAX_FEEDBACK_CHARS]


def group_feedback(case, students, sample):
    """Attempt feedback an episode's privileged teacher sees: its group's earlier scored student attempts.

    The actor (teacher-attempt collection) and the learner (privileged twin rebuild) both use this selection, so a
    teacher attempt carries exactly the block its learner rebuilds.
    """
    feedback = []
    for row in sorted(students, key=lambda item: item['sample'] if type(item.get('sample')) is int else -1):
        if (type(row.get('sample')) is int and type(sample) is int and row['sample'] < sample
                and row.get('reward') is not None):
            text = attempt_feedback(row)
            if text:
                feedback.append({'case_id': case.get('id'), 'attempt': row['sample'], 'feedback': text})
    return feedback[-MAX_FEEDBACK_ATTEMPTS:]


def root_calls(rollout, turns):
    """The episode's root invocation ids, read from its execution graph.

    A root is an ``invocation`` node (``call:<id>``) without a ``caller`` input. Rollouts captured
    without invocation events fall back to the call that owns the first captured turn.
    """
    calls, called = set(), set()
    for event in rollout.get('execution_graph') or ():
        if not isinstance(event, dict) or event.get('kind') != 'invocation':
            continue
        node = event.get('node')
        if not isinstance(node, str) or not node.startswith('call:'):
            continue
        calls.add(node[len('call:'):])
        if any(isinstance(edge, dict) and edge.get('port') == 'caller' for edge in event.get('inputs') or ()):
            called.add(node[len('call:'):])
    roots = calls - called
    if roots:
        return roots
    if calls:
        raise ValueError('execution graph has no root invocation (every invocation has a caller)')
    return {(turns[0].get('graph_turn') or '').rsplit('#turn', 1)[0]}


def privileged_source(rollouts, *, cases, rendering, custody, fetch_text=None, teacher_trajectories=None,
                      answers='withhold'):
    """``source(rollout, replay, turns) -> ({invocation: PrivilegedBlock}, telemetry)``: the episode's verified guidance.

    The actor recorded each model turn's guidance (``privileged_context.captured_block``): the policy's own
    ``writeGuidance`` state imported after the leading system turn (teacher attempts), the same writer's state
    written but not imported (student attempts, for the OPSD twin), or the recorded text fallback (inserted for a
    teacher; for a student recorded as ``text-twin`` with its exact token ids, never sampled). The learner
    re-verifies custody, every credited fact (this world's ``case_facts`` with the group's ``group_feedback``),
    visibility to the consuming invocation (root/child from ``root_calls``), the declared rendering and that the
    in-graph writer's own prompt carried those facts. Raises ``CustodyError``/``ValueError`` when an episode has no
    verified guidance. ``fetch_text(state_id)`` reads a written state's text for the verbatim telemetry.
    """
    from ..common.custody import CustodyError
    from .privileged_context import (captured_block, case_facts, reproduces_reference,
                                     verify_captured_block, writer_saw)
    from .privileged_scoring import graph_invocations, writer_span
    students = {}
    for row in rollouts:
        if row.get('jolt_role', 'student') == 'student':
            students.setdefault((row.get('task_id'), json.dumps(row.get('group'), sort_keys=True)), []).append(row)

    def build(rollout, replay, turns):
        case = cases.get(rollout.get('task_id'))
        if case is None:
            raise CustodyError('episode has no bound training world')
        group = students.get((rollout['task_id'], json.dumps(rollout.get('group'), sort_keys=True)), [])
        receipt, facts = case_facts(case, custody=custody, answers=answers,
            teacher_trajectories=(teacher_trajectories or {}).get(rollout['task_id'], ()),
            attempt_feedback=group_feedback(case, group, rollout.get('sample')))
        descriptors = {item['name']: item for item in graph_invocations(replay, turns, root_calls=root_calls(rollout, turns))}
        by_turn = {turn.get('graph_turn'): turn for turn in turns}
        text_owner = {write['node']: turn['graph_turn'] for turn in turns for write in turn.get('text_result_writes',[])}
        blocks, telemetry = {}, {'blocks': 0, 'writer_blocks': 0, 'text_fallbacks': 0, 'verbatim_reference': 0,
                                 'fallback_reasons': []}
        for name, turn in by_turn.items():
            block = captured_block(turn)
            if block is None:
                continue
            nodes = (replay.turn_nodes or {}).get(name, [name])
            descriptor = descriptors[nodes[0]]
            invocation = {'name': name.rsplit('#turn', 1)[0], 'role': descriptor['role'], 'text': descriptor['text']}
            used = verify_captured_block(block, rendering, custody_receipt=receipt, facts=facts, invocation=invocation)
            telemetry['blocks'] += 1
            if block.receipt['mode'] in ('text', 'text-twin'):
                telemetry['text_fallbacks'] += 1
                telemetry['fallback_reasons'].append(block.receipt['fallback'])
            elif block.state_id is not None:
                writer, _, _ = writer_span(replay, block)
                writer = text_owner.get(writer, writer)
                writer_saw(used, '\n'.join(message['content'] for message in by_turn[writer].get('messages') or []
                                          if isinstance(message.get('content'), str)))
                telemetry['writer_blocks'] += 1
                if fetch_text is not None and reproduces_reference(fetch_text(block.state_id), used):
                    telemetry['verbatim_reference'] += 1
            from dataclasses import replace
            for node in nodes:
                if node in {write['node'] for write in turn.get('text_result_writes',[])}:
                    continue
                blocks[node] = replace(block, invocation=node)
        if not blocks:
            raise CustodyError('the actor recorded no guidance for this episode')
        return blocks, telemetry
    build.rendering = rendering
    return build


def actor_sources(row):
    """Map graph nodes to the captured invocation whose actor they execute."""
    sources = {name: name for name in row['invocation_actors']['invocations']}
    for decision in row.get('decision_actions') or ():
        turn = decision['turn']
        sources.pop(turn)
        for option in (*decision['option_nodes'], *(n for alts in decision.get('alternative_nodes') or () for n in alts)):
            sources[option] = turn
    for twin, source in twin_sources(row).items():
        sources[twin] = sources[source]
    return sources


def twin_sources(row):
    """{twin invocation: the sampled invocation it mirrors} of one admitted objective row ({} without a twin).

    A twin runs the actor of its sampled invocation: per-invocation coefficient actors (tuning stacks) declare the
    same adapters for both, and the twin is a stop-gradient target, never a separately sampled actor.
    """
    info = row.get('jolt') or {}
    suffix = PRIVILEGED_SUFFIX.get(info.get('role'))
    result = {}
    for name in info.get('twin_turns') or ():
        if suffix is None or not name.endswith(suffix) or not name[:-len(suffix)]:
            raise ValueError('JOLT+ twin turn does not name its sampled invocation')
        result[name] = name[:-len(suffix)]
    return result


def _renamed(invocations, suffix):
    """The same invocations under twin names; imports from twinned invocations follow their twins."""
    from dataclasses import replace
    names = {node.name for node in invocations}
    return [replace(node, name=node.name + suffix,
                    imports=tuple(replace(edge, source=edge.source + suffix) if edge.source in names else edge
                                  for edge in node.imports))
            for node in invocations]


def _as_insertion(block, rendering_turn):
    """A student turn's write-only guidance as the import block its OPSD twin inserts."""
    from dataclasses import replace
    tokens, offset = rendering_turn
    return replace(block, token_ids=tuple(tokens), import_offset=offset)


def check_episode_guidance(rollout, turns):
    """The episode's JOLT+ role after the model-free integrity checks of its recorded guidance modes.

    Integrity, not custody: a failure here is never turned into a refusal. Also used by the RL runtime-switch
    preflight to check a collected round against a learner before that learner is launched."""
    role = rollout.get('jolt_role', 'student')
    if role not in ('student', 'teacher'):
        raise ValueError('JOLT+ episode role must be student or teacher')
    flagged = policy_turns(turns)
    for turn in turns:
        capture = turn.get('sampling') or {}
        sampled = any(segment.get('privileged') for segment in capture.get('prompt') or [])
        mode = (capture.get('privileged') or {}).get('mode')
        if role == 'student' and (sampled or mode not in (None, 'write-only', 'text-twin')):
            raise ValueError('a student episode was sampled with guidance; mark it as a teacher attempt')
        if (sampled or mode is not None) and turn.get('graph_turn') in flagged:
            raise ValueError('a guidance policy turn carries guidance itself')
    return role


def add_privileged_twin(replay, rollout, graph, source, *, turns, beta=None):
    """Append the episode's whole-graph twin to ``graph``; bind every sampled action to its twin query.

    Returns (actions, the row's JOLT+ record). The in-run guidance policy's turns (``selectGuidanceFacts`` and the
    ``writeGuidance`` producer) stay in the sampled view, are imported by name from the twin and have no twin.

    * Teacher attempt: the twin is ``student_form`` (guidance turns and their imports removed). The policy turns
      keep the teacher outcome term (whole-graph RL through the producer/consumer import) with no KL twin.
    * Student episode: the twin is ``teacher_form`` with the writer's write-only state imported at the declared
      place, or the recorded ``text-twin`` turn inserted there (OPSD target, stop-gradient). The policy turns
      carry no student loss (they do not affect the student's outcome): they are removed from the actions and
      their target weights.

    A student episode without verified guidance keeps its plain outcome term; the record names the refusal.
    ``beta``: the role's KL coefficient. A student under beta 0 gets no twin at all (it would carry no term but
    double the episode's forward tokens); its record names that reason the way a refusal is named.
    """
    from ..model.native_graph_plan import compile_graph, invocation_dict
    from ..common.custody import CustodyError
    from .privileged_scoring import student_form, teacher_form, writer_span
    role = check_episode_guidance(rollout, turns)
    flagged = policy_turns(turns)
    if role == 'student' and beta == 0:
        return _without(replay, graph, flagged), {'role': role, 'privileged': None,
            'refusal': 'student KL coefficient beta_s is 0: no twin', 'policy_turns': sorted(flagged)}
    text_owner = {write['node']: turn['graph_turn'] for turn in turns for write in turn.get('text_result_writes',[])}
    flagged_graph = flagged | {node for node, owner in text_owner.items() if owner in flagged}
    try:
        if source is None:
            raise CustodyError('no privileged source is available to this learner')
        blocks, telemetry = source(rollout, replay, turns)
        modes = {block.receipt['mode'] for block in blocks.values()}
        if role == 'teacher':
            if modes & {'write-only', 'text-twin'}:
                raise ValueError('a teacher attempt imports its guidance; recorded guidance belongs to students')
            blocks = {name: block for name, block in blocks.items() if block.token_ids}
            if not blocks:
                raise CustodyError('no guidance entered any invocation of this teacher attempt')
            twin = student_form(replay, blocks)

        else:
            turn = source.rendering.state_turn()
            blocks = {name: _as_insertion(block, turn) if block.receipt['mode'] == 'write-only' else block
                      for name, block in blocks.items()}
            blocks = {name: block for name, block in blocks.items() if block.token_ids}
            if not blocks:
                raise CustodyError('no recorded guidance fits any invocation of this student episode')
            twin = teacher_form(replay, blocks)
        writers = {writer_span(replay, block)[0] for block in blocks.values() if block.state_id is not None}
        if not writers <= flagged_graph:
            raise ValueError('guidance was imported from a turn not recorded as the guidance policy')
    except (CustodyError, ValueError) as error:
        if role == 'teacher':
            raise ValueError('JOLT+ teacher attempt carries no verified guidance: ' + str(error)) from error
        return _without(replay, graph, flagged), {'role': role, 'privileged': None, 'refusal': str(error),
                                                  'policy_turns': sorted(flagged)}
    suffix = PRIVILEGED_SUFFIX[role]
    renamed = _renamed([node for node in twin.plan.invocations if node.name not in flagged_graph], suffix)
    used = {edge.source for node in replay.plan.invocations for edge in node.imports}
    external_sizes = {name: len(state.token_ids) for name, state in replay.external_blocks.items() if name in used}
    combined = compile_graph((*replay.plan.invocations, *renamed), external_sizes=external_sizes)
    if tuple(combined.offsets[:len(replay.plan.invocations)]) != tuple(replay.plan.offsets):
        raise ValueError('JOLT+ twin changed actual graph offsets')
    offsets = {node.name: offset for node, offset in zip(combined.invocations, combined.offsets)}
    if len(twin.actions) != len(replay.actions):
        raise ValueError('JOLT+ twin actions are not aligned with the sampled actions')
    kept = _without(replay, graph, flagged if role == 'student' else set())
    actions = []
    for action, edited in zip(replay.actions, twin.actions):
        if (edited['turn'], edited['token_id'], edited['sample']) != (action['turn'], action['token_id'],
                                                                     action['sample']):
            raise ValueError('JOLT+ twin actions are not aligned with the sampled actions')
        if action['turn'] in flagged:
            if role == 'teacher':
                actions.append(dict(action))  # outcome term only: the policy turns are the same in both views
            continue
        actions.append({**action, 'twin_query': offsets[edited['turn'] + suffix] + edited['local_query']})
    if len(actions) != len(kept):
        raise ValueError('JOLT+ twin lost a sampled action')
    # Sampled decision readouts (rl.decision_policy): each option's continuation queries in its twin option node.
    # The privileged edit lies in the shared prompt, so a continuation keeps its tokens and moves by the edit delta.
    originals = {node.name: node for node in replay.plan.invocations}
    edited = {node.name: node for node in twin.plan.invocations}
    decision_twins = []
    def twin_queries(name, option, prompt):
        before, after = originals[name], edited[name]
        delta = len(after.token_ids) - len(before.token_ids)
        continuation = before.token_ids[prompt:]
        if prompt + delta < 1 or tuple(after.token_ids[prompt + delta:]) != tuple(continuation):
            raise ValueError('JOLT+ twin edit crosses a decision option continuation')
        return [{**item, 'query': offsets[name + suffix] + item['local_query'] + delta} for item in option]

    for action in replay.decision_actions:
        per_option = [twin_queries(name, option, action['prompt_tokens'])
                      for name, option in zip(action['option_nodes'], action['options'])]
        # split-tokenization alternatives (rl.decision_policy sums them per option): their twin queries, per option
        if action.get('alternatives'):
            per_option = {'options': per_option, 'alternatives': [
                [twin_queries(name, alt, action['prompt_tokens']) for name, alt in zip(names, alts)]
                for names, alts in zip(action['alternative_nodes'], action['alternatives'])]}
        decision_twins.append(per_option)

    for node in renamed:
        value = invocation_dict(node)
        value['token_ids'] = list(node.token_ids)
        value['target_weights'] = [0.] * len(node.token_ids)
        graph['nodes'].append(value)
    return actions, {'role': role, 'twin_turns': [node.name for node in renamed], 'policy_turns': sorted(flagged),
                     'guidance': telemetry,
                     'privileged': {name: block.receipt for name, block in sorted(blocks.items())},
                     **({'decision_twin_queries': decision_twins} if decision_twins else {})}



def policy_turns(turns):
    """Graph turns the actor recorded as in-run guidance policy (``selectGuidanceFacts``/``writeGuidance`` calls)."""
    return {turn.get('graph_turn') for turn in turns if (turn.get('sampling') or {}).get('guidance_policy')}


def _without(replay, graph, writers):
    """Sampled actions minus the given policy turns' tokens (also removed from the graph's target weights)."""
    starts = dict(zip((node.name for node in replay.plan.invocations), replay.plan.offsets))
    nodes = {node['name']: node for node in graph['nodes']}
    kept = []
    for action in replay.actions:
        if action['turn'] in writers:
            nodes[action['turn']]['target_weights'][action['query'] + 1 - starts[action['turn']]] = 0.
        else:
            kept.append(action)
    return kept


def jolt_action_loss(model, hidden, actions, row, declaration, *, chunk_tokens=128, top_k=None, readout=None):
    """Per-action JOLT+ losses of one admitted episode from the single packed forward of actual + twin views."""
    from torch.utils.checkpoint import checkpoint
    from .native_replay import behavior_top_k_tensors
    from .policy_math import CENTERING_FIELDS
    if chunk_tokens < 1:
        raise ValueError('native RL loss chunks must be positive')
    info = row['jolt']
    role = info['role']
    privileged = info.get('privileged') is not None
    beta = (declaration['beta_s'] if role == 'student' else declaration['beta_t']) if privileged else 0.
    advantage = float(row['advantage'])
    if not math.isfinite(advantage):
        raise ValueError('nonfinite advantage')
    outcome = declaration['outcome']
    groups = {}
    for index, action in enumerate(actions):
        groups.setdefault((action['temperature'],
                           tuple(action['allowed_token_ids']) if action['allowed_token_ids'] is not None else None,
                           tuple(action['banned_token_ids']) if action.get('banned_token_ids') is not None else None),
                          []).append(index)
    terms = [None] * len(actions)
    sums = {'outcome': 0., 'kl': 0.}
    centered = {name: [] for name in CENTERING_FIELDS}
    def score(states, twin_states, labels, behavior, ids, logq, tail_q, temperature, allowed, banned):
        from ..common.sampling import masked_logits
        head = readout or model.logits
        logits = masked_logits(head(states), temperature, allowed=allowed, banned=banned)
        with torch.no_grad():  # the twin is a stop-gradient target; recomputed rather than stored
            twin = masked_logits(head(twin_states), temperature, allowed=allowed, banned=banned)
        outcome_loss, kl, total, details = jolt_terms(logits, twin, labels, behavior, ids, logq, advantage,
            beta=beta, outcome=outcome, masked=bool(allowed is not None or banned), tail_q=tail_q,
            kl=declaration.get('student_kl', 'reverse') if role == 'student' else 'reverse')
        # Score-centering telemetry (head-mass excess, tail mass, rho, alpha, ...), empty for a zero-advantage episode.
        centering = (torch.stack([details[name].detach().float() for name in CENTERING_FIELDS]) if details
                     else torch.zeros(len(CENTERING_FIELDS), 0, device=logits.device))
        return total, outcome_loss.detach(), kl.detach(), centering
    from ..common.native_higher_order import capture_reference_execution, active_reference_arithmetic
    if active_reference_arithmetic() is not None:
        from ..model.native_adapters import capture_native_execution
        score = capture_reference_execution(capture_native_execution(score))
    for (temperature, allowed, banned), indices in groups.items():
        for start in range(0, len(indices), chunk_tokens):
            selected = indices[start:start+chunk_tokens]
            chosen = [actions[i] for i in selected]
            device = hidden.device
            queries = torch.tensor([action['query'] for action in chosen], device=device)
            twin_queries_ = torch.tensor([action.get('twin_query', action['query']) for action in chosen], device=device)
            labels = torch.tensor([action['token_id'] for action in chosen], device=device)
            behavior = torch.tensor([action['behavior_logp'] for action in chosen], device=device, dtype=torch.float32)
            if top_k is None:
                ids, logq, tail_q = behavior_top_k_tensors(chosen, outcome['k'], device)
            else:
                rows = torch.tensor(selected)
                ids, logq, tail_q = (value[rows].to(device) for value in top_k)
            total, outcome_loss, kl, centering = checkpoint(score, hidden[queries], hidden[twin_queries_].detach(),
                labels, behavior, ids, logq, tail_q, temperature, allowed, banned, use_reentrant=False)
            if centering.shape[1]:
                for name, value in zip(CENTERING_FIELDS, centering.unbind()):
                    centered[name].append(value.cpu())
            for index, value in zip(selected, total.unbind()):
                terms[index] = value
            sums['outcome'] += float(outcome_loss.sum())
            sums['kl'] += float(kl.sum())
    return torch.stack(terms), {'role': role, 'privileged': privileged, 'positions': len(actions), 'beta': beta,
                                'guidance': info.get('guidance'),
                                'advantage': advantage,
                                'outcome_sum': sums['outcome'], 'kl_sum': sums['kl'],
                                'centering': ({name: torch.cat(values) for name, values in centered.items()}
                                              if centered['rho'] else None)}


def summarize_jolt(parts, count):
    """Per-term contributions to the batch loss (each divided by the batch's sampled-token count)."""
    result = {'positions': {'student': 0, 'teacher': 0}, 'unprivileged_episodes': 0, 'privileged_episodes': 0}
    for name in ('student_outcome', 'student_opsd', 'teacher_outcome', 'teacher_kl'):
        result[name] = 0.
    for part in parts:
        role = part['role']
        result['privileged_episodes' if part['privileged'] else 'unprivileged_episodes'] += 1
        result['positions'][role] += part['positions']
        result[role + '_outcome'] += part['outcome_sum'] / count
        result[role + ('_opsd' if role == 'student' else '_kl')] += part['beta'] * part['kl_sum'] / count
    guidance = [part['guidance'] for part in parts if part.get('guidance')]
    result['guidance'] = {key: sum(item[key] for item in guidance)
                          for key in ('blocks', 'writer_blocks', 'text_fallbacks', 'verbatim_reference')}
    result['mean_kl'] = {role: (sum(p['kl_sum'] for p in parts if p['role'] == role) / result['positions'][role]
                                if result['positions'][role] else None) for role in ('student', 'teacher')}
    return result


TEACHER_SEED_OFFSET = 900
GUIDANCE_RUN_SCHEMA = 'natlang.guidance-run/1'


def guidance_controls(base, *, role, custody_receipt, facts, selection=None, writer=None, trajectory=None, withheld=None):
    """Run-level chat controls of one JOLT+ episode: the world's custody-checked facts for the in-run guidance writer.

    The natlang runtime (``applications/guidance-writer``) filters them by visibility per invocation, selects with
    ``selectGuidanceFacts`` (``selection``: the pluggable setting, ``nl`` by default) and runs ``writeGuidance``;
    a teacher attempt imports the written state, a student attempt writes it without importing it (OPSD twin).
    ``trajectory`` (a ``TrajectoryCall``, rl/hindsight.py): the root call's guidance is a hindsight hint that
    ``writeHint`` writes from this verified run (teacher attempts only).
    ``withheld`` (``privileged_context.answer_leaves``): values no written guidance may carry; the runtime rejects a
    writeGuidance/writeHint result that contains one as the writer's tool error (guidance-writer hintCheck.ts
    ``checkGuidance``). The writer never sees them.
    """
    if role not in ('teacher', 'student'):
        raise ValueError('guidance role is teacher or student')
    if trajectory is not None and role != 'teacher':
        raise ValueError('a hindsight trajectory guides teacher attempts only')
    from .privileged_context import fact_request
    return {**base, 'x_natlang_guidance': {'schema': GUIDANCE_RUN_SCHEMA, 'role': role, 'custody': custody_receipt,
                                           'facts': [fact_request(fact) for fact in facts],
                                           **({'selection': selection} if selection is not None else {}),
                                           **({'writer': writer} if writer is not None else {}),
                                           **({'trajectory': trajectory} if trajectory is not None else {}),
                                           **({'withheld': list(withheld)} if withheld else {})}}


def _load_custody(custody):
    if custody is not None:
        return custody, None
    from ..common.custody import CustodyError, ProtectedWorlds
    try:
        return ProtectedWorlds.load(), None
    except CustodyError as error:
        return None, str(error)


def student_guidance(student_entries, *, ids, cases, config, out, custody=None, selection=None, writer=None,
                     answers='withhold'):
    """Bind each student entry to its world's guidance controls (write-only writer for the OPSD twin).

    ``ids``: the prepared packet's case ids by queue ``index``. A world refused by custody keeps the plain controls;
    its students then train on their outcome term only.
    Returns the refusal reason when custody itself is unavailable.
    """
    from pathlib import Path
    from ..common.jsonio import iter_jsonl_rows, write_json_durable
    from .privileged_context import CustodyError, case_facts
    custody, refusal = _load_custody(custody)
    if custody is None:
        return refusal
    worlds = {case.get('id'): case for _, case in iter_jsonl_rows(Path(cases))}
    base = json.loads(Path(config).read_text())
    out = Path(out)
    for entry in student_entries:
        case = worlds.get(ids[int(entry['index'])])
        if case is None:
            continue
        try:
            receipt, facts = case_facts(case, custody=custody, answers=answers)
        except CustodyError:
            continue
        if not facts:
            continue
        path = out / f"row-{entry['group']:03d}" / f"student-{entry['sample']:02d}-chat-request-config.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        write_json_durable(path, guidance_controls(base, role='student', custody_receipt=receipt, facts=facts,
                                                   selection=selection,writer=writer))
        entry['chat_request_config'] = str(path)
    return None


# Fact kinds a teacher attempt is guided by when nothing else is declared (RESTORE_MEMETIC_JOLT_HINDSIGHT_20261117.md
# section 1): procedures and evidence, never the answer. A teacher handed the expected result, file contents, effects or
# a child's value can return it without doing the work, and training that run in student form would teach the student
# to answer without the work.
ANSWER_FACT_KINDS = ('expected_result', 'expected_stop', 'expected_files', 'expected_effects', 'child_value')
TEACHER_FACT_KINDS = ('reference_solution', 'minimum_sequence', 'decisive', 'reference_failure', 'attempt_feedback',
                      'teacher_trajectory')


def teacher_fact_kinds(value=None):
    """The fact kinds a teacher is guided by: ``TEACHER_FACT_KINDS`` for None, every kind for ``all``, else the given
    kinds (each a known fact kind)."""
    from .privileged_context import FACT_KINDS
    if value is None:
        return TEACHER_FACT_KINDS
    kinds = tuple(value.split(',')) if isinstance(value, str) else tuple(value)
    if kinds == ('all',):
        return None
    unknown = sorted(set(kinds) - set(FACT_KINDS))
    if unknown or not kinds:
        raise ValueError('teacher fact kinds are among ' + ', '.join(FACT_KINDS) + (f' (unknown: {", ".join(unknown)})'
                                                                                 if unknown else ''))
    return kinds


def kept_facts(facts, kinds):
    """``facts`` of the given kinds (all when ``kinds`` is None), in their order."""
    return tuple(facts) if kinds is None else tuple(fact for fact in facts if fact.kind in kinds)


_VACUOUS_RETURN_STEP = re.compile(r'^\s*\d+\.\s*return_result\b')
_VACUOUS_MIN_SEQ_RETURN = re.compile(r'^\s*-\s*["\']?return_result["\']?\s*$')


def is_vacuous_teacher_fact(fact):
    """Whether a withheld teacher fact collapsed to a vacuous shell with no actionable procedure steps (e.g. a
    reference solution or trajectory containing only ``return_result`` after answer withholding, a ``minimum_sequence``
    of only ``return_result``, or ``The reference execution recorded 0 failures.``)."""
    text = (getattr(fact, 'text', '') or '').strip()
    if not text:
        return True
    kind = getattr(fact, 'kind', '')
    if kind in ('reference_solution', 'teacher_trajectory'):
        lines = [line.strip() for line in text.splitlines()[1:] if line.strip()]
        if lines and all(_VACUOUS_RETURN_STEP.match(line) for line in lines):
            return True
    elif kind == 'minimum_sequence':
        lines = [line.strip() for line in text.splitlines()[1:] if line.strip()]
        if lines and all(_VACUOUS_MIN_SEQ_RETURN.match(line) for line in lines):
            return True
    elif kind == 'reference_failure':
        if text == 'The reference execution recorded 0 failures.':
            return True
    return False


def actionable_teacher_facts(facts):
    """Filter out vacuous withheld-fact shells so live ``teacher_attempts`` never burn tokens hallucinating paths."""
    return tuple(fact for fact in facts if not is_vacuous_teacher_fact(fact))


def guided_advantages(students, teachers, eps=1e-6):
    """(student advantages or None, teacher advantages or None) of one group with teacher attempts.

    Students keep the plain GRPO advantage over the students alone (None without spread), so adding teachers never
    changes a student update. A teacher attempt's advantage is its reward against the students' mean (floored at 0.0
    so a failed teacher with reward <= 0 never earns positive advantage merely for avoiding a negative student penalty
    such as budget exhaustion), on the scale of the whole group's spread, and never negative: a guided success where
    the students failed is a demonstration, a guided failure is no evidence about the unguided policy. None when no
    teacher advantage is non-zero."""
    def spread(values):
        mean = sum(values) / len(values)
        return mean, math.sqrt(sum((v - mean) ** 2 for v in values) / len(values))
    student = None
    if len(students) >= 2:
        mean, std = spread(students)
        if std >= eps:
            student = [(r - mean) / (std + eps) for r in students]
    teacher = None
    if teachers and students:
        baseline = max(0., sum(students) / len(students))
        _, std = spread(list(students) + list(teachers))
        if std >= eps:
            teacher = [max(0., (r - baseline) / (std + eps)) if r > 0. else 0. for r in teachers]
            if not any(teacher):
                teacher = None
    return student, teacher


def student_form(rollout, stats=None):
    """A teacher attempt's rollout with every privileged prompt segment removed from its sampling captures: each
    consumer call as the unguided policy would have seen it (the guidance turn and any imported guidance state are the
    only segments the actor flags ``privileged``; the writer's own calls carry none and stay as sampled). The actor's
    recorded log-probabilities stay those of the guided draw, so the learner's ratio is pi(a | s) / mu(a | s, guidance).
    Returns a new row; the input is not changed."""
    import copy
    row = copy.deepcopy(rollout)
    # a reasoned decision's action reasoning (``decision_reasoning.reasoning_sampling``) is a sampled call of its own
    captures = []
    for turn in row.get('turns') or ():
        reasoned = turn.get('decision_reasoning')
        captures += [turn.get('sampling'), reasoned.get('reasoning_sampling') if isinstance(reasoned, dict) else None]
    for sampling in captures:
        if not isinstance(sampling, dict):
            continue
        prompt = sampling.get('prompt') or []
        kept = [segment for segment in prompt if not segment.get('privileged')]
        if len(kept) != len(prompt) or sampling.get('privileged') is not None:
            if stats is not None:
                stats['teacher_calls_student_form'] += 1
                stats['teacher_privileged_tokens_removed'] += sum(len(segment.get('token_ids') or ())
                                                                  for segment in prompt if segment.get('privileged'))
            sampling['prompt'] = kept
            sampling.pop('privileged', None)
    return row


def student_episode(rollout, stats=None):
    """A teacher attempt as SFT data in student form: ``student_form`` (no guidance turn in any consumer prompt) and
    without the guidance policy's own calls (``selectGuidanceFacts``/``writeGuidance``/``writeHint``, captured with
    ``guidance_policy``), whose prompts carry the privileged facts and which an unguided run of the task never makes."""
    row = student_form(rollout, stats)
    turns = row.get('turns') or []
    kept = [turn for turn in turns if not (turn.get('sampling') or {}).get('guidance_policy')]
    if stats is not None:
        stats['teacher_policy_calls_removed'] += len(turns) - len(kept)
    row['turns'] = kept
    return row


QUOTE_WORDS = 5
_WORD = re.compile(r"[A-Za-z0-9_']+")
# TypeScript type annotations in scope listings (`question: string = "..."` -> `question = "..."`) so literal
# prompt/code tokens reformatted without type annotations are recognized as already visible.
_TYPE_ANNOTATION = re.compile(r'(\b[A-Za-z_]\w*)[ \t]*:[ \t]*[A-Za-z_][\w<>\[\]| \t,{}?:]*?(?=[ \t]*=)')
# Words a consumer's own reply uses to point at guidance it was given (grpo-v4-run1: "The user says: \"Guidance for this
# call (training only)...", "The guidance mentions ..."); counted only when the visible prompt does not use them.
GUIDANCE_NAMES = re.compile(r'\b(guidance|training only|the hint|hint says|as hinted|the note says)\b', re.I)
_WRITER_POLICIES = ('writeGuidance', 'writeHint')


def _words(text):
    return [word.lower() for word in _WORD.findall(text or '')]


def _grams(text, n=QUOTE_WORDS):
    words = _words(text)
    return {tuple(words[i:i + n]) for i in range(len(words) - n + 1)}


def _writer_turn_text(turn):
    """Accepted guidance text returned by one writeGuidance/writeHint turn, or None."""
    target = turn.get('target') or {}
    calls = target.get('tool_calls') or []
    for call in calls:
        function = call.get('function') or {}
        if function.get('name') != 'return_result':
            continue
        try:
            args = json.loads(function.get('arguments') or '{}')
        except (ValueError, AttributeError):
            continue
        if not isinstance(args, dict) or args.get('status', 'success') != 'success':
            continue
        value = args.get('value')
        if value is not None:
            return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    if not calls and (target.get('content') or '').strip():
        return target['content']
    return None


def _has_hint_rejection(turn):
    """Whether a writer turn's prompt carries a hint-rejected tool error from an earlier rejected draft."""
    for message in turn.get('messages') or ():
        if message.get('role') != 'tool':
            continue
        content = message.get('content')
        if isinstance(content, list):
            content = ' '.join(part.get('text', '') if isinstance(part, dict) else str(part) for part in content)
        if isinstance(content, str) and 'hint-rejected' in content:
            return True
    return False


def _accepted_writer_turns(rollout, consumers, writer_turns):
    """Subset of ``writer_turns`` whose guidance was actually accepted and delivered to a consumer."""
    if not writer_turns:
        return []
    receipts = [(t.get('sampling') or {}).get('privileged') for t in consumers
                if isinstance((t.get('sampling') or {}).get('privileged'), dict)]
    imported_nodes = {(r.get('state') or {}).get('source_occurrence') for r in receipts
                      if r.get('mode') == 'import' and isinstance(r.get('state'), dict)
                      and (r.get('state') or {}).get('source_occurrence')}
    imported_blocks = {(r.get('state') or {}).get('id') for r in receipts
                       if r.get('mode') == 'import' and isinstance(r.get('state'), dict)
                       and (r.get('state') or {}).get('id')}
    accepted_graph_turns = set()
    if imported_nodes or imported_blocks:
        for event in rollout.get('execution_graph') or ():
            if (isinstance(event, dict) and event.get('kind') == 'block_write' and event.get('turn')
                    and (event.get('node') in imported_nodes or event.get('block') in imported_blocks)):
                accepted_graph_turns.add(event['turn'])
    if accepted_graph_turns:
        by_graph_turn = [t for t in writer_turns if t.get('graph_turn') in accepted_graph_turns]
        if by_graph_turn:
            return by_graph_turn
        accepted_calls = {name.rsplit('#turn', 1)[0] for name in accepted_graph_turns if '#turn' in name}
        if accepted_calls:
            # Keep only the final turn of each accepted writer invocation (earlier turns were rejected drafts).
            final_by_call = {}
            for idx, turn in enumerate(writer_turns):
                cid = turn.get('invocation_id')
                if cid in accepted_calls:
                    final_by_call[cid] = idx
            if final_by_call:
                return [writer_turns[idx] for idx in sorted(final_by_call.values())]
    if receipts and not any(r.get('mode') == 'import' for r in receipts):
        # Every consumer fell back to text (or write-only/text-twin); no writer text was imported.
        return []
    # No execution_graph provenance: keep only the final turn of each writer invocation, and drop
    # unlabelled writer turns superseded by a following turn carrying hint-rejected feedback.
    last_by_call = {}
    for idx, turn in enumerate(writer_turns):
        cid = turn.get('invocation_id')
        if cid is not None:
            last_by_call[cid] = idx
    kept = []
    for idx, turn in enumerate(writer_turns):
        cid = turn.get('invocation_id')
        if cid is not None:
            if last_by_call[cid] == idx:
                kept.append(turn)
        else:
            if idx + 1 < len(writer_turns) and writer_turns[idx + 1].get('invocation_id') is None and _has_hint_rejection(writer_turns[idx + 1]):
                continue
            kept.append(turn)
    return kept


def guidance_texts(rollout, decode=None):
    """The guidance a teacher attempt was actually given: each accepted writer call's delivered text (excluding
    rejected drafts, ``selectGuidanceFacts`` turns, and ``#operator-`` turns) and, with ``decode`` (token ids -> text),
    the privileged prompt segments of text-fallback consumer turns."""
    turns = rollout.get('turns') or ()
    consumers, writer_turns = [], []
    for turn in turns:
        sampling = turn.get('sampling') or {}
        policy = sampling.get('guidance_policy')
        if policy:
            fn = policy.get('function') if isinstance(policy, dict) else None
            if fn in (None, *_WRITER_POLICIES) and '#operator-' not in str(turn.get('invocation_id') or ''):
                writer_turns.append(turn)
        else:
            consumers.append(turn)
    texts = []
    for turn in _accepted_writer_turns(rollout, consumers, writer_turns):
        text = _writer_turn_text(turn)
        if text is not None:
            texts.append(text)
    if decode is not None:
        for turn in consumers:
            sampling = turn.get('sampling') or {}
            receipt = sampling.get('privileged')
            if isinstance(receipt, dict) and receipt.get('mode') not in (None, 'text'):
                continue
            ids = [i for segment in sampling.get('prompt') or () if segment.get('privileged')
                   for i in segment.get('token_ids') or ()]
            if ids:
                texts.append(decode(ids))
    return list(dict.fromkeys(text for text in texts if text and text.strip()))


def _visible(turn):
    parts = []
    for message in turn.get('messages') or ():
        content = message.get('content')
        if isinstance(content, list):
            content = ' '.join(part.get('text', '') if isinstance(part, dict) else str(part) for part in content)
        parts.append(content or '')
        for call in message.get('tool_calls') or ():
            parts.append((call.get('function') or {}).get('arguments') or '')
    return '\n'.join(parts)


def _visible_grams(text):
    grams = _grams(text)
    stripped = _TYPE_ANNOTATION.sub(r'\1', text)
    if stripped != text:
        grams |= _grams(stripped)
    return grams


def guidance_leak(rollout, *, answers=(), decode=None):
    """Why a guided attempt must not train in student form, or [] when it may. With the guidance removed, a reply that
    refers to it reads as text the call never saw, and an answer the guide handed over reads as a result with no
    derivation (grpo-v4-run1: 4 of 11 guided successes quoted their guidance, 2 named it, 6 had the answer in it).

    - ``quoted``: a consumer call's reasoning or text holds a ``QUOTE_WORDS``-word sequence of the delivered guidance
      that the episode's visible non-guidance prompts/tools/code do not hold (tool-call code following a procedure is
      the point of a hint and is not counted);
    - ``named``: its reasoning or text names guidance (``GUIDANCE_NAMES``) where the episode's visible prompts do not;
    - ``answer``: the delivered guidance carries one of ``answers`` (``privileged_context.answer_leaves``) that the
      opening visible prompt does not show.
    ``decode`` reads text-fallback guidance from the privileged prompt tokens."""
    from .privileged_context import carries
    guidance = guidance_texts(rollout, decode)
    if not guidance:
        return []
    guide_grams = set().union(*(_grams(text) for text in guidance))
    reasons = []
    consumers = [turn for turn in rollout.get('turns') or () if not (turn.get('sampling') or {}).get('guidance_policy')]
    visible_texts = [_visible(turn) for turn in consumers]
    episode_visible = '\n'.join(visible_texts)
    episode_visible_grams = set().union(*(_visible_grams(text) for text in visible_texts)) if visible_texts else set()
    episode_has_name = bool(GUIDANCE_NAMES.search(episode_visible))
    for turn in consumers:
        target = turn.get('target') or {}
        own = '\n'.join(text for text in (target.get('reasoning_content'), target.get('content')) if text)
        if 'quoted' not in reasons and (_grams(own) & guide_grams) - episode_visible_grams:
            reasons.append('quoted')
        if 'named' not in reasons and GUIDANCE_NAMES.search(own) and not episode_has_name:
            reasons.append('named')
    if answers:
        shown = '\n'.join(visible_texts[:1])
        hidden = [leaf for leaf in answers if not carries(shown, [leaf])]
        if any(carries(text, hidden) for text in guidance):
            reasons.append('answer')
    return reasons


PLAN_POLICY_PATH = 'applications/guidance-writer/planTeacherAttempts.nl'
MAX_ATTEMPTS_PER_GROUP = 2


def plan_command(endpoint, repo=None):
    """``natlang call`` of the NL attempt plan against the actor endpoint (the controller is not a natlang runtime)."""
    from pathlib import Path
    repo = Path(repo or Path(__file__).resolve().parents[4])
    return {'argv': ['node', str(repo / 'ts-host/bin/natlang.mjs'), 'call', str(repo / PLAN_POLICY_PATH)],
            'env': {'NATLANG_SERVER': endpoint.rstrip('/')}}


def plan_teacher_attempts(groups, *, default, budget, command=None):
    """planTeacherAttempts(groups, budget) -> {group: attempts}; NL by default when ``command`` is given.

    ``groups``: ``[{group, taskId, family, students, successes, meanQuality, feedback, facts}]`` of the scored
    student groups whose worlds have facts. The crisp plan gives every group ``default`` attempts. The NL answer is
    validated (known groups, integers in [0, MAX_ATTEMPTS_PER_GROUP], total within ``budget``); a failed or invalid
    NL plan falls back to crisp and the reason is returned. Returns ``(plan, record)``.
    """
    import os
    import subprocess
    crisp = {item['group']: default for item in groups}
    if command is None or not groups:
        return crisp, {'implementation': 'crisp'}
    try:
        response = subprocess.run(command['argv'], input=json.dumps({'groups': groups, 'budget': budget}), text=True,
                                  capture_output=True, check=True, timeout=600,
                                  env={**os.environ, **command.get('env', {})})
        answer = json.loads(response.stdout)
        known = {item['group'] for item in groups}
        plan = {}
        for item in answer:
            group, count = item.get('group'), item.get('attempts')
            if group not in known or group in plan or type(count) is not int or not 0 <= count <= MAX_ATTEMPTS_PER_GROUP:
                raise ValueError('planTeacherAttempts must return known groups once with 0..2 attempts')
            plan[group] = count
        if sum(plan.values()) > budget:
            raise ValueError('planTeacherAttempts exceeded its attempt budget')
        return {group: plan.get(group, 0) for group in known}, {'implementation': 'nl'}
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, AttributeError) as error:
        return crisp, {'implementation': 'crisp', 'nl_failure': str(error)[:400]}


def teacher_entries(student_entries, student_rows, *, cases, config, out, attempts, seed_base, custody=None,
                    selection=None, writer=None, plan_command=None, carry=0, fact_kinds=None, trajectories=None,
                    answers='withhold'):
    """JOLT+ teacher-attempt collector entries for the scored student groups of one collection.

    Each attempt samples the same world after its group's students with ``guidance_controls`` (role teacher): the
    custody-checked facts of the world plus the group's ``group_feedback``. The runtime's writer writes each
    invocation's guidance inside the episode and the engine imports it at the declared place; the learner
    re-verifies what the actor recorded. Returns ``{'entries': [...], 'refusal': None | reason}``; a world without
    custody or facts gets no teacher attempt. ``attempts`` is the crisp count per group and its budget scale;
    ``plan_command`` (``plan_command(endpoint)``) runs the NL ``planTeacherAttempts`` that may skip or add attempts.
    ``carry`` is unspent budget of earlier batches of the same round (teacher_feed plans finished groups as they
    complete): this call's budget is ``attempts`` per planned group plus ``carry``; ``accounting`` reports it.
    ``fact_kinds``: the fact kinds a teacher may be guided by (``TEACHER_FACT_KINDS`` excludes answers); None keeps all.
    ``trajectories``: ``{task_id: TrajectoryCall}`` of verified successful runs (rl/hindsight.py): a world with one
    gets a hindsight teacher (``writeHint`` over it) instead of fact guidance.
    ``answers`` 'withhold' (default; ``privileged_context.case_facts``): procedure facts carry no result and the run
    controls name the world's answer values (``withheld``) for the runtime's exact check of the written guidance; the
    guide says where the solution goes, the attempt computes it. 'show' opts out.
    """
    import copy
    from ..common.jsonio import iter_jsonl_rows, write_json_durable
    from ..common.custody import CustodyError
    from .privileged_context import answer_leaves, case_facts
    if type(attempts) is not int or attempts < 1:
        raise ValueError('JOLT+ teacher attempts must be a positive integer')
    custody, refusal = _load_custody(custody)
    if custody is None:
        return {'entries': [], 'refusal': refusal}
    worlds = {case.get('id'): case for _, case in iter_jsonl_rows(Path(cases))}
    base = json.loads(Path(config).read_text())
    by_group = {}
    for row in student_rows:
        by_group.setdefault(row.get('group'), []).append(row)
    entries, out = [], Path(out)
    firsts, summaries = [], []
    for first in sorted((entry for entry in student_entries if entry.get('sample') == 0), key=lambda e: e['group']):
        members = by_group.get(first['group'], [])
        case = worlds.get(members[0]['task_id']) if members else None
        if case is None:
            continue
        try:
            _, facts = case_facts(case, custody=custody, answers=answers)
        except CustodyError:
            continue
        facts = actionable_teacher_facts(kept_facts(facts, fact_kinds))
        if not facts:
            continue
        qualities = [row['reward']['quality'] for row in members if row.get('reward') is not None]
        firsts.append((first, members, case))
        summaries.append({'group': first['group'], 'taskId': case['id'], 'family': case.get('family'),
                          'students': len(members), 'successes': sum(quality >= 1 for quality in qualities),
                          'meanQuality': sum(qualities) / len(qualities) if qualities else 0.,
                          'feedback': [text for text in map(attempt_feedback, members) if text][:MAX_FEEDBACK_ATTEMPTS],
                          'facts': len(facts)})
    budget = attempts * len(summaries) + carry
    plan, record = plan_teacher_attempts(summaries, default=attempts, budget=budget, command=plan_command)
    for first, members, case in firsts:
        size = max(entry['sample'] for entry in student_entries if entry['group'] == first['group']) + 1
        for attempt in range(plan[first['group']]):
            sample = size + attempt
            try:
                receipt, facts = case_facts(case, custody=custody, answers=answers,
                                            attempt_feedback=group_feedback(case, members, sample))
            except CustodyError:
                break
            facts = actionable_teacher_facts(kept_facts(facts, fact_kinds))
            if not facts:
                break
            trajectory = (trajectories or {}).get(case['id'])
            directory = out / f"row-{first['group']:03d}" / f'teacher-{attempt:02d}'
            directory.mkdir(parents=True, exist_ok=True)
            controls = directory / 'chat-request-config.json'
            write_json_durable(controls, guidance_controls(base, role='teacher', custody_receipt=receipt,
                                                           facts=facts, selection=selection, writer=writer,
                                                           trajectory=trajectory,
                                                           withheld=answer_leaves(case) if answers == 'withhold' else None))
            entry = copy.deepcopy(first)
            entry.pop('rl_endpoint', None)
            entry.pop('chat_request_config', None)
            entry.update(key=f"s7-task-{first['group']:03d}-t{attempt:02d}", sample=sample,
                         seed=seed_base + 1000 * first['group'] + TEACHER_SEED_OFFSET + attempt,
                         jobs=str(directory / 'jobs'), log=str(directory / 'collector.log'),
                         output=str(directory / 'results.jsonl'), chat_request_config=str(controls),
                         jolt_role='teacher', **({'hindsight': True} if trajectory is not None else {}))
            entries.append(entry)
    return {'entries': entries, 'refusal': None, 'plan': record,
            'accounting': {'budget': budget, 'planned': len(entries)}}


def jolt_privileged_source(*, rows, tokenizer, cases, roles, tokenizer_fingerprint, registry=None, fetch_text=None,
                           answers='withhold'):
    """Verified captured guidance for JOLT+; custody fails closed per episode.

    Without readable protected packets or bound training cases every student episode is refused a privileged
    teacher (recorded per row) and keeps its outcome term; nothing is dropped from RL.
    """
    from types import SimpleNamespace
    from ..common.jsonio import iter_jsonl_rows
    from ..data.render import Renderer
    from ..serve.chat import tokenizer_model_type
    from ..common.custody import CustodyError, ProtectedWorlds
    from .privileged_context import PrivilegedRendering
    try:
        if cases is None:
            raise CustodyError('no training cases are bound to this learner (--jolt-cases)')
        custody = ProtectedWorlds.load(registry=registry)
    except CustodyError as error:
        reason = error
        def refused(rollout, replay, turns):
            raise CustodyError(str(reason))
        return refused
    worlds = {}
    for _, case in iter_jsonl_rows(Path(cases)):
        if case.get('id') in worlds:
            raise ValueError('JOLT+ training cases repeat a world id')
        worlds[case.get('id')] = case
    # Raw-policy tokenizers are saved separately from the base config.json. The
    # checkpoint-bound history sidecar was already verified by prepare(); use
    # its backbone rather than guessing from the exported tokenizer directory.
    model_type=(getattr(tokenizer,'natlang_history_reasoning',None) or {}).get('backbone') or tokenizer_model_type(tokenizer)
    if not model_type:
        raise ValueError('JOLT replay requires its authenticated tokenizer backbone')
    renderer = Renderer(tokenizer, SimpleNamespace(open_id=roles.produce_open, close_id=roles.produce_close),model_type=model_type)
    rendering = PrivilegedRendering.from_renderer(renderer, template=model_type,
                                                  tokenizer_fingerprint=tokenizer_fingerprint,
                                                  consume_open=roles.consume_open, consume_close=roles.consume_close)
    return privileged_source(rows, cases=worlds, rendering=rendering, custody=custody, fetch_text=fetch_text,
                             answers=answers)
