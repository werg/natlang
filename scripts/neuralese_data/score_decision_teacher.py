#!/usr/bin/env python3
"""Offline local teacher scorer for System-1 Decision Head distillation ($0.00 cloud).

Runs a local Hugging Face teacher (e.g. ``LiquidAI/d1-2B`` or ``d1-3B``) OR a local
``llama-server`` endpoint over prepared unified decision rows and attaches:
  1. ``teacher_probabilities``: calibrated option distribution in canonical option order.
  2. Optionally (``--save-hidden``): compact FP16/BF16 final-token pre-``lm_head`` hidden
     vector (``teacher_hidden_b64`` + ``teacher_hidden_dtype``, 4 KiB/row for ``D=2048``) so
     student training can run hidden-state feature distillation without keeping the teacher
     model resident in VRAM.
"""
from __future__ import annotations

import argparse
import base64
import json
import math
import os
import sys
import urllib.request
from pathlib import Path
from typing import Any, Callable, Sequence

import numpy as np
import torch
import torch.nn.functional as F

REPO = Path(__file__).resolve().parents[2]
for _p in (str(REPO / 'training' / 'neuralese'), str(REPO / 'scripts' / 'neuralese_data')):
    if _p not in sys.path:
        sys.path.insert(0, _p)


# --------------------------------------------------------------------------- Compact FP16/BF16 Hidden State Codec


def encode_hidden_b64(hidden: torch.Tensor | Sequence[float] | np.ndarray, *, dtype: str = 'float16') -> str:
    """Encode a 1D pre-``lm_head`` hidden vector into a compact base64 float16/bfloat16 payload."""
    t = hidden.detach().cpu().float() if torch.is_tensor(hidden) else torch.as_tensor(hidden, dtype=torch.float32)
    if t.ndim != 1 or t.numel() == 0:
        raise ValueError(f'encode_hidden_b64 expects a nonempty 1D tensor, got shape {tuple(t.shape)}')
    dt = dtype.strip().lower()
    if dt in ('float16', 'fp16'):
        raw = t.to(torch.float16).contiguous().numpy().tobytes()
    elif dt in ('bfloat16', 'bf16'):
        raw = t.to(torch.bfloat16).contiguous().view(torch.uint16).numpy().tobytes()
    elif dt in ('float32', 'fp32'):
        raw = t.to(torch.float32).contiguous().numpy().tobytes()
    else:
        raise ValueError(f'unsupported hidden_dtype {dtype!r}; expected float16, bfloat16, or float32')
    return base64.b64encode(raw).decode('ascii')


def decode_hidden_b64(payload: str, *, dtype: str = 'float16', expected_dim: int | None = None) -> torch.Tensor:
    """Decode a base64 float16/bfloat16/float32 hidden payload back into a 1D FP32 ``torch.Tensor``."""
    raw = base64.b64decode(payload.encode('ascii'))
    dt = dtype.strip().lower()
    if dt in ('float16', 'fp16'):
        arr = np.frombuffer(raw, dtype=np.float16).copy()
        out = torch.from_numpy(arr).float()
    elif dt in ('bfloat16', 'bf16'):
        arr = np.frombuffer(raw, dtype=np.uint16).copy()
        out = torch.from_numpy(arr).view(torch.bfloat16).float()
    elif dt in ('float32', 'fp32'):
        arr = np.frombuffer(raw, dtype=np.float32).copy()
        out = torch.from_numpy(arr).float()
    else:
        raise ValueError(f'unsupported hidden_dtype {dtype!r}; expected float16, bfloat16, or float32')
    if expected_dim is not None and out.numel() != int(expected_dim):
        raise ValueError(f'decoded teacher hidden dim {out.numel()} != expected {expected_dim}')
    return out


def extract_row_teacher_hidden(row: dict[str, Any], *, expected_dim: int | None = None) -> torch.Tensor | None:
    """Load a row's optional teacher hidden vector from ``teacher_hidden`` or ``teacher_hidden_b64`` as FP32."""
    if 'teacher_hidden' in row and row['teacher_hidden'] is not None:
        raw = row['teacher_hidden']
        t = raw.detach().float().cpu() if torch.is_tensor(raw) else torch.as_tensor(raw, dtype=torch.float32)
        if t.ndim != 1:
            raise ValueError(f'teacher_hidden must be 1D, got shape {tuple(t.shape)}')
        if expected_dim is not None and t.numel() != int(expected_dim):
            raise ValueError(f'teacher_hidden dim {t.numel()} != expected {expected_dim}')
        return t
    if 'teacher_hidden_b64' in row and row['teacher_hidden_b64']:
        dtype = str(row.get('teacher_hidden_dtype') or 'float16')
        return decode_hidden_b64(str(row['teacher_hidden_b64']), dtype=dtype, expected_dim=expected_dim)
    return None


