"""Shared chat-template tokenization for teacher-forced target continuations."""

from .chat import RequestError, opens_thinking, render_with_empty_thought


def _items(engine, segments, blocks, escape_nonce="", block_stop_gradients=None, block_source_occurrences=None, images=None):
    items = []
    for segment in segments:
        if isinstance(segment, str):
            items.extend(("tok", token) for token in engine._template_tokens(segment, escape_nonce))
        elif isinstance(segment, tuple) and len(segment) == 2 and segment[0] == "image":
            items.append(("image", images[segment[1]]))
        else:
            occurrence = block_source_occurrences[segment] if block_source_occurrences else None
            value = {"id": blocks[segment], "source_occurrence": occurrence} if occurrence else blocks[segment]
            is_constant = bool(block_stop_gradients and block_stop_gradients[segment])
            items.append(("block_stop" if is_constant else "block", value))
    return items


def _split_boundary(engine, prefix, after):
    """Recover target text when tokenization merges the prompt's last token with its first token."""
    head, last = prefix[:-1], prefix[-1]
    if last[0] != "tok":
        return None
    decode = lambda token: engine.tokenizer.decode([token])
    tail = decode(last[1])
    for index in range(len(after) - len(prefix), -1, -1):
        joined = after[index + len(head)] if index + len(head) < len(after) else None
        if after[index:index + len(head)] == head and joined is not None and joined[0] == "tok":
            text = decode(joined[1])
            if text.startswith(tail) and len(text) > len(tail):
                return [("tok", token) for token in engine._tokens(text[len(tail):])] + after[index + len(head) + 1:]
    return None


def _closed_template(engine):
    """The chat template without a generation prompt: complete messages, as a later prompt renders them."""
    thinking = opens_thinking(engine._template([{"role": "user", "content": "x"}], None))

    def full_template(msgs, tls):
        render = lambda values: engine.tokenizer.apply_chat_template(
            values, tools=tls or None, tokenize=False, add_generation_prompt=False)
        return render_with_empty_thought(render, msgs) if thinking else render(msgs)
    return full_template


def opening_items(engine, messages, tools):
    """The items of `messages` rendered as the opening of a longer prompt (no generation prompt): the token prefix a
    prompt that continues these messages starts with, when the template renders append-only (callers check)."""
    rendered = engine.render_request(list(messages), tools, template=_closed_template(engine))
    return _items(engine, rendered.segments, rendered.blocks, rendered.escape_nonce,
                  rendered.block_stop_gradients, rendered.block_source_occurrences, rendered.images)


def target_items(engine, messages, tools, target, *, response_tools=None):
    """Return (prompt items, target continuation items) under the runtime's exact chat rendering."""
    for msg in messages or ():
        content = msg.get("content") if isinstance(msg, dict) else None
        if isinstance(content, list) and any(isinstance(p, dict) and p.get("type") == "teacher_text" for p in content):
            raise RequestError("neuralese-grad-target", "refusing opaque teacher_text stub in training messages")
    prompt = engine.render_request(messages, tools, **({'response_tools':response_tools} if response_tools is not None else {}))
    full = engine.render_request(list(messages) + [target], tools, template=_closed_template(engine),
                                 **({'response_tools':response_tools} if response_tools is not None else {}))
    before = _items(engine, prompt.segments, prompt.blocks, prompt.escape_nonce,
                    prompt.block_stop_gradients, prompt.block_source_occurrences, prompt.images)
    after = _items(engine, full.segments, full.blocks, full.escape_nonce,
                   full.block_stop_gradients, full.block_source_occurrences, full.images)
    im_start = engine.tokenizer.convert_tokens_to_ids("<|im_start|>")
    starts = [index for index, item in enumerate(before) if item == ("tok", im_start)]
    if not starts:
        raise RequestError("neuralese-grad-target", "the rendered prompt has no generation prefix")
    prefix = before[starts[-1]:]
    min_index = starts[-1]
    found = [index for index in range(len(after) - len(prefix), min_index - 1, -1)
             if after[index:index + len(prefix)] == prefix and after[:index] == before[:min_index]]
    if found:
        rest = after[found[0] + len(prefix):]
    else:
        # Multi-turn templates (e.g. LFM3/Qwen) may strip an earlier assistant turn's <think> block when a newer
        # assistant target is appended, making `after[:index]` shorter than `before[:min_index]` while keeping the
        # exact final assistant prefix before the target continuation.
        tail_found = [index for index in range(len(after) - len(prefix), -1, -1)
                      if after[index:index + len(prefix)] == prefix]
        if tail_found:
            rest = after[tail_found[0] + len(prefix):]
        else:
            rest = _split_boundary(engine, prefix, after)
            if rest is None:
                raise RequestError("neuralese-grad-target", "the target's rendering has no assistant prefix")
    im_end = engine.tokenizer.convert_tokens_to_ids("<|im_end|>")
    ends = [index for index, item in enumerate(rest) if item == ("tok", im_end)]
    if ends:
        rest = rest[:ends[-1] + 1]
    return before, rest