def attach_teacher_labels(
    row: dict[str, Any],
    teacher_probs: Sequence[float],
    *,
    teacher_hidden: torch.Tensor | Sequence[float] | np.ndarray | None = None,
    hidden_dtype: str = 'float16',
    teacher_model: str | None = None,
) -> dict[str, Any]:
    """Return a copy of ``row`` carrying normalized ``teacher_probabilities`` and optional compact hidden state."""
    k = len(row['options'])
    vals = [float(p) for p in teacher_probs]
    if len(vals) != k or any(not math.isfinite(p) or p < 0.0 for p in vals) or sum(vals) <= 0.0:
        raise ValueError(f'invalid teacher_probabilities for {k} options: {vals!r}')
    total = sum(vals)
    norm_probs = [p / total for p in vals]

    out = dict(row)
    out['teacher_probabilities'] = norm_probs
    if teacher_model:
        out['teacher_model'] = str(teacher_model)
    if teacher_hidden is not None:
        out['teacher_hidden_b64'] = encode_hidden_b64(teacher_hidden, dtype=hidden_dtype)
        out['teacher_hidden_dtype'] = str(hidden_dtype)
    return out


# --------------------------------------------------------------------------- Prompt & Logit Helpers


def _render_teacher_prompt_text(
    row: dict[str, Any],
    tokenizer: Any,
    alphabet: Sequence[tuple[str, int]],
) -> tuple[str, list[str], list[int]]:
    import train_decision_head as tdh

    messages, used_codes, _perm = tdh.render_label_decision_prompt(
        row['messages'], row['options'], alphabet, perm=None,
    )
    if hasattr(tokenizer, 'apply_chat_template'):
        prompt_text = tokenizer.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True,
        )
    else:
        prompt_text = '\n'.join(f"{m['role']}: {m['content']}" for m in messages) + '\nassistant: '
    opt_token_ids = [int(alphabet[i][1]) for i in range(len(row['options']))]
    return prompt_text, used_codes, opt_token_ids


def _extract_last_logits_and_hidden(
    model: Any,
    input_ids: torch.Tensor,
    *,
    need_hidden: bool = False,
    forward_fn: Callable[[Any, torch.Tensor], tuple[torch.Tensor, torch.Tensor | None]] | None = None,
) -> tuple[torch.Tensor, torch.Tensor | None]:
    """Run one forward pass and return ``(last_vocab_logits [V], optional last_hidden [D])`` in FP32."""
    if forward_fn is not None:
        logits, hidden = forward_fn(model, input_ids)
        return logits.detach().float().cpu(), (None if hidden is None else hidden.detach().float().cpu())

    kwargs: dict[str, Any] = {'input_ids': input_ids.unsqueeze(0)}
    if need_hidden:
        kwargs['output_hidden_states'] = True
    try:
        out = model(**kwargs, use_cache=False)
    except TypeError:
        out = model(**kwargs)

    if isinstance(out, dict):
        logits_all = out['logits']
        hiddens = out.get('hidden_states')
    else:
        logits_all = getattr(out, 'logits', out)
        hiddens = getattr(out, 'hidden_states', None)

    last_logits = logits_all[0, -1].detach().float().cpu()
    last_hidden: torch.Tensor | None = None
    if need_hidden:
        if hiddens is not None and len(hiddens) > 0:
            last_hidden = hiddens[-1][0, -1].detach().float().cpu()
        else:
            raise RuntimeError(
                'Teacher model did not return hidden_states with output_hidden_states=True; '
                'pass a custom forward_fn or disable --save-hidden.'
            )
    return last_logits, last_hidden


def _row_to_system_one_request(row: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """Translate a unified decision row into LiquidAI ``D1Model.system_one`` ``(state, questions)``."""
    parts = []
    for msg in row.get('messages') or []:
        role = str(msg.get('role') or 'user').strip()
        content = msg.get('content')
        text = content if isinstance(content, str) else json.dumps(content, ensure_ascii=False)
        if text:
            parts.append(f'[{role}]\n{text}')
    state = '\n\n'.join(parts) if parts else ''
    if len(state) > 24000:
        state = state[:12000] + '\n...[truncated]...\n' + state[-12000:]
    options = [str(o) for o in (row.get('options') or [])]
    criteria = {f'opt_{i}': opt for i, opt in enumerate(options)}
    question = {
        'type': 'choice',
        'instructions': 'Select the single best option matching the instructions and inputs.',
        'criteria': criteria,
    }
    return state, {'q': question}


def _load_d1_system_one_engine(
    d1_dir: str | os.PathLike[str],
    *,
    base_model: str | None = None,
    device: str = 'cuda',
    dtype: torch.dtype = torch.bfloat16,
) -> Any | None:
    """Load LiquidAI's official ``D1Model`` / ``SystemOne`` engine cleanly for text-only scoring.

    If ``d1_dir`` is an ``lfm3_vl`` multimodal checkpoint (like ``LiquidAI/d1-2B``), loads its 286/286 text-backbone
    tensors directly into ``Lfm3ForCausalLM`` (flipping the 6 full-attention layers to bidirectional ``is_causal=False``)
    and wraps it in ``d1_dir/runner.py::SystemOne`` with ``d1_dir/calibration.json`` — avoiding unused vision/torchvision
    imports. Falls back to ``AutoModel.from_pretrained(..., trust_remote_code=True)`` when available.
    """
    import importlib
    import types
    from safetensors import safe_open
    from transformers import AutoModel, AutoModelForCausalLM, AutoTokenizer

    d1_path = Path(d1_dir)
    if d1_path.is_dir() and (d1_path / 'runner.py').exists() and (d1_path / 'model.safetensors').exists():
        cfg_file = d1_path / 'config.json'
        cfg_data = json.loads(cfg_file.read_text(encoding='utf-8')) if cfg_file.exists() else {}
        if cfg_data.get('model_type') == 'lfm3_vl':
            base_dir = Path(base_model) if base_model else None
            if base_dir is None:
                hub_snaps = Path.home() / '.cache' / 'huggingface' / 'hub' / 'models--LiquidAI--LFM3-1.7B' / 'snapshots'
                if hub_snaps.exists():
                    snaps = sorted(hub_snaps.iterdir())
                    if snaps:
                        base_dir = snaps[-1]
            if base_dir is None:
                raise ValueError('LiquidAI/d1-2B text-only loading needs --base-model pointing to LiquidAI/LFM3-1.7B')
            pkg_name = f'_natlang_d1pkg_{abs(hash(str(d1_path.resolve()))) % 10**8}'
            if pkg_name not in sys.modules:
                pkg = types.ModuleType(pkg_name)
                pkg.__path__ = [str(d1_path)]
                sys.modules[pkg_name] = pkg
            d1_runner = importlib.import_module(f'{pkg_name}.runner')
            d1_cal = importlib.import_module(f'{pkg_name}.calibration')
            model = AutoModelForCausalLM.from_pretrained(str(base_dir), dtype=dtype, trust_remote_code=True)
            sd = {}
            with safe_open(str(d1_path / 'model.safetensors'), framework='pt', device='cpu') as f:
                for k in f.keys():
                    if k.startswith('model.language_model.'):
                        sd[k.replace('model.language_model.', 'model.')] = f.get_tensor(k)
            model.load_state_dict(sd, strict=False)
            if hasattr(model, 'tie_weights'):
                model.tie_weights()
            model = model.to(device).eval()
            for layer in getattr(getattr(model, 'model', model), 'layers', ()):
                attn = getattr(layer, 'self_attn', None)
                if attn is not None and not getattr(attn, 'is_sliding', False):
                    attn.is_causal = False
            tok = AutoTokenizer.from_pretrained(str(base_dir), trust_remote_code=True)
            cal_path = d1_path / 'calibration.json'
            cal = d1_cal.Calibration.load(str(cal_path)) if cal_path.exists() else None
            return d1_runner.SystemOne(model=model, tokenizer=tok, calibration=cal)

    try:
        cand = AutoModel.from_pretrained(str(d1_dir), dtype=dtype, trust_remote_code=True)
        if hasattr(cand, 'system_one_batch'):
            return cand.to(device).eval()
    except Exception:
        return None
    return None


def score_rows_with_d1_system_one(
    rows: Sequence[dict[str, Any]],
    model: Any,
    *,
    batch_size: int = 8,
    teacher_model: str | None = None,
    only_missing_probs: bool = False,
) -> list[dict[str, Any]]:
    """Score prepared decision rows with LiquidAI ``D1Model.system_one_batch`` (bidirectional + calibrated)."""
    bs = max(1, int(batch_size))
    out: list[dict[str, Any] | None] = [None] * len(rows)
    pending_idx: list[int] = []
    for idx, row in enumerate(rows):
        if only_missing_probs and isinstance(row.get('probabilities'), list) and len(row['probabilities']) == len(row.get('options') or []):
            out[idx] = attach_teacher_labels(row, [float(p) for p in row['probabilities']], teacher_model='upstream_soft_probs')
        else:
            pending_idx.append(idx)

    total = len(pending_idx)
    done = 0
    for start in range(0, total, bs):
        chunk_indices = pending_idx[start:start + bs]
        reqs = [_row_to_system_one_request(rows[i]) for i in chunk_indices]
        responses = model.system_one_batch(reqs)
        for i, resp in zip(chunk_indices, responses):
            row = rows[i]
            k = len(row['options'])
            ans = (resp.get('answers') or {}).get('q') or {}
            pmap = ans.get('probabilities') or {}
            probs = [float(pmap.get(f'opt_{j}', 0.0)) for j in range(k)]
            if sum(probs) <= 0.0:
                probs = [1.0 / k] * k
            out[i] = attach_teacher_labels(row, probs, teacher_model=teacher_model)
        done += len(chunk_indices)
        if done == total or (done // bs) % 25 == 0:
            print(json.dumps({'event': 'd1_teacher_progress', 'scored': done, 'total': total}), flush=True)
    return [r for r in out if r is not None]


def score_rows_with_hf_teacher(
    rows: Sequence[dict[str, Any]],
    model: Any,
    tokenizer: Any,
    *,
    alphabet: Sequence[tuple[str, int]] | None = None,
    temperature: float = 1.0,
    save_hidden: bool = False,
    hidden_dtype: str = 'float16',
    teacher_model: str | None = None,
    device: str | torch.device | None = None,
    forward_fn: Callable[[Any, torch.Tensor], tuple[torch.Tensor, torch.Tensor | None]] | None = None,
) -> list[dict[str, Any]]:
    """Score prepared decision rows with a local HF ``LiquidAI/d1-2B`` / LFM3 teacher in single-pass mode."""
    import train_decision_head as tdh

    if temperature <= 0.0 or not math.isfinite(temperature):
        raise ValueError(f'temperature must be positive and finite, got {temperature}')
    max_k = max((len(r['options']) for r in rows), default=2)
    alpha = list(alphabet) if alphabet is not None else tdh.build_label_alphabet(tokenizer, max_options=max(255, max_k))
    if len(alpha) < max_k:
        raise ValueError(f'teacher tokenizer yielded {len(alpha)} single-token labels, need {max_k}')

    if device is None:
        try:
            dev = next(model.parameters()).device
        except StopIteration:
            dev = torch.device('cpu')
    else:
        dev = torch.device(device)

    scored: list[dict[str, Any]] = []
    with torch.no_grad():
        for row in rows:
            prompt_text, _codes, opt_ids = _render_teacher_prompt_text(row, tokenizer, alpha)
            prompt_ids = tdh._encode_single_text(tokenizer, prompt_text)
            input_ids = torch.tensor(prompt_ids, dtype=torch.long, device=dev)
            last_logits, last_hidden = _extract_last_logits_and_hidden(
                model, input_ids, need_hidden=save_hidden, forward_fn=forward_fn,
            )
            opt_logits = last_logits[torch.tensor(opt_ids, dtype=torch.long)]
            probs = F.softmax(opt_logits / float(temperature), dim=0).tolist()
            scored.append(attach_teacher_labels(
                row,
                probs,
                teacher_hidden=last_hidden if save_hidden else None,
                hidden_dtype=hidden_dtype,
                teacher_model=teacher_model,
            ))
    return scored


# --------------------------------------------------------------------------- Local llama-server Teacher Scoring


def _post_json(url: str, payload: dict[str, Any], *, timeout: float = 60.0) -> dict[str, Any]:
    data = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(
        url,
        data=data,
        headers={'Content-Type': 'application/json', 'User-Agent': 'natlang-decision-teacher/1.0'},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode('utf-8'))


def _extract_llama_server_option_logprobs(
    response: dict[str, Any],
    used_codes: Sequence[str],
    *,
    floor_logprob: float = -30.0,
) -> list[float]:
    """Parse option label logprobs from a ``llama-server`` ``/completion`` or ``/v1/chat/completions`` response."""
    table: dict[str, float] = {}
    # llama-server native /completion with n_probs > 0
    comp_probs = response.get('completion_probabilities')
    if isinstance(comp_probs, list) and comp_probs:
        first = comp_probs[0]
        candidates = first.get('top_logprobs') or first.get('probs') or []
        for entry in candidates:
            tok = str(entry.get('token') or entry.get('tok_str') or '').strip()
            if not tok:
                continue
            if 'logprob' in entry and entry['logprob'] is not None:
                lp = float(entry['logprob'])
            elif 'prob' in entry and entry['prob'] is not None:
                lp = math.log(max(1e-30, float(entry['prob'])))
            else:
                continue
            if tok not in table or lp > table[tok]:
                table[tok] = lp

    # OpenAI-compatible /v1/chat/completions logprobs fallback
    choices = response.get('choices')
    if not table and isinstance(choices, list) and choices:
        lp_obj = (choices[0].get('logprobs') or {}).get('content') or []
        if lp_obj:
            for entry in lp_obj[0].get('top_logprobs') or []:
                tok = str(entry.get('token') or '').strip()
                if tok and 'logprob' in entry and entry['logprob'] is not None:
                    lp = float(entry['logprob'])
                    if tok not in table or lp > table[tok]:
                        table[tok] = lp

    if not table:
        raise ValueError(f'llama-server response did not contain token logprobs: keys={sorted(response.keys())}')

    return [table.get(code, float(floor_logprob)) for code in used_codes]


def score_rows_with_llama_server(
    rows: Sequence[dict[str, Any]],
    server_url: str,
    *,
    labels: Sequence[str] | None = None,
    temperature: float = 1.0,
    top_logprobs: int = 64,
    teacher_model: str = 'llama-server',
    timeout: float = 60.0,
    request_fn: Callable[[str, dict[str, Any]], dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Score prepared decision rows against a local ``llama-server`` OpenAI/chat endpoint ($0.00 cloud)."""
    import train_decision_head as tdh

    if temperature <= 0.0 or not math.isfinite(temperature):
        raise ValueError(f'temperature must be positive and finite, got {temperature}')
    code_list = list(labels) if labels is not None else tdh.candidate_label_codes()
    base = server_url.rstrip('/')
    endpoint = base if base.endswith(('/completion', '/v1/chat/completions')) else f'{base}/v1/chat/completions'
    sender = request_fn or (lambda u, body: _post_json(u, body, timeout=timeout))

    scored: list[dict[str, Any]] = []
    for row in rows:
        messages, used_codes, _perm = tdh.render_label_decision_prompt(
            row['messages'], row['options'], code_list, perm=None,
        )
        if endpoint.endswith('/completion'):
            prompt = '\n'.join(f"{m['role']}: {m['content']}" for m in messages) + '\nassistant:'
            body: dict[str, Any] = {
                'prompt': prompt,
                'n_predict': 1,
                'temperature': 0.0,
                'n_probs': max(int(top_logprobs), len(used_codes)),
            }
        else:
            body = {
                'model': teacher_model,
                'messages': messages,
                'max_tokens': 1,
                'temperature': 0.0,
                'logprobs': True,
                'top_logprobs': max(int(top_logprobs), len(used_codes)),
            }
        resp = sender(endpoint, body)
        lps = _extract_llama_server_option_logprobs(resp, used_codes)
        probs = F.softmax(torch.tensor(lps, dtype=torch.float32) / float(temperature), dim=0).tolist()
        scored.append(attach_teacher_labels(row, probs, teacher_model=teacher_model))
    return scored


# --------------------------------------------------------------------------- Tinker API Soft-Probability Teacher

TINKER_FREE_MODEL = 'thinkingmachines/Inkling-2-Mini:peft:65536:free'


def load_tinker_api_key(key_file: str | os.PathLike[str] | None = None) -> str:
    """Resolve ``TINKER_API_KEY`` from an explicit ``key_file``, else env, else default key files without logging it."""
    candidates: list[Path] = []
    if key_file is not None:
        candidates.append(Path(key_file).expanduser())
    else:
        env_key = os.environ.get('TINKER_API_KEY', '').strip()
        if env_key:
            return env_key
        candidates.extend([
            Path.home() / '.config' / 'natlang' / 'tinker_api_key',
            Path.home() / 'tinker',
            Path.home() / '.tinker',
            Path.home() / '.config' / 'tinker' / 'api_key',
        ])
    for path in candidates:
        if path.is_file():
            for raw_line in path.read_text(encoding='utf-8').splitlines():
                line = raw_line.strip()
                if not line or line.startswith('#'):
                    continue
                if '=' in line and line.split('=', 1)[0].strip().lstrip('export ').strip() == 'TINKER_API_KEY':
                    val = line.split('=', 1)[1].strip().strip('"\'')
                    if val:
                        return val
                else:
                    val = line.strip('"\'')
                    if val:
                        return val
    searched = ', '.join(str(p) for p in candidates)
    raise FileNotFoundError(
        f'TINKER_API_KEY is not set and no readable key file was found at: {searched}'
    )


def _encode_tinker_text(tokenizer: Any, text: str) -> list[int]:
    """Encode plain text across HF tokenizers, ``tml_renderers`` ``H200kBaseChatTokenizer``, and stubs."""
    import train_decision_head as tdh

    if hasattr(tokenizer, 'encode_ordinary'):
        return [int(t) for t in tokenizer.encode_ordinary(text)]
    return tdh._encode_single_text(tokenizer, text)


def load_tinker_renderer_and_tokenizer(sampling_client: Any, model_name: str | None = None) -> tuple[Any | None, Any]:
    """Return ``(tml_renderer_or_None, tokenizer)`` for a Tinker client.

    Resolves native ``tml_renderers`` renderers for Thinking Machines Inkling models and supported
    frontier base models on Tinker (Qwen3.5/3.6/3.8/3, Kimi-K3.1/K2.5, DeepSeek-V4/V4.1, GPT-OSS,
    Nemotron-3) so ``serve_tinker_openai.py`` and teacher harvesters get full tool-calling and
    reasoning-channel support. Falls back to ``sampling_client.get_tokenizer()`` for unknown models.
    """
    hint = str(model_name or getattr(sampling_client, '_base_model', '') or '').lower()
    if 'inkling' in hint:
        from tml_renderers.renderers import Inkling, Inkling2

        renderer = Inkling2() if 'inkling-2' in hint or 'inkling2' in hint else Inkling()
        return renderer, renderer.tokenizer

    renderer_cls_name: str | None = None
    if 'qwen3.8' in hint or 'qwen38' in hint:
        renderer_cls_name = 'Qwen38'
    elif 'qwen3.5' in hint or 'qwen3.6' in hint or 'qwen35' in hint:
        renderer_cls_name = 'Qwen35'
    elif 'qwen3' in hint:
        renderer_cls_name = 'Qwen3'
    elif 'kimi-k3.1' in hint or 'kimi_k31' in hint or 'kimik31' in hint:
        renderer_cls_name = 'KimiK31Pro'
    elif 'kimi-k2.5' in hint or 'kimi-k2.6' in hint:
        renderer_cls_name = 'KimiK25'
    elif 'deepseek-v4.1' in hint or 'deepseek_v41' in hint:
        renderer_cls_name = 'DeepSeekV41'
    elif 'deepseek-v4' in hint:
        renderer_cls_name = 'DeepSeekV4'
    elif 'gpt-oss' in hint or 'gptoss' in hint:
        renderer_cls_name = 'GptOss'
    elif 'nemotron-3' in hint or 'nemotron3' in hint:
        renderer_cls_name = 'Nemotron3VL' if '-vl-' in hint else 'Nemotron3'

    if renderer_cls_name is not None:
        try:
            import tml_renderers.renderers as _tr_renderers

            cls = getattr(_tr_renderers, renderer_cls_name, None)
            if cls is not None:
                renderer = cls()
                return renderer, renderer.tokenizer
        except Exception:
            pass

    try:
        return None, sampling_client.get_tokenizer()
    except RuntimeError:
        from tml_renderers.renderers import Inkling2

        renderer = Inkling2()
        return renderer, renderer.tokenizer


def _render_tinker_prompt_ids(
    messages: Sequence[dict[str, Any]],
    tokenizer: Any,
    *,
    renderer: Any | None = None,
    reasoning: str | None = None,
) -> list[int]:
    """Render an assistant answer prefix; optional fixed reasoning is context, never a scored option."""
    if renderer is not None:
        from tml_renderers import chat as tr_chat, tinker as tr_tinker

        if reasoning is not None:
            # Let the renderer encode native reasoning/text channel boundaries. A
            # sentinel is rendered offline then removed before any model request.
            # Literal <think> tags inside text are not Inkling reasoning tokens.
            sentinel = "NATLANG_ANSWER_BOUNDARY_6a2f9c81"
            ml = tr_chat.MessageList.from_openai_chat_dicts(list(messages) + [{
                'role': 'assistant', 'reasoning_content': reasoning, 'content': sentinel,
            }])
            examples = renderer.render_for_sft(ml)
            if not examples:
                raise ValueError('renderer produced no fixed-reasoning answer prefix')
            mi, _weights = tr_tinker.training_example_to_tinker_model_input_and_weights(examples[-1])
            ids = [int(t) for chunk in mi.chunks for t in chunk.tokens]
            marker = _encode_tinker_text(tokenizer, sentinel)
            for start in range(len(ids) - len(marker), -1, -1):
                if ids[start:start + len(marker)] == marker:
                    if not start or ids[start - 1] != int(tokenizer.encode_special('content_text')):
                        raise ValueError('fixed-reasoning prefix does not end at the native answer channel')
                    return ids[:start]
            raise ValueError('renderer did not preserve the answer boundary sentinel')
        ml = tr_chat.MessageList.from_openai_chat_dicts(list(messages))
        spans, _parser = renderer.render_for_completion(ml)
        mi = tr_tinker.token_spans_to_tinker_model_input(spans)
        prompt_ids = [int(t) for chunk in mi.chunks for t in chunk.tokens]
        # Inkling2.render_for_completion ends at <|end_message|>; open the assistant text channel
        # (<|message_model|><|content_text|>) so option label logprobs score the answer, not a malformed header.
        if hasattr(tokenizer, 'encode_special'):
            try:
                msg_tok = int(tokenizer.encode_special('message_model'))
                txt_tok = int(tokenizer.encode_special('content_text'))
                if len(prompt_ids) < 2 or prompt_ids[-2:] != [msg_tok, txt_tok]:
                    prompt_ids.extend([msg_tok, txt_tok])
            except Exception as exc:
                raise ValueError('cannot open the native assistant answer channel') from exc
        return prompt_ids
    if reasoning is not None:
        raise ValueError('fixed reasoning requires a native chat renderer')
    if hasattr(tokenizer, 'apply_chat_template'):
        try:
            rendered = tokenizer.apply_chat_template(
                list(messages), tokenize=True, add_generation_prompt=True,
            )
            if isinstance(rendered, dict):
                rendered = rendered.get('input_ids', [])
            if hasattr(rendered, 'tolist'):
                rendered = rendered.tolist()
            if isinstance(rendered, list) and rendered and isinstance(rendered[0], list):
                rendered = rendered[0]
            if isinstance(rendered, list) and rendered:
                return [int(t) for t in rendered]
        except Exception:
            prompt_text = tokenizer.apply_chat_template(
                list(messages), tokenize=False, add_generation_prompt=True,
            )
            return _encode_tinker_text(tokenizer, str(prompt_text))
    prompt_text = '\n'.join(f"{m['role']}: {m['content']}" for m in messages) + '\nassistant: '
    return _encode_tinker_text(tokenizer, prompt_text)


def score_rows_with_tinker(
    rows: Sequence[dict[str, Any]],
    sampling_client: Any,
    tokenizer: Any,
    *,
    renderer: Any | None = None,
    labels: Sequence[str] | None = None,
    temperature: float = 1.0,
    teacher_model: str = TINKER_FREE_MODEL,
    max_in_flight: int = 32,
    only_missing_probs: bool = False,
    model_input_cls: Any | None = None,
) -> list[dict[str, Any]]:
    """Score prepared decision rows with exact option log-likelihoods via Tinker ``SamplingClient.compute_logprobs``.

    Each option label ``code`` is scored by evaluating ``log P(code_ids | prompt_ids)`` with
    ``prompt_logprobs_last_n=len(code_ids)``. Prefix caching reuses the shared prompt prefill across all ``K``
    options, and exact logprobs avoid top-k truncation or multi-token label distortion.
    """
    import train_decision_head as tdh

    if temperature <= 0.0 or not math.isfinite(temperature):
        raise ValueError(f'temperature must be positive and finite, got {temperature}')
    if model_input_cls is None:
        import tinker
        model_input_cls = tinker.ModelInput

    max_k = max((len(r['options']) for r in rows), default=2)
    if labels is not None:
        code_list = list(labels)
    else:
        code_list = []
        seen_ids: set[int] = set()
        for code in tdh.candidate_label_codes():
            cids = _encode_tinker_text(tokenizer, code)
            if len(cids) == 1 and cids[0] not in seen_ids:
                seen_ids.add(cids[0])
                code_list.append(code)
            if len(code_list) >= max(255, max_k):
                break
        if len(code_list) < max_k:
            code_list = tdh.candidate_label_codes()
    if len(code_list) < max_k:
        raise ValueError(f'label list yielded {len(code_list)} codes, need {max_k}')

    out: list[dict[str, Any] | None] = [None] * len(rows)
    pending_idx: list[int] = []
    for idx, row in enumerate(rows):
        if only_missing_probs and isinstance(row.get('probabilities'), list) and len(row['probabilities']) == len(row.get('options') or []):
            out[idx] = attach_teacher_labels(row, [float(p) for p in row['probabilities']], teacher_model='upstream_soft_probs')
        else:
            pending_idx.append(idx)

    # Pre-encode label token sequences once.
    code_token_cache: dict[str, list[int]] = {}
    inflight_limit = max(1, int(max_in_flight))
    # Queue of (row_idx, opt_idx, n_code_tokens, future)
    queue: list[tuple[int, int, int, Any]] = []
    row_logprobs: dict[int, list[float | None]] = {}
    row_remaining: dict[int, int] = {}
    scored_count = 0
    total_pending = len(pending_idx)

    def _drain_one() -> None:
        nonlocal scored_count
        row_idx, opt_idx, n_toks, fut = queue.pop(0)
        if hasattr(fut, 'result'):
            try:
                lp_seq = fut.result(timeout=180.0)
            except TypeError as exc:
                if 'timeout' not in str(exc):
                    raise
                lp_seq = fut.result()
        else:
            lp_seq = fut
        tail = [float(x) for x in lp_seq[-n_toks:] if x is not None]
        if len(tail) != n_toks:
            raise RuntimeError(
                f'Tinker compute_logprobs returned {len(tail)} finite tail logprobs for {n_toks} option tokens'
            )
        row_logprobs[row_idx][opt_idx] = float(sum(tail))
        row_remaining[row_idx] -= 1
        if row_remaining[row_idx] == 0:
            lps = [float(v) for v in row_logprobs.pop(row_idx)]
            del row_remaining[row_idx]
            probs = F.softmax(torch.tensor(lps, dtype=torch.float32) / float(temperature), dim=0).tolist()
            out[row_idx] = attach_teacher_labels(rows[row_idx], probs, teacher_model=teacher_model)
            scored_count += 1
            if scored_count == total_pending or scored_count % 50 == 0:
                print(json.dumps({'event': 'tinker_teacher_progress', 'scored': scored_count, 'total': total_pending}), flush=True)

    for row_idx in pending_idx:
        row = rows[row_idx]
        messages, used_codes, _perm = tdh.render_label_decision_prompt(
            row['messages'], row['options'], code_list, perm=None,
        )
        prompt_ids = _render_tinker_prompt_ids(messages, tokenizer, renderer=renderer)
        k = len(used_codes)
        row_logprobs[row_idx] = [None] * k
        row_remaining[row_idx] = k
        for opt_idx, code in enumerate(used_codes):
            code_ids = code_token_cache.get(code)
            if code_ids is None:
                code_ids = _encode_tinker_text(tokenizer, code)
                if not code_ids:
                    raise ValueError(f'label code {code!r} tokenized to empty sequence')
                code_token_cache[code] = code_ids
            mi = model_input_cls.from_ints(prompt_ids + code_ids)
            fut = sampling_client.compute_logprobs(mi, prompt_logprobs_last_n=len(code_ids))
            queue.append((row_idx, opt_idx, len(code_ids), fut))
            while len(queue) >= inflight_limit:
                _drain_one()

    while queue:
        _drain_one()

    return [r for r in out if r is not None]


# --------------------------------------------------------------------------- CLI


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description='Score decision rows with a local HF, llama-server, or Tinker teacher.')
    p.add_argument('--in-jsonl', required=True, help='Input unified decision JSONL')
    p.add_argument('--out-jsonl', required=True, help='Output JSONL with teacher_probabilities (+ optional teacher_hidden_b64)')
    p.add_argument('--teacher-model', default=None, help='Local HF teacher directory/model ID (e.g. LiquidAI/d1-2B)')
    p.add_argument('--base-model', default=None,
                   help='Optional base LFM3-1.7B HF directory for text-only LiquidAI/d1-2B loading')
    p.add_argument('--llama-server-url', default=None, help='Local llama-server base URL (e.g. http://127.0.0.1:8080)')
    p.add_argument('--tinker-base-model', default=None,
                   help=f'Tinker base model ID for soft-prob scoring (e.g. {TINKER_FREE_MODEL})')
    p.add_argument('--tinker-model-path', default=None,
                   help='Tinker sampler weights path (tinker://<run>/sampler_weights/<name>) for soft-prob scoring')
    p.add_argument('--tinker-key-file', default=None, help='Path to Tinker API key file (default: env TINKER_API_KEY or ~/tinker)')
    p.add_argument('--tinker-concurrency', type=int, default=32, help='Max concurrent Tinker compute_logprobs RPCs (default 32)')
    p.add_argument('--temperature', type=float, default=1.0, help='Teacher softmax temperature (default 1.0)')
    p.add_argument('--save-hidden', action='store_true',
                   help='Save final-token pre-lm_head hidden vector as compact teacher_hidden_b64 (HF backend)')
    p.add_argument('--hidden-dtype', default='float16', choices=('float16', 'bfloat16', 'float32'),
                   help='Storage dtype for teacher_hidden_b64 (default float16, 4 KiB/row at D=2048)')
    p.add_argument('--device', default='cpu', help='Device for HF teacher scoring (default cpu)')
    p.add_argument('--dtype', default='bfloat16', choices=('bfloat16', 'float16', 'float32'))
    p.add_argument('--max-options', type=int, default=255)
    p.add_argument('--top-logprobs', type=int, default=64)
    p.add_argument('--batch-size', type=int, default=8, help='Batch size for D1Model.system_one_batch (default 8)')
    p.add_argument('--only-missing-probs', action='store_true',
                   help='Copy existing row probabilities as teacher_probabilities and only run teacher on rows lacking them')
    p.add_argument('--trust-remote-code', action='store_true', help='Pass trust_remote_code=True for custom d1 HF models')
    return p.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> dict[str, Any]:
    args = parse_args(argv)
    use_tinker = bool(args.tinker_base_model or args.tinker_model_path)
    backends = int(bool(args.teacher_model)) + int(bool(args.llama_server_url)) + int(use_tinker)
    if backends != 1:
        raise ValueError(
            'Specify exactly one backend: --teacher-model (HF), --llama-server-url, or --tinker-base-model/--tinker-model-path'
        )

    rows: list[dict[str, Any]] = []
    with open(args.in_jsonl, encoding='utf-8') as handle:
        for line in handle:
            line = line.strip()
            if line:
                rows.append(json.loads(line))

    if use_tinker:
        if args.save_hidden:
            raise ValueError('--save-hidden requires the local HF --teacher-model backend')
        import tinker
        os.environ['TINKER_API_KEY'] = load_tinker_api_key(args.tinker_key_file)
        sc = tinker.ServiceClient()
        sampler_fut = sc.create_sampling_client(
            model_path=args.tinker_model_path,
            base_model=None if args.tinker_model_path else (args.tinker_base_model or TINKER_FREE_MODEL),
        )
        if hasattr(sampler_fut, 'result'):
            try:
                sampling_client = sampler_fut.result(timeout=120.0)
            except TypeError as exc:
                if 'timeout' not in str(exc):
                    raise
                sampling_client = sampler_fut.result()
        else:
            sampling_client = sampler_fut
        teacher_name = str(args.tinker_model_path or args.tinker_base_model or TINKER_FREE_MODEL)
        renderer, tokenizer = load_tinker_renderer_and_tokenizer(sampling_client, args.tinker_base_model or teacher_name)
        scored = score_rows_with_tinker(
            rows,
            sampling_client,
            tokenizer,
            renderer=renderer,
            temperature=args.temperature,
            teacher_model=teacher_name,
            max_in_flight=args.tinker_concurrency,
            only_missing_probs=bool(args.only_missing_probs),
        )
        backend_name = 'tinker'
    elif args.llama_server_url:
        if args.save_hidden:
            raise ValueError('--save-hidden requires the local HF --teacher-model backend')
        scored = score_rows_with_llama_server(
            rows,
            args.llama_server_url,
            temperature=args.temperature,
            top_logprobs=args.top_logprobs,
            teacher_model=args.teacher_model or 'llama-server',
        )
        backend_name = 'llama-server'
    else:
        from transformers import AutoModelForCausalLM, AutoTokenizer

        dt_map = {'bfloat16': torch.bfloat16, 'float16': torch.float16, 'float32': torch.float32}
        d1_engine = None
        if args.trust_remote_code and not args.save_hidden:
            d1_engine = _load_d1_system_one_engine(
                args.teacher_model,
                base_model=args.base_model,
                device=args.device,
                dtype=dt_map[args.dtype],
            )
        if d1_engine is not None:
            scored = score_rows_with_d1_system_one(
                rows,
                d1_engine,
                batch_size=args.batch_size,
                teacher_model=args.teacher_model,
                only_missing_probs=bool(args.only_missing_probs),
            )
        else:
            tokenizer = AutoTokenizer.from_pretrained(args.teacher_model, trust_remote_code=args.trust_remote_code)
            model = AutoModelForCausalLM.from_pretrained(
                args.teacher_model,
                dtype=dt_map[args.dtype],
                trust_remote_code=args.trust_remote_code,
            ).to(args.device)
            model.eval()
            scored = score_rows_with_hf_teacher(
                rows,
                model,
                tokenizer,
                temperature=args.temperature,
                save_hidden=args.save_hidden,
                hidden_dtype=args.hidden_dtype,
                teacher_model=args.teacher_model,
                device=args.device,
            )
        backend_name = 'hf'

    out_path = Path(args.out_jsonl)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, 'w', encoding='utf-8') as handle:
        for row in scored:
            handle.write(json.dumps(row, ensure_ascii=False) + '\n')

    summary = {
        'event': 'decision_teacher_scored',
        'in_jsonl': str(args.in_jsonl),
        'out_jsonl': str(out_path),
        'rows': len(scored),
        'save_hidden': bool(args.save_hidden),
        'hidden_dtype': args.hidden_dtype if args.save_hidden else None,
        'backend': backend_name,
    }
    print(json.dumps(summary, sort_keys=True), flush=True)
    return summary


if __name__ == '__main__':
    main()