def _reasoning_text(message):
    """Reasoning text of an assistant message across all template fields (LFM3 jinja checks thinking, reasoning, reasoning_content)."""
    if not isinstance(message, dict):
        return ""
    for key in ("thinking", "reasoning", "reasoning_content"):
        val = message.get(key)
        if isinstance(val, str) and val.strip():
            return val
    return ""


def non_student_context(tokenizer, target_message, target_ids, *, think="context", lead_in="context",
                        empty_think_first=True):
    """Leading tokens of a rendered reply the student did not sample (teacher, October, live, a privileged run) that
    are context, not loss: its think block through ``</think>`` and the whitespace after it, and (``lead_in``
    'context') the text it writes before its first tool call. ``think`` 'train' keeps visible reasoning (and the text
    after it) as target; an empty think block stays context. A reply without tool calls (an answer) trains after its
    think block. Teacher think blocks are summaries at a teacher's length (held reasoning p50 fell 1,919 -> 350
    characters after sft-v3 trained them) and lead-in text is narration (Claude 28% of tool calls, held after sft-v3
    12% vs the base's 2%); no verified outcome of the student selects either (DECISIONS 2026-11-18)."""
    if think not in ("context", "train") or lead_in not in ("context", "train"):
        raise ValueError(f"think {think!r} / lead_in {lead_in!r}: context or train")
    if think == "train" and _reasoning_text(target_message):
        return 0
    ids = list(target_ids)
    end = think_end(tokenizer, ids)
    if lead_in == "context" and target_message.get("tool_calls") and (target_message.get("content") or "").strip():
        start = _first(tokenizer, ids, "<tool_call>", "<|tool_call_start|>")
        if start is not None:
            end = max(end, start)
    if not empty_think_first:
        return end
    return max(end, empty_think_first_end(tokenizer, target_message, ids))


def empty_think_first_end(tokenizer, target_message, target_ids):
    """The end of the first token after an empty think block (``think_end`` + 1), else 0: that token is predicted at
    the ``</think>`` position right after the generation prompt's ``<think>``, a state the student never reaches (it
    reasons first; the base gives ``</think>`` there ~3e-9). Trained, it teaches the policy to act at the think tag:
    2026-11-25 a program fit on teacher rows (64% without reasoning) put P(``<tool_call>`` | ``<think>``) at 0.28 and
    reasoned in 3.7% of its turns (base 100%); per row this token's gradient was 7x more aligned (cosine 0.19 vs 0.03)
    with raising P(``<tool_call>`` | ``<think>``) than the rest of the action. ``NATLANG_EMPTY_THINK_FIRST=train`` opts
    out."""
    import os
    if os.environ.get("NATLANG_EMPTY_THINK_FIRST", "context") == "train":
        return 0
    if _reasoning_text(target_message):
        return 0
    ids = list(target_ids)
    end = think_end(tokenizer, ids)
    if not end:
        return 0
    # Never mask the ONLY non-EOS content token of a 1-token reasoning-free answer (e.g. "yes", "no", "allow"),
    # which would leave only <|im_end|> supervised at weight 1.0 (an immediate-EOS collapse trap).
    eos_ids = {t for t in (getattr(tokenizer, "eos_token_id", None),
                           tokenizer.convert_tokens_to_ids("<|im_end|>"),
                           tokenizer.convert_tokens_to_ids("<|endoftext|>"))
               if isinstance(t, int) and t >= 0}
    content_end = next((i for i in range(end, len(ids)) if ids[i] in eos_ids), len(ids))
    if end + 1 >= content_end:
        return end
    return min(end + 1, len(ids))


def own_empty_think_context(tokenizer, target_message, target_ids):
    """Leading tokens of the student's own rendered reply that are context, not loss: the template's empty think block
    (through ``</think>``) of an own reply without reasoning, else 0. Such a reply is a decision readout the actor
    scored (its option is the continuation after the prefix all options share; the recorded ``sample_ids`` are empty)
    or a call rendered with ``enable_thinking: false``, so ``</think>`` right after the generation prompt's ``<think>``
    was never the student's choice (the base gives it ~20 nats). Trained, it teaches the policy to close every think
    block at once: 2026-11-25 the program-tuning fits (``tune.rows``) trained it in 96-153 own readout rows of
    tally and tree, and the merged arms reasoned in 0-7% of their turns (base 100%). ``sft_sources.think_context``
    applies the same rule to expert-iteration builds (sft-v4-run1 trained it in 18 own rows)."""
    if _reasoning_text(target_message):
        return 0
    return max(think_end(tokenizer, target_ids), empty_think_first_end(tokenizer, target_message, target_ids))


def train_own_empty_think():
    """``NATLANG_TUNE_OWN_EMPTY_THINK=train`` opts back into training the empty think block of an own reply without
    reasoning (``own_empty_think_context``) as a target."""
    import os
    return os.environ.get("NATLANG_TUNE_OWN_EMPTY_THINK", "context") == "train"


def target_context_end(tokenizer, target_message, target_ids, *, own):
    """How many leading tokens of one rendered reply are context, not loss: the one rule every trainer that lowers a
    (prompt, reply) pair into weighted ids applies (``tune.rows.turn_graph``, ``compiler.compiled_site.site_graph``).
    A reply the student did not sample (``own`` False: a teacher, a privileged run) masks ``non_student_context``
    (its think block, empty or not, the first token after an empty one, and lead-in text before its first tool
    call); the student's own reply masks only the template's empty think block when it has no reasoning
    (``own_empty_think_context``; ``NATLANG_TUNE_OWN_EMPTY_THINK=train`` opts out), and its own reasoning stays a
    target. AGENTS.md: teacher reasoning and empty think blocks are never trained as targets.
    ``NATLANG_TARGET_CONTEXT=train`` opts out (every rendered reply token is a target)."""
    import os
    if os.environ.get("NATLANG_TARGET_CONTEXT", "context") == "train":
        return 0
    if not own:
        return non_student_context(tokenizer, target_message, target_ids)
    if train_own_empty_think():
        return 0
    return own_empty_think_context(tokenizer, target_message, target_ids)


def _first(tokenizer, ids, *tokens):
    """The first position in ``ids`` of any of these vocabulary tokens (templates name them differently), or None."""
    found = [ids.index(i) for i in (tokenizer.convert_tokens_to_ids(t) for t in tokens)
             if isinstance(i, int) and i in ids and tokenizer.decode([i]) in tokens]
    return min(found) if found else None


def think_end(tokenizer, target_ids):
    """The end of a rendered reply's think block: the position after ``</think>`` and the whitespace after it (0 when
    the reply has none). ``non_student_context`` masks up to here; a weighted teacher think block
    (``sft_sources.think_context`` ``train@W``) carries weight W up to here."""
    ids = list(target_ids)
    close = _first(tokenizer, ids, "</think>")
    if close is None:
        return 0
    end = close + 1
    while end < len(ids) and not tokenizer.decode([ids[end]]).strip():
        end += 1
    return end
