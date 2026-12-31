#!/usr/bin/env python3
"""Serve one exact native shared-state checkpoint as a rollout actor."""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'training/neuralese'))

from natlang_neuralese.common.hashing import sha256_file_hex_cached
from natlang_neuralese.serve import load_native_engine
from natlang_neuralese.serve.http import serve

# n-gram speculative chain length (--sglang-spec-draft; 0 = off). Off: on Pop at 16 running, D=8 accepted 1.87 tokens a step and gained ~4% (noise), DECISIONS 2026-11-18.
SPEC_DRAFT = 0


# the front's request threads: natlang_neuralese.common.host_heap (one mechanism for every many-threaded process)
from natlang_neuralese.common.host_heap import bound_host_heap  # noqa: E402


def build_parser():
    """The server's flags (also read by check_sglang_adapter_parity.py, so its SGLang launch stays the server's)."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--checkpoint', type=Path, required=True)
    parser.add_argument('--checkpoint-sha256', required=True)
    parser.add_argument('--base', type=Path, help='exact source snapshot for native restoration')
    parser.add_argument('--native-participant', help='named model within a shared native checkpoint')
    parser.add_argument('--native-actor-view', type=Path, help='optional exact source-bound compact actor receipt')
    parser.add_argument('--native-actor-view-sha256')
    parser.add_argument('--transport-receipt',type=Path)
    parser.add_argument('--transport-receipt-sha256')
    parser.add_argument('--transport-view-receipt',type=Path)
    parser.add_argument('--transport-view-receipt-sha256')
    parser.add_argument('--transport-recovery-receipt',type=Path)
    parser.add_argument('--transport-recovery-receipt-sha256')
    parser.add_argument('--training-source-sha256')
    parser.add_argument('--transport-scope',choices=('independent-recovery','diagnostic-local-pin','rl-controller-pin'))
    parser.add_argument('--actor-export-format',help='bind this exact-weights export format in the receipt and every capture (an actor on another device: the learner guards the engine mismatch)')
    parser.add_argument('--prompt-rendering', choices=('full', 'program-header'), default='full')
    parser.add_argument('--prefill-tokens', type=int, default=None,
                        help='native prompt-forward chunk size (default: 2048 on GPUs <=12 GiB, otherwise 8192)')
    parser.add_argument('--device', default='cuda')
    parser.add_argument('--prefix-cache-gb', type=float, default=2.0, help='native prompt-prefix cache budget; 0 disables')
    parser.add_argument('--prefix-block', type=int, default=None, help='native prefill cache grid (default: existing prefill chunk size)')
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8097)
    parser.add_argument('--sdpa-backend', choices=['default', 'flash', 'math'], default='default')
    parser.add_argument('--threads', type=int, default=4)
    parser.add_argument('--store-dir', type=Path, help='durable actor block store retained across interrupted leases')
    parser.add_argument('--adapter-release', type=Path,
                        help='a program fit (`tune.build` output: result.json, artifacts/, states/): its adapter stack is '
                             'imported into the store and applied to every request that names no adapters; the policy '
                             'binding records it (held_eval policy id CHECKPOINT+ADAPTERS)')
    parser.add_argument('--adapter-scale', type=float, default=1.0, help='scale of the --adapter-release stack')
    parser.add_argument('--engine', choices=('native', 'sglang', 'auto'), default='native',
                        help='sglang: ordinary-token turns generate on the SGLang fork, the rest on the native engine '
                             '(serve/sglang_actor.py); auto/sglang auto-switches to native when --position-memory-dir is active')
    parser.add_argument('--sglang-python', help="the fork's Python (default: training/neuralese/sglang-fork.json python)")
    parser.add_argument('--sglang-port', type=int, help='port of the SGLang server (default: --port + 1000)')
    # SGLang's pools are sized from need: requests x context, radix-shared; the memory fraction is only a ceiling.
    # Collection throughput (2026-11-12, plans/neuralese/ACTOR_THROUGHPUT_20261112.md): decode on the GB10 is bound by
    # memory bandwidth, weights once per step plus every running sequence's KV (RL prompts average 11.5k tokens), so the
    # actor serves as many concurrent sequences as the collector offers, with a KV pool big enough that the radix cache
    # keeps every live episode's history (an evicted history is prefilled again on the next call).
    parser.add_argument('--sglang-max-running', type=int, default=128, help='concurrent sequences on SGLang')
    parser.add_argument('--sglang-context', type=int, default=131072, help='longest prompt + reply in tokens (the model has 262144 positions; 131072 makes compaction rare)')
    # Absolute sizing (shared GB10): SGLang keeps (1 - fraction) of the memory free at its start as headroom and sizes the
    # KV pool from the rest, so a fixed fraction either shrank the pool when other jobs held memory (0.4 with 82 GB free
    # gave 332k of 524k tokens) or, high, let the first actor take everything behind the ledger's back. --sglang-kv-gb
    # fixes the pool in GB (tokens from the export's KV bytes per token) and derives the fraction from the memory free
    # at launch, so SGLang holds about weights + KV + ~6 GB. Ledger budget: --sglang-kv-gb + 24 (measured: SGLang 23 GB at
    # 16 GB KV; the front ~14 GB once a native endpoint such as write_text reloads the native model, as episodes do).
    parser.add_argument('--sglang-kv-gb', type=float, default=12.0,
                        help='KV pool size in GB (default 12: ~530k BF16 or ~1.07M FP8 tokens of LFM3-1.7B); '
                             'ledger budget = this + 24')
    parser.add_argument('--sglang-max-total-tokens', type=int,
                        help='KV pool tokens instead of --sglang-kv-gb')
    parser.add_argument('--sglang-mem-fraction', type=float,
                        help='explicit SGLang mem-fraction-static (default: derived from --sglang-kv-gb and the free '
                             'memory at launch)')
    parser.add_argument('--sglang-kv-cache-dtype', default='auto', choices=('fp8_e4m3', 'auto'),
                        help='KV cache dtype (auto: the model dtype, BF16). FP8 halves the bytes every decode step reads '
                             'per context token; the learner recomputes logprobs and corrects the gap with TIS')
    parser.add_argument('--sglang-weight-dtype', default='bfloat16', choices=('bfloat16', 'fp8'),
                        help='SGLang linear weight precision (async-train §3): bfloat16 (default, required for held eval '
                             'and GRPO) or fp8 (SFT collection actors only: online FP8 projections, per-channel scales; '
                             'conv states and the tied embedding/LM head stay BF16). Served as BF16, with a '
                             'sglang_weight_dtype_fallback event, on GPUs below sm_89 (A100) or a fork without '
                             'NATLANG_FP8_WEIGHTS')
    parser.add_argument('--sglang-mamba-strategy', default='extra_buffer', choices=('extra_buffer', 'no_buffer'),
                        help='radix cache for the conv/recurrent state: extra_buffer also keeps the state every track '
                             'interval, so a prompt can reuse a prefix that ends inside an earlier sequence (Pop, FP8 KV, '
                             '16 recorded call pairs: cold vs warm-prefix logprobs |d| 0.041 mean against 0.047 no_buffer, '
                             '99%% of the prefix hit)')
    parser.add_argument('--sglang-adapter-slots', type=int, default=4,
                        help='resident native adapter stacks on SGLang (0 opts out: adapted turns run on the native '
                             'engine); batches without an adapted request replay the base-only decode graph')
    parser.add_argument('--sglang-adapter-rank', type=int,
                        help='largest summed adapter rank per SGLang module and slot (default: 32, raised to what '
                             "--adapter-release's stack needs: the fused qkv_proj of a rank-16 fit over every LFM3 "
                             'family sums to 48, which a smaller slot sends to the native engine)')
    parser.add_argument('--sglang-shared-basis',
                        help='optional shared-basis safetensors ({module}.U, {module}.V) for concurrent [R, R] C-core '
                             'adapter slots on SGLang (requires NATLANG_SHARED_BASIS_BCA)')
    parser.add_argument('--sglang-shared-basis-slots', type=int, default=None,
                        help='concurrent [R, R] shared-basis core slots on SGLang (default: max(8, --sglang-adapter-slots) '
                             'whenever --sglang-shared-basis or SGLang T3 compiler state is active; 0 opts out)')
    parser.add_argument('--sglang-projection', choices=('native', 'vendor'), default='vendor',
                        help="LFM3 projections on SGLang: the learner's invariant native kernel, or one fused vendor "
                             'BF16 GEMM (fp32 accumulate; the learner corrects the gap with importance weights)')
    parser.add_argument('--sglang-memory-saver', action=argparse.BooleanOptionalAction, default=None,
                        help="SGLang --enable-memory-saver (torch_memory_saver): auto-enabled when torch_memory_saver "
                             'is importable (--no-sglang-memory-saver opts out); allocation only, no numerics change')
    parser.add_argument('--sglang-head-logits', choices=('fp32', 'bf16'), default='fp32',
                        help="LM-head logits precision on SGLang: fp32 (default, --enable-fp32-lm-head: the head GEMM "
                             'leaves FP32 logits, as the native engine and the learner read them) or bf16 (rounded to '
                             'BF16: a logit near |20| moves in steps of 0.125, per-token log-probs by up to ~0.06 nats)')
    parser.add_argument('--sglang-overlap-schedule', action=argparse.BooleanOptionalAction, default=None,
                        help="SGLang's overlapped scheduler: strictly OFF by default (overlapped scheduling corrupted "
                             '2-6%% of RL turns); enabled ONLY when explicitly requested via --sglang-overlap-schedule')
    # Hybrid SWA KV (fork NATLANG_HYBRID_SWA_KV): LFM3's 5 sliding layers keep only their 256-token window in SGLang's
    # SWA pool, the 6 full layers every token (12 of 22 KB a token in BF16). The SWA pool holds swa-ratio x the full
    # pool's tokens: the running requests' windows, prefill chunks in flight and the radix cache's window tails.
    parser.add_argument('--sglang-swa-ratio', type=float, default=0.1,
                        help="SWA-pool tokens per full-pool token (SGLang --swa-full-tokens-ratio) on a fork with "
                             "hybrid SWA KV")
    parser.add_argument('--sglang-full-kv', action='store_true',
                        help='opt out of hybrid SWA KV: every attention layer keeps full-length KV '
                             '(--disable-hybrid-swa-memory)')
    # Speculative decoding (fork NATLANG_SPECULATIVE_NGRAM): each request's next tokens are drafted from n-grams of its
    # own context and recent replies (agentic replies copy files, tool output and code) and verified in one forward;
    # standard speculative sampling, so the sampled law and the natlang records are the plain decode's.
    parser.add_argument('--sglang-spec-draft', type=int, default=SPEC_DRAFT,
                        help='n-gram speculative chain length per decode step (0 opts out; a fork without '
                             'NATLANG_SPECULATIVE_NGRAM serves without it)')
    parser.add_argument('--sglang-arg', action='append', default=[], help='extra sglang.launch_server argument')
    parser.add_argument('--hf-export-dir', type=Path, help='HF export cache (default: <store-dir or checkpoint dir>/sglang-hf/<sha>)')
    parser.add_argument('--t3-share-sglang-engine', action=argparse.BooleanOptionalAction, default=None,
                        help='use SGLang native-state capture and one resident LFM3 for compiler serving '
                             '(default: on when --engine sglang and --t3-compiler-state is active; '
                             '--no-t3-share-sglang-engine opts out)')
    parser.add_argument('--t3-compiler-state', type=Path, default=None,
                        help='optional T2 learner-state.pt or best-compiler-state.pt to co-host '
                             'POST /v1/natlang/compile-site and GET /v1/natlang/compile-site/health sharing engine.store')
    parser.add_argument('--t3-kb', type=Path, default=None,
                        help='optional ScopedExperienceKB SQLite DB for co-hosted T3 HKB retrieval')
    parser.add_argument('--t3-immutable-kb', action='store_true', help='open published read-only KB snapshots without WAL writes')
    parser.add_argument('--t3-kb-index', choices=('auto', 'ivf', 'exact', 'hnsw'), default='auto',
                        help='scoped experience KB index (default: auto -> exact for <2000 records, ivf for >=2000)')
    parser.add_argument('--t3-writer-snapshot', type=Path, default=None,
                        help='exact local PPLX writer model snapshot for offline serving')
    parser.add_argument('--t3-kb-admission-rows', type=Path, default=None,
                        help='pool rows JSONL for fail-closed HeldAdmission when --t3-kb is set')
    parser.add_argument('--t3-seed-kb', type=Path, default=None,
                        help='optional pre-embedded 000000002 spatial SeedKnowledgeBase SQLite DB for co-hosted T3 retrieval')
    parser.add_argument('--t3-seed-kb-scopes', nargs='+', default=['agentic'],
                        help='scopes queried in --t3-seed-kb (default: agentic)')
    parser.add_argument('--t3-seed-kb-index', default='ivf', choices=('ivf', 'exact', 'hnsw'),
                        help='index mode for --t3-seed-kb (default: ivf)')
    parser.add_argument('--t3-native-query-projector', type=Path, default=None,
                        help='optional distilled native_query_projector.pt for co-hosted T3 HKB retrieval')
    parser.add_argument('--t3-kb-rollout-log', type=Path, default=None,
                        help='optional JSONL log path recording T3 KB retrieval/variational rollouts and delayed outcomes')
    parser.add_argument('--t3-release-root', type=Path, default=None,
                        help='compiled-site release cache dir when --t3-compiler-state is set '
                             '(default: <store-dir or checkpoint dir>/t3-releases)')
    parser.add_argument('--t3-device', default=None,
                        help='device for co-hosted T3 compiler (default: cpu with --engine sglang so it does not '
                             'compete for SGLang VRAM; --device with --engine native to share the loaded engine)')
    parser.add_argument('--decision-head', type=Path, default=None,
                        help='optional trained Decision Head run dir (containing decision_head.json + '
                             'decision_lora.safetensors) or decision_head.json file; registers the switchable '
                             'Decision LoRA into engine.store and advertises GET /v1/natlang/decision-head')
    parser.add_argument('--vision-bridge', type=Path, default=None,
                        help='optional trained vision-bridge.pt checkpoint enabling inline image_url parts on '
                             '--engine native and --engine sglang (native SGLang vision splicing + visual-presence-gated '
                             'LoRA on forks advertising NATLANG_MULTIMODAL_IMAGES; co-hosted native fallback on older forks)')
    parser.add_argument('--vl-base', type=Path, default=None,
                        help='optional local LFM3-VL-2B snapshot directory for --vision-bridge '
                             '(default: resolve_vl_base())')
    parser.add_argument('--vision-bridge-strict-sha', action='store_true', default=False,
                        help='refuse --vision-bridge when its recorded target_policy_sha256 differs from '
                             '--checkpoint-sha256')
    parser.add_argument('--position-memory-dir', type=Path, default=None,
                        help='optional train_lattice_position_memory.py export directory (position-memory.pt + '
                             'lattice_kb.pt + kv_editor.pt + control_projector.pt + source_writer.pt) enabling live '
                             'per-token 4-channel Shared Graded Lattice Position-Memory inference (under --engine sglang, '
                             'turns route explicitly to the co-hosted native engine when the worker lacks full channel parity)')
    parser.add_argument('--position-memory-scope', default=None,
                        help='optional KB scope inside --position-memory-dir (default: first scope in KB)')
    parser.add_argument('--position-memory-top-k', type=int, default=None,
                        help='optional retrieval top-k override for --position-memory-dir')
    parser.add_argument('--position-memory-threshold', type=float, default=None,
                        help='optional retrieval cosine threshold override for --position-memory-dir')
    parser.add_argument('--position-memory-index', choices=('exact', 'ivf'), default=None,
                        help='optional KB index override for --position-memory-dir')
    parser.add_argument('--position-memory-strict-identity', action='store_true', default=False,
                        help='refuse --position-memory-dir when its decoder_identity does not match --checkpoint-sha256')
    parser.add_argument('--inkling-steering', type=Path, default=None,
                        help='optional Inkling KB steering bank (steering_bank.jsonl), codebook checkpoint '
                             '(codebook-step-*.pt), or directory containing them for live T3 steering injection')
    parser.add_argument('--no-inkling-steering', action='store_true', default=False,
                        help='opt out of Inkling KB steering (overrides --adaptation-manifest / --inkling-steering)')
    parser.add_argument('--auto-discover-adaptation', action=argparse.BooleanOptionalAction, default=None,
                        help='explicitly opt in to auto-discovering T3 JIT, HKB overlay, seed KB, native query projector, '
                             'position-memory, and calibrated decision head from the filesystem (default: STRICTLY OFF so '
                             'held evaluations and unadorned baseline runs never silently load arbitrary alphabetical '
                             'artifacts; pass --adaptation-manifest PATH for pinned adaptation stacks or explicit CLI flags)')
    parser.add_argument('--adaptation-manifest', type=Path, default=None,
                        help='explicit pinned JSON manifest specifying exact adaptation artifact paths '
                             '(t3_compiler_state, t3_kb, t3_seed_kb, t3_native_query_projector, t3_kb_rollout_log, '
                             'sglang_shared_basis, position_memory_dir, decision_head); fails closed if unreadable')
    parser.add_argument('--adaptation-domain-dir', type=Path, default=None,
                        help='optional living domain directory inspected when --auto-discover-adaptation is explicitly set')
    parser.add_argument('--no-t3', action='store_true', default=False,
                        help='opt out of T3 Compile-Site JIT & HKB (overrides --auto-discover-adaptation / --t3-*)')
    parser.add_argument('--no-position-memory', action='store_true', default=False,
                        help='opt out of Position-Memory + FFN HyperLoRA (overrides --auto-discover-adaptation / --position-memory-dir)')
    parser.add_argument('--no-decision-head', action='store_true', default=False,
                        help='opt out of calibrated Decision Head (overrides --auto-discover-adaptation / --decision-head)')
    return parser


def resolve_auto_discover_adaptation(args) -> bool:
    """Resolve effective ``--auto-discover-adaptation``.

    Strictly OFF by default so held evaluations and unadorned baseline runs NEVER silently load
    arbitrary alphabetical filesystem artifacts. Enabled ONLY when explicitly opted in via
    ``--auto-discover-adaptation`` (use ``--adaptation-manifest PATH`` or explicit CLI flags for
    reproducible pinned adaptation stacks).
    """
    explicit = getattr(args, 'auto_discover_adaptation', None)
    if explicit is not None:
        return bool(explicit)
    return False


def resolve_sglang_shared_basis_slots(args) -> int:
    """Resolve effective ``--sglang-shared-basis-slots``: explicit value (``0`` opts out), or
    ``max(8, --sglang-adapter-slots)`` whenever ``--sglang-shared-basis`` or SGLang T3 compiler state is active."""
    explicit = getattr(args, 'sglang_shared_basis_slots', None)
    if explicit is not None:
        return max(0, int(explicit))
    if getattr(args, 'sglang_shared_basis', None) or (
        getattr(args, 'engine', 'native') == 'sglang' and getattr(args, 't3_compiler_state', None) is not None
    ):
        adapter_slots = int(getattr(args, 'sglang_adapter_slots', 4) or 0)
        return max(8, adapter_slots)
    return 0


def resolve_t3_share_sglang_engine(args) -> bool:
    """Resolve effective ``--t3-share-sglang-engine``: explicit flag wins; otherwise ON when ``--engine sglang``
    and ``--t3-compiler-state`` is active."""
    explicit = getattr(args, 't3_share_sglang_engine', None)
    if explicit is not None:
        return bool(explicit)
    return bool(getattr(args, 'engine', 'native') == 'sglang' and getattr(args, 't3_compiler_state', None) is not None)


def resolve_sglang_overlap_schedule(args) -> bool:
    """Resolve effective ``--sglang-overlap-schedule``: strictly OFF by default (only ON when
    explicitly requested via ``--sglang-overlap-schedule``)."""
    explicit = getattr(args, 'sglang_overlap_schedule', None)
    if explicit is not None:
        return bool(explicit)
    return False


def torch_memory_saver_available(python: str | Path | None = None) -> bool:
    """Return True if ``torch_memory_saver`` is importable in the target interpreter."""
    import importlib.util
    if python is not None:
        try:
            py_path = Path(python).resolve()
            if py_path != Path(sys.executable).resolve():
                lib_dir = py_path.parent.parent / 'lib'
                if lib_dir.is_dir() and any(lib_dir.glob('python*/site-packages/torch_memory_saver*')):
                    return True
                return False
        except OSError:
            pass
    try:
        return importlib.util.find_spec('torch_memory_saver') is not None
    except Exception:
        return False


def resolve_sglang_memory_saver(args, *, python: str | Path | None = None) -> bool:
    """Resolve effective ``--sglang-memory-saver``: explicit flag wins; otherwise auto-ON when
    ``torch_memory_saver`` is importable."""
    explicit = getattr(args, 'sglang_memory_saver', None)
    if explicit is not None:
        return bool(explicit)
    return torch_memory_saver_available(python=python)


def _load_pinned_adaptation_manifest(manifest_path: Path) -> dict[str, Path | None]:
    """Load an explicit pinned ``--adaptation-manifest`` JSON file (fail-closed if missing or invalid)."""
    mpath = Path(manifest_path).expanduser().resolve()
    if not mpath.is_file():
        raise FileNotFoundError(f'Pinned adaptation manifest not found: {mpath}')
    raw = json.loads(mpath.read_text(encoding='utf-8'))
    if not isinstance(raw, dict):
        raise ValueError(f'Pinned adaptation manifest must be a JSON object: {mpath}')
    section = raw.get('artifacts') if isinstance(raw.get('artifacts'), dict) else raw
    keys = (
        't3_compiler_state',
        't3_kb',
        't3_seed_kb',
        't3_native_query_projector',
        't3_kb_rollout_log',
        'sglang_shared_basis',
        'position_memory_dir',
        'decision_head',
        'inkling_steering',
    )
    resolved: dict[str, Path | None] = {}
    for k in keys:
        val = section.get(k)
        if val is None or str(val).strip() == '':
            resolved[k] = None
            continue
        p = Path(str(val)).expanduser()
        if not p.is_absolute():
            p = (mpath.parent / p).resolve()
        else:
            p = p.resolve()
        if k != 't3_kb_rollout_log' and not p.exists():
            raise FileNotFoundError(f'Pinned adaptation artifact {k!r} in {mpath} does not exist: {p}')
        resolved[k] = p
    return resolved


def apply_adaptation_auto_discovery(args, checkpoint=None, *, data_nvme_root=None):
    """Apply pinned ``--adaptation-manifest`` or explicit ``--auto-discover-adaptation`` opt-in and opt-out switches.

    Unadorned baseline runs and held evaluations NEVER silently scan the filesystem for alphabetical artifacts.
    """
    no_t3 = bool(getattr(args, 'no_t3', False))
    no_pm = bool(getattr(args, 'no_position_memory', False))
    no_dh = bool(getattr(args, 'no_decision_head', False))
    discovered = None

    manifest_path = getattr(args, 'adaptation_manifest', None)
    if manifest_path is not None:
        discovered = _load_pinned_adaptation_manifest(Path(manifest_path))
    elif resolve_auto_discover_adaptation(args):
        script_dir = str(Path(__file__).resolve().parent)
        if script_dir not in sys.path:
            sys.path.insert(0, script_dir)
        from launch_evolve_local_adapted import auto_discover_adaptation_artifacts

        discovered = auto_discover_adaptation_artifacts(
            getattr(args, 'adaptation_domain_dir', None),
            checkpoint if checkpoint is not None else getattr(args, 'checkpoint', None),
            data_nvme_root=data_nvme_root,
            no_t3=no_t3,
            no_position_memory=no_pm,
            no_decision_head=no_dh,
            no_inkling_steering=bool(getattr(args, 'no_inkling_steering', False)),
        )

    if discovered is not None:
        if not no_t3:
            if getattr(args, 't3_compiler_state', None) is None:
                args.t3_compiler_state = discovered.get('t3_compiler_state')
            if getattr(args, 't3_kb', None) is None:
                args.t3_kb = discovered.get('t3_kb')
            if getattr(args, 't3_seed_kb', None) is None:
                args.t3_seed_kb = discovered.get('t3_seed_kb')
            if getattr(args, 't3_native_query_projector', None) is None:
                args.t3_native_query_projector = discovered.get('t3_native_query_projector')
            if getattr(args, 't3_kb_rollout_log', None) is None:
                args.t3_kb_rollout_log = discovered.get('t3_kb_rollout_log')
        if getattr(args, 'sglang_shared_basis', None) is None and discovered.get('sglang_shared_basis') is not None:
            args.sglang_shared_basis = str(discovered['sglang_shared_basis'])
        if not no_pm and getattr(args, 'position_memory_dir', None) is None:
            args.position_memory_dir = discovered.get('position_memory_dir')
        if not no_dh and getattr(args, 'decision_head', None) is None:
            args.decision_head = discovered.get('decision_head')
        if not bool(getattr(args, 'no_inkling_steering', False)) and getattr(args, 'inkling_steering', None) is None:
            args.inkling_steering = discovered.get('inkling_steering')

    if no_t3:
        args.t3_compiler_state = None
        args.t3_kb = None
        args.t3_seed_kb = None
        args.t3_native_query_projector = None
        args.t3_kb_rollout_log = None
    if no_pm:
        args.position_memory_dir = None
    if no_dh:
        args.decision_head = None
    if bool(getattr(args, 'no_inkling_steering', False)):
        args.inkling_steering = None

    return discovered


def _sglang_fork_supports_position_memory(args) -> bool:
    """Probe the configured SGLang fork via `attest_sglang_source` for `NATLANG_POSITION_MEMORY`."""
    try:
        import os

        root = Path(__file__).resolve().parents[2]
        fork_path = root / 'training/neuralese/sglang-fork.json'
        if not fork_path.is_file():
            return False
        fork = json.loads(fork_path.read_text())
        python = getattr(args, 'sglang_python', None) or fork.get('python')
        if not python or not Path(python).exists():
            return False
        backend_pythonpath = os.pathsep.join(filter(None, [
            str(root / 'training/neuralese'),
            os.environ.get('NATLANG_SGLANG_PYTHONPATH', ''),
        ]))
        source = attest_sglang_source(python, fork, backend_pythonpath, warn=False)
        return bool(source.get('position_memory'))
    except Exception:
        return False


def resolve_effective_engine(args) -> str:
    """Resolve effective serving engine, auto-switching ``auto`` or ``sglang`` to ``native`` when
    ``--position-memory-dir`` is active AND the SGLang fork lacks ``NATLANG_POSITION_MEMORY``."""
    req = str(getattr(args, 'engine', 'native') or 'native')
    pm_dir = getattr(args, 'position_memory_dir', None)
    if pm_dir is not None and req in ('auto', 'sglang'):
        if _sglang_fork_supports_position_memory(args):
            args.engine = 'sglang'
            return 'sglang'
        print(json.dumps({
            'event': 'position_memory_engine_auto_switch',
            'warning': (
                f'--position-memory-dir ({pm_dir}) is active; SGLang fork lacks NATLANG_POSITION_MEMORY '
                f'for per-token PositionReader/FFN-HyperLoRA hooks, so auto-switching --engine from {req!r} '
                "to 'native' instead of booting an unused SGLang process"
            ),
            'requested_engine': req,
            'effective_engine': 'native',
            'position_memory_dir': str(pm_dir),
        }), file=sys.stderr, flush=True)
        args.engine = 'native'
        return 'native'
    if req == 'auto':
        args.engine = 'native'
        return 'native'
    return req


def build_adaptation_stack_summary(args, *, compile_site_service=None, position_memory=None, decision_head=None, engine=None):
    """Build structured `adaptation_stack_summary` boot event enumerating every externalization pillar."""
    compiler = getattr(compile_site_service, 'compiler', None) if compile_site_service is not None else None
    scoped_kb = getattr(compiler, 'scoped_kb', None) if compiler is not None else None
    seed_kb = getattr(compiler, 'seed_kb', None) if compiler is not None else None
    inkling_steering = (
        getattr(compile_site_service, 'inkling_steering', None)
        if compile_site_service is not None else None
    ) or getattr(engine, 'inkling_steering', None)
    pm_health = (
        engine.position_memory_health()
        if engine is not None and callable(getattr(engine, 'position_memory_health', None))
        else (position_memory.health_payload() if callable(getattr(position_memory, 'health_payload', None)) else None)
    )
    pm_active = bool(position_memory is not None or (isinstance(pm_health, dict) and pm_health.get('position_memory_active')))
    pm_dir = (
        str(getattr(position_memory, 'directory', None))
        if position_memory is not None
        else (pm_health.get('position_memory_dir') if isinstance(pm_health, dict) else (
            str(args.position_memory_dir) if pm_active and getattr(args, 'position_memory_dir', None) else None
        ))
    )
    ffn_active = bool(
        (position_memory is not None and getattr(position_memory, 'ffn_lora_active', False))
        or (isinstance(pm_health, dict) and pm_health.get('ffn_lora_active', False))
    )
    ffn_rank = int(
        (getattr(position_memory, 'ffn_lora_rank', 0) if position_memory is not None else 0)
        or (pm_health.get('ffn_lora_rank', 0) if isinstance(pm_health, dict) else 0)
        or 0
    )
    sglang_slots = int(getattr(args, 'sglang_adapter_slots', 0) or 0)
    sglang_rank = getattr(args, 'sglang_adapter_rank', None)
    eff_rank = int(sglang_rank) if sglang_rank is not None else DEFAULT_ADAPTER_RANK
    return {
        'event': 'adaptation_stack_summary',
        'engine': getattr(args, 'engine', 'native'),
        'auto_discover_adaptation': resolve_auto_discover_adaptation(args),
        'adapter_slots': {
            'active': bool(getattr(args, 'engine', 'native') == 'sglang' and sglang_slots > 0),
            'slots': sglang_slots,
            'rank': eff_rank,
            'default_release': str(args.adapter_release) if getattr(args, 'adapter_release', None) else None,
        },
        't3_jit': {
            'active': compile_site_service is not None,
            'compiler_state': str(args.t3_compiler_state) if getattr(args, 't3_compiler_state', None) else None,
            'native_query_projector': str(args.t3_native_query_projector) if getattr(args, 't3_native_query_projector', None) else None,
            'opted_out': bool(getattr(args, 'no_t3', False)),
        },
        't3_kb': {
            'active': scoped_kb is not None,
            'path': str(args.t3_kb) if getattr(args, 't3_kb', None) else None,
            'index': getattr(args, 't3_kb_index', None),
        },
        't3_seed_kb': {
            'active': seed_kb is not None,
            'path': str(args.t3_seed_kb) if getattr(args, 't3_seed_kb', None) else None,
            'index': getattr(args, 't3_seed_kb_index', None),
        },
        'inkling_steering': {
            'active': inkling_steering is not None,
            'path': str(inkling_steering.source_path) if inkling_steering is not None else None,
            'opted_out': bool(getattr(args, 'no_inkling_steering', False)),
        },
        'position_memory': {
            'active': pm_active,
            'dir': pm_dir,
            'opted_out': bool(getattr(args, 'no_position_memory', False)),
        },
        'ffn_hyperlora': {
            'active': ffn_active,
            'rank': ffn_rank,
        },
        'decision_head': {
            'active': decision_head is not None,
            'path': str(args.decision_head) if getattr(args, 'decision_head', None) else None,
            'adapter': decision_head.get('adapter') if isinstance(decision_head, dict) else None,
            'opted_out': bool(getattr(args, 'no_decision_head', False)),
        },
    }


def load_position_memory_for_engine(engine, args, *, expected_checkpoint_sha256: str | None = None):
    """Load and attach an optional ``PositionMemoryRuntime`` from ``--position-memory-dir``.

    Under ``--engine sglang`` when the SGLang fork supports ``NATLANG_POSITION_MEMORY``, skips eager
    front-process CUDA loading (reclaiming ~2 GiB VRAM) and stores a lazy loader spec on ``engine``
    used only if a native fallback turn ever reloads the Python model. On older forks without
    ``NATLANG_POSITION_MEMORY``, loads on the native fallback and emits ``position_memory_sglang_hybrid_route``.
    """
    pm_dir = getattr(args, 'position_memory_dir', None)
    if pm_dir is None:
        return None
    if getattr(args, 'engine', 'native') == 'sglang' and _sglang_fork_supports_position_memory(args):
        engine._position_memory_loader = {
            'dir': str(Path(pm_dir).resolve()),
            'device': args.device,
            'scope': getattr(args, 'position_memory_scope', None),
            'top_k': getattr(args, 'position_memory_top_k', None),
            'threshold': getattr(args, 'position_memory_threshold', None),
            'index': getattr(args, 'position_memory_index', None),
            'expected_checkpoint_sha256': expected_checkpoint_sha256,
            'strict_identity': bool(getattr(args, 'position_memory_strict_identity', False)),
        }
        return None
    from natlang_neuralese.serve.position_memory import PositionMemoryRuntime

    pm = PositionMemoryRuntime.from_dir(
        pm_dir,
        engine.shared_model,
        device=args.device,
        scope=getattr(args, 'position_memory_scope', None),
        top_k=getattr(args, 'position_memory_top_k', None),
        threshold=getattr(args, 'position_memory_threshold', None),
        index=getattr(args, 'position_memory_index', None),
        expected_checkpoint_sha256=expected_checkpoint_sha256,
        strict_identity=bool(getattr(args, 'position_memory_strict_identity', False)),
    )
    engine.attach_position_memory(pm)
    if getattr(args, 'engine', 'native') == 'sglang':
        print(json.dumps({
            'event': 'position_memory_sglang_hybrid_route',
            'position_memory_dir': str(pm.directory),
            'ffn_lora_active': pm.ffn_lora_active,
            'ffn_lora_rank': pm.ffn_lora_rank,
            'reason': 'SGLang fork lacks native per-token PositionReader/FFN-HyperLoRA hooks; '
                      'turns route explicitly to the co-hosted native engine',
        }), flush=True)
    return pm


def load_vision_bridge_for_args(args, *, expected_policy_sha256: str | None = None,
                                vision_dtype=None, projector_dtype=None):
    """Load an optional ``Lfm3VisionBridge`` from ``--vision-bridge`` for ``--engine native`` or ``--engine sglang``.

    Under ``--engine sglang``, the bridge runs in the serving front to decode inline ``image_url`` data URLs into
    language-space vision embeddings spliced into SGLang's ``Lfm3Model`` (forks advertising
    ``NATLANG_MULTIMODAL_IMAGES``) or routed to the co-hosted native engine on older forks.
    """
    bridge_path = getattr(args, 'vision_bridge', None)
    if bridge_path is None:
        return None
    import torch
    from natlang_neuralese.vision.bridge import Lfm3VisionBridge

    resolved_bridge = Path(bridge_path).resolve(strict=True)
    vl_base = getattr(args, 'vl_base', None)
    return Lfm3VisionBridge.from_vl_pretrained(
        vl_model_path=str(vl_base) if vl_base is not None else None,
        bridge_checkpoint=resolved_bridge,
        device=args.device,
        vision_dtype=torch.bfloat16 if vision_dtype is None else vision_dtype,
        projector_dtype=torch.float32 if projector_dtype is None else projector_dtype,
        trainable_mode='frozen',
        expected_policy_sha256=expected_policy_sha256,
        strict_policy_sha=bool(getattr(args, 'vision_bridge_strict_sha', False)),
    )


def attach_append_only_session_renderer(engine, *, max_sessions: int = 4096):
    """Attach a Tier-1 ``AppendOnlySessionRenderer`` to ``engine`` (native or SGLang).

    Enabled by default so multi-turn agent loops keyed by ``session_id`` / ``invocation_id`` /
    ``X-NatLang-Session-ID`` / ``X-ACP-Agent-Session-ID`` reuse exact prompt token prefixes with
    prompt-injection isolation on untrusted user/tool content. Set
    ``NATLANG_APPEND_ONLY_SESSION_RENDERER=0`` to opt out.
    """
    import os

    if os.environ.get('NATLANG_APPEND_ONLY_SESSION_RENDERER', '1') == '0':
        return None
    from natlang_neuralese.serve.append_only_renderer import AppendOnlySessionRenderer

    renderer = AppendOnlySessionRenderer(engine.tokenizer, max_sessions=max_sessions)
    if hasattr(engine, 'attach_session_renderer'):
        engine.attach_session_renderer(renderer)
    else:
        engine.session_renderer = renderer
    return renderer


def main(*, store_factory=None) -> None:
    bound_host_heap()
    parser = build_parser()
    args = parser.parse_args()
    from natlang_neuralese.common.cuda_context import ensure_context
    ensure_context(args.device)   # GB10: a context can fail to create under host-memory fragmentation; retried
    if bool(args.native_actor_view) != bool(args.native_actor_view_sha256):
        parser.error('native actor view requires its exact receipt SHA-256')
    transport_values=(args.transport_receipt,args.transport_receipt_sha256,args.transport_view_receipt,
        args.transport_view_receipt_sha256,args.training_source_sha256,args.transport_scope)
    recovery_values=(args.transport_recovery_receipt,args.transport_recovery_receipt_sha256)
    if any((*transport_values,*recovery_values)) and (not all(transport_values) or args.native_actor_view or args.native_participant
            or (args.transport_scope=='independent-recovery' and not all(recovery_values))
            or (args.transport_scope!='independent-recovery' and any(recovery_values))):
        parser.error('transported actor requires all exact receipt bindings and no full-source actor view or participant')

    import torch

    torch.set_num_threads(args.threads)
    from natlang_neuralese.common.attention_backend import configure_sdpa_backend
    configure_sdpa_backend(args.sdpa_backend)
    checkpoint = args.checkpoint.resolve(strict=True)
    apply_adaptation_auto_discovery(args, checkpoint=checkpoint)
    resolve_effective_engine(args)
    bindings = [('checkpoint', checkpoint, args.checkpoint_sha256)]
    if args.native_actor_view:
        bindings.append(('actor view', args.native_actor_view.resolve(strict=True), args.native_actor_view_sha256))
    if args.transport_receipt:
        bindings.extend([('transport receipt',args.transport_receipt.resolve(strict=True),args.transport_receipt_sha256),
            ('transport view receipt',args.transport_view_receipt.resolve(strict=True),args.transport_view_receipt_sha256)])
        if args.transport_recovery_receipt:
            bindings.append(('transport recovery receipt',args.transport_recovery_receipt.resolve(strict=True),args.transport_recovery_receipt_sha256))
    for label, path, expected in bindings:
        actual = sha256_file_hex_cached(path)
        if actual != expected:
            raise ValueError(f'{label} SHA-256 mismatch: {actual} != {expected}')

    view_options = ({'actor_view': {'path': str(args.native_actor_view.resolve(strict=True)),
        'sha256': args.native_actor_view_sha256, 'bytes': args.native_actor_view.stat().st_size}}
        if args.native_actor_view else {})
    if args.transport_receipt:
        def ref(path,sha):return {'path':str(path.resolve(strict=True)),'sha256':sha,'bytes':path.stat().st_size}
        view_options={'transported_actor':{'transport':ref(args.transport_receipt,args.transport_receipt_sha256),
            'view_receipt':ref(args.transport_view_receipt,args.transport_view_receipt_sha256),
            'recovery_receipt':ref(args.transport_recovery_receipt,args.transport_recovery_receipt_sha256) if args.transport_recovery_receipt else None,
            'source_sha256':args.training_source_sha256,'scope':args.transport_scope}}
    if args.engine == 'sglang':
        from natlang_neuralese.serve.sglang_actor import SglangEngine
        view_options['engine_class'] = SglangEngine
    expected_policy_sha256 = args.training_source_sha256 if args.transport_receipt else args.checkpoint_sha256
    vision_bridge = load_vision_bridge_for_args(args, expected_policy_sha256=expected_policy_sha256)
    engine = load_native_engine(str(checkpoint), base=str(args.base) if args.base else None,
        prompt_rendering=args.prompt_rendering, participant=args.native_participant,
        device=args.device,
        prefill_tokens=args.prefill_tokens,
        vision_bridge=vision_bridge,
        **view_options)
    from natlang_neuralese.serve import configure_native_prefix_cache
    configure_native_prefix_cache(engine, args.prefix_cache_gb, args.prefix_block)
    if args.store_dir is None and (args.engine == 'sglang' or args.t3_compiler_state is not None):
        # The SGLang front hands native state to the fork as store files, and a co-hosted T3 compiler shares the store.
        import tempfile
        args.store_dir = Path(tempfile.mkdtemp(prefix='sglang-actor-store-'))
    if args.store_dir is not None:
        from natlang_neuralese.serve.store import TensorStore
        engine.store = (store_factory or TensorStore)(args.store_dir)
    compile_site_service = build_t3_compile_site_service(engine, args, checkpoint)
    # Bind learned assets while the exact native model is already resident for export.
    if args.adapter_release is not None:
        bind_adapter_release(engine, args.adapter_release, args.adapter_scale)
    decision_head = load_decision_head_for_engine(engine, getattr(args, 'decision_head', None))
    position_memory = load_position_memory_for_engine(
        engine, args, expected_checkpoint_sha256=expected_policy_sha256
    )
    if args.engine == 'sglang':
        # The native model is loaded again only when a turn SGLang cannot serve arrives (serve/sglang_actor.py); it is
        # released once exported, before the server starts (Pop's 14 GB host held both and was OOM-killed).
        launch_sglang(engine, args, checkpoint, release={
            'checkpoint': str(checkpoint), 'base': str(args.base) if args.base else None, 'device': args.device,
            'participant': args.native_participant,
            **{key: view_options[key] for key in ('actor_view', 'transported_actor') if key in view_options}})
    if args.actor_export_format:
        engine.set_actor_export({'kind': 'exact', 'format': args.actor_export_format, 'sha256': args.checkpoint_sha256})
    session_renderer = attach_append_only_session_renderer(engine)
    engine.start()
    server = serve(engine, args.host, args.port, compile_site_service=compile_site_service, decision_head=decision_head)
    adaptation_summary = build_adaptation_stack_summary(
        args,
        compile_site_service=compile_site_service,
        position_memory=position_memory,
        decision_head=decision_head,
        engine=engine,
    )
    print(json.dumps(adaptation_summary), flush=True)
    pm_boot_health = (
        engine.position_memory_health()
        if callable(getattr(engine, 'position_memory_health', None))
        else (position_memory.health_payload() if position_memory is not None else None)
    )
    print(json.dumps({'event': 'native_training_checkpoint_serving',
        'native_state': True,
        'checkpoint_sha256': args.training_source_sha256 if args.transport_receipt else args.checkpoint_sha256,
        **({'transport_view_sha256':args.checkpoint_sha256,'inference_only':True} if args.transport_receipt else {}),
        'rl_policy_binding': engine.rl_policy_binding,
        'serving_config': engine.serving_config,
        'prompt_rendering': args.prompt_rendering,
        **({'append_only_renderer': session_renderer.stats()} if session_renderer is not None else {}),
        **({'compile_site': compile_site_service.health_payload()} if compile_site_service is not None else {}),
        **({'decision_head': {k: v for k, v in decision_head.items() if k != 'labels'}} if decision_head is not None else {}),
        **({'vision_bridge': str(args.vision_bridge.resolve()),
            'vision_bridge_visual_lora_rank': int(getattr(vision_bridge, 'visual_lora_rank', 0))}
           if vision_bridge is not None else {}),
        **({'position_memory': pm_boot_health}
           if isinstance(pm_boot_health, dict) and pm_boot_health.get('position_memory_active', True) else {}),
        'listening': f'http://{server.server_address[0]}:{server.server_address[1]}'}), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        engine.stop()
        if position_memory is not None:
            position_memory.close()
        if compile_site_service is not None:
            compile_site_service.close()
            if compile_site_service.compiler.scoped_kb is not None:
                compile_site_service.compiler.scoped_kb.close()
            if compile_site_service.compiler.seed_kb is not None:
                compile_site_service.compiler.seed_kb.close()


def build_t3_compile_site_service(engine, args, checkpoint):
    """Instantiate a co-hosted Mode-P T3 ``CompiledSiteService`` sharing ``engine.store`` when
    ``--t3-compiler-state`` is configured (off by default: returns None).

    - Under ``--engine native`` (with default ``--t3-device`` matching ``--device``), reuses ``engine`` directly so no
      second model copy is loaded.
    - Under ``--engine sglang``, defaults ``--t3-device`` to ``cpu`` so T3 compilation does not compete for SGLang's
      VRAM unless ``--t3-device cuda`` is explicitly requested. When ``--sglang-shared-basis`` is unset and
      ``--sglang-shared-basis-slots > 0``, auto-exports the basis to ``<release_root>/shared_basis_fp32.safetensors``
      and binds ``args.sglang_shared_basis`` before SGLang launches.
    """
    state_path = getattr(args, 't3_compiler_state', None)
    if state_path is None:
        return None
    import torch
    from natlang_neuralese.compiler.compiled_site import CompiledSiteConfig
    from natlang_neuralese.compiler.t3_server import CompiledSiteService, load_t3_kb_and_projector, load_t3_seed_kb

    state_path = Path(state_path).resolve(strict=True)
    release_root = Path(
        getattr(args, 't3_release_root', None)
        or ((Path(args.store_dir) / 't3-releases') if getattr(args, 'store_dir', None)
            else (Path(checkpoint).parent / 't3-releases'))
    )
    release_root.mkdir(parents=True, exist_ok=True)
    explicit_share = getattr(args, 't3_share_sglang_engine', None)
    share_sglang = resolve_t3_share_sglang_engine(args)
    explicit_t3_device = getattr(args, 't3_device', None)
    if explicit_t3_device is not None:
        t3_device = explicit_t3_device
    elif share_sglang and args.engine == 'sglang':
        t3_device = args.device
    else:
        t3_device = 'cpu' if args.engine == 'sglang' else args.device
    if share_sglang and (args.engine != 'sglang' or str(t3_device) != str(args.device) or engine is None):
        if explicit_share is True:
            raise ValueError('shared compiler engine requires SGLang and matching model/compiler device')
        print(json.dumps({
            'event': 't3_share_sglang_engine_fallback',
            'reason': 'engine or device mismatch for shared SGLang compiler engine; falling back to standalone compiler',
            'engine': args.engine,
            'device': str(args.device),
            't3_device': str(t3_device),
        }), file=sys.stderr, flush=True)
        share_sglang = False
    saved_meta = torch.load(state_path, map_location='cpu', weights_only=False)
    cfg_meta = CompiledSiteConfig.from_dict(saved_meta['config'])
    scoped_kb, nqp = load_t3_kb_and_projector(
        scoped_kb_path=getattr(args, 't3_kb', None),
        kb_admission_rows=getattr(args, 't3_kb_admission_rows', None),
        native_query_projector_path=getattr(args, 't3_native_query_projector', None),
        key_dim=cfg_meta.key_dim,
        value_dim=cfg_meta.value_dim,
        device=t3_device,
        index=getattr(args, 't3_kb_index', 'auto'),
        immutable=bool(getattr(args, 't3_immutable_kb', False)),
    )
    seed_kb = load_t3_seed_kb(
        getattr(args, 't3_seed_kb', None),
        scopes=tuple(getattr(args, 't3_seed_kb_scopes', None) or ('agentic',)),
        key_dim=cfg_meta.key_dim,
        value_dim=cfg_meta.value_dim,
        index=str(getattr(args, 't3_seed_kb_index', 'ivf') or 'ivf'),
        immutable=bool(getattr(args, 't3_immutable_kb', False)),
    )
    reuse_engine = share_sglang or (args.engine == 'native' and str(t3_device) == str(args.device))
    service = CompiledSiteService.from_t2_state(
        state_path=state_path,
        checkpoint=None if reuse_engine else checkpoint,
        base=None if reuse_engine else getattr(args, 'base', None),
        release_root=release_root,
        engine=engine if reuse_engine else None,
        store=engine.store,
        policy_sha=engine.checkpoint_sha256,
        device=t3_device,
        dtype=None,
        scoped_kb=scoped_kb,
        seed_kb=seed_kb,
        native_query_projector=nqp,
        writer_snapshot=getattr(args, 't3_writer_snapshot', None),
        immutable_basis=share_sglang,
        kb_rollout_log=getattr(args, 't3_kb_rollout_log', None),
        inkling_steering=(
            None if bool(getattr(args, 'no_inkling_steering', False))
            else getattr(args, 'inkling_steering', None)
        ),
    )
    if service.inkling_steering is not None and engine is not None:
        engine.inkling_steering = service.inkling_steering
    if (args.engine == 'sglang'
            and not getattr(args, 'sglang_shared_basis', None)
            and resolve_sglang_shared_basis_slots(args) > 0):
        from natlang_neuralese.export.native_hf import adapter_targets
        targets = adapter_targets(engine.shared_model)
        sb_out = release_root / 'shared_basis_fp32.safetensors'
        exported = service.export_sglang_shared_basis(sb_out, adapter_targets=targets)
        args.sglang_shared_basis = exported['path']
    return service


def bind_adapter_release(engine, release, scale=1.0):
    """Serve a program fit's adapter stack by default: import its artifacts (and states) into the engine's store, set
    the engine's default stack (requests naming `x_natlang_adapters` keep their own) and record the stack in the policy
    binding, whose held_eval policy id becomes the checkpoint's plus the stack's digest (rl/held_eval.policy_id_of)."""
    from natlang_neuralese.tune.build import import_archive
    release = Path(release)
    result = json.loads((release / 'result.json').read_text())
    entries = [{'id': item['artifact'], 'scale': float(scale)} for item in result['artifacts']]
    if not entries:
        raise ValueError(f'{release} holds no adapter artifacts')
    import_archive(engine, [release / 'artifacts'], [release / 'states'] if (release / 'states').is_dir() else [])
    engine.native_default_adapters = entries
    engine.rl_policy_binding['adapters'] = {'stack': entries, 'release': str(release.resolve()),
                                            'result_sha256': sha256_file_hex_cached(release / 'result.json')}
    return entries


def load_decision_head_for_engine(engine, decision_head_path):
    """Load a calibrated ``decision_head.json`` (and register its sibling ``decision_lora.safetensors`` into
    ``engine.store`` as a switchable ``free-lora`` adapter) for advertisement on ``GET /v1/natlang/decision-head``.

    The Decision LoRA is NOT added to ``engine.native_default_adapters``: it is applied strictly per-request on
    System-1 decision scoring calls so System-2 reasoning and tool loops stay on the base policy weights.
    """
    if decision_head_path is None:
        return None
    p = Path(decision_head_path).resolve(strict=True)
    if p.is_file() and p.suffix == '.pt':
        sibling_json = p.parent / 'decision_head.json'
        if sibling_json.is_file():
            cfg_path = sibling_json
        else:
            import torch

            loaded = torch.load(str(p), map_location='cpu', weights_only=False)
            config = (
                {k: v for k, v in loaded.items() if isinstance(v, (str, int, float, bool, list, dict))}
                if isinstance(loaded, dict)
                else {}
            )
            config.setdefault('checkpoint', str(p))
            return config
    else:
        cfg_path = (p / 'decision_head.json') if p.is_dir() else p
    if not cfg_path.is_file():
        raise FileNotFoundError(f'decision_head.json not found at {cfg_path}')
    config = json.loads(cfg_path.read_text(encoding='utf-8'))
    if not isinstance(config, dict):
        raise ValueError(f'{cfg_path}: expected JSON object')
    run_dir = cfg_path.parent
    lora_path = run_dir / 'decision_lora.safetensors'
    meta_path = run_dir / 'decision_lora_meta.json'
    if lora_path.is_file():
        import torch
        from safetensors import safe_open
        from natlang_neuralese.model.native_adapters import SCHEMA as ADAPTER_SCHEMA, target_parameters
        from natlang_neuralese.model.native_artifact import NativeTensorArtifact

        meta = json.loads(meta_path.read_text(encoding='utf-8')) if meta_path.is_file() else {}
        spec_meta = meta.get('spec') or {}
        available = target_parameters(engine.shared_model)

        def _resolve_target(raw_name: str) -> str:
            if raw_name in available:
                return raw_name
            for prefix in ('port.hf.', 'model.', ''):
                cand = prefix + raw_name
                if cand in available:
                    return cand
            stripped = raw_name[len('model.'):] if raw_name.startswith('model.') else raw_name
            for cand in available:
                if cand.endswith('.' + stripped) or cand == stripped:
                    return cand
            raise ValueError(f'decision LoRA target {raw_name!r} not found in live engine parameters')

        factors: dict[str, torch.Tensor] = {}
        param_names: set[str] = set()
        inferred_rank: int | None = None
        with safe_open(str(lora_path), framework='pt', device='cpu') as f:
            for key in f.keys():
                if key.startswith('lora_A.'):
                    target = _resolve_target(key[len('lora_A.'):])
                    tensor = f.get_tensor(key).detach().float().contiguous()
                    factors['lora_A.' + target] = tensor
                    param_names.add(target)
                    inferred_rank = int(tensor.shape[-2])
                elif key.startswith('lora_B.'):
                    target = _resolve_target(key[len('lora_B.'):])
                    tensor = f.get_tensor(key).detach().float().contiguous()
                    factors['lora_B.' + target] = tensor
                    param_names.add(target)
        rank = int(spec_meta.get('rank') or inferred_rank or 16)
        alpha = float(spec_meta.get('alpha') if spec_meta.get('alpha') is not None else rank)
        adapter_spec = {
            'schema': ADAPTER_SCHEMA,
            'kind': 'free-lora',
            'rank': rank,
            'seed': 0,
            'alpha': alpha,
            'parameter_names': sorted(param_names),
            'bases': 'free-lora-v1',
        }
        record = engine.store.put_native_tensor_artifact(
            NativeTensorArtifact(
                'adapter-coefficients',
                engine.native_identity,
                factors,
                None,
                {'adapter_spec': adapter_spec, 'decision_head': str(cfg_path)},
            )
        )
        original_name = config.get('adapter')
        config = {
            **config,
            'adapter': record.id,
            **({'adapterName': original_name} if original_name else {}),
        }
    return config


ENGINE_DIED_EXIT = 70   # the SGLang engine exited under a live actor (2026-11-10: the wrapper kept answering /v1/models)


def start_sglang(command, env, url, wait_seconds=None):
    """Start the SGLang server and wait until it is healthy.

    A CUDA context can fail to create on the GB10 when free host memory is fragmented (common/cuda_context.py): the
    engine then exits before it is healthy with cuDevicePrimaryCtxRetain / NV_ERR_NO_MEMORY in its output, and it is
    started again after a compaction nudge and a wait, up to RETRIES times. Any other early exit fails the launch."""
    import os
    import signal
    import threading
    import time
    from natlang_neuralese.common.cuda_context import RETRIES, WAIT_SECONDS, compact, context_failure
    wait_seconds = WAIT_SECONDS if wait_seconds is None else wait_seconds
    for attempt in range(RETRIES + 1):
        process = subprocess.Popen(command, env=env, start_new_session=True, stdout=subprocess.PIPE,
                                   stderr=subprocess.STDOUT)
        seen = {'context_failure': False}

        def relay(stream=process.stdout, seen=seen):
            for line in iter(stream.readline, b''):
                sys.stdout.buffer.write(line)
                sys.stdout.buffer.flush()
                if not seen['context_failure'] and context_failure(line.decode('utf-8', 'replace')):
                    seen['context_failure'] = True
        reader = threading.Thread(target=relay, name='sglang-output', daemon=True)
        reader.start()
        try:
            healthy = wait_sglang_healthy(process, url)
        except BaseException:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGKILL)
            raise
        if healthy:
            return process
        reader.join(10)
        if not seen['context_failure'] or attempt == RETRIES:
            raise RuntimeError(f'SGLang server exited with {process.returncode} before becoming healthy')
        print(json.dumps({'event': 'sglang_cuda_context_retry', 'attempt': attempt + 1, 'of': RETRIES,
                          'compact': compact(), 'wait_seconds': wait_seconds}), flush=True)
        time.sleep(wait_seconds)


def wait_sglang_healthy(process, url, seconds=1800):
    """True once SGLang answers /health_generate; False if it exits first."""
    import time
    import urllib.request
    deadline = time.time() + seconds
    while True:
        if process.poll() is not None:
            return False
        try:
            with urllib.request.urlopen(url + '/health_generate', timeout=60) as response:
                if response.status == 200:
                    return True
        except Exception:
            pass
        if time.time() > deadline:
            process.kill()
            raise RuntimeError(f'SGLang server did not become healthy within {seconds // 60} min')
        time.sleep(5)


def supervise_sglang(process):
    """Tie the actor to its SGLang engine in both directions.

    The server (and its scheduler/detokenizer children) ends with this actor, including on SIGTERM. When the engine
    exits first (a scheduler crash takes the whole server down), this process must stop reporting healthy: it logs the
    reason and exits ``ENGINE_DIED_EXIT`` so a supervisor sees a dead actor."""
    import atexit
    import os
    import signal
    import threading
    import time
    state = {'stopping': False, 'died': None}

    def stop_sglang(*_):
        state['stopping'] = True
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
            try:
                process.wait(timeout=60)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)

    def terminate(signum, _frame):
        state['stopping'] = True
        sys.exit(ENGINE_DIED_EXIT if state['died'] is not None else 128 + signum)

    def watch():
        code = process.wait()
        if state['stopping']:
            return
        state['died'] = code
        print(json.dumps({'event': 'sglang_engine_exited', 'returncode': code, 'pid': process.pid,
                          'action': f'actor exits {ENGINE_DIED_EXIT}'}), file=sys.stderr, flush=True)
        os.kill(os.getpid(), signal.SIGTERM)   # the main thread unwinds (server_close, engine.stop) through terminate()
        time.sleep(30)                         # an unwind that hangs must not leave an unhealthy actor answering
        os._exit(ENGINE_DIED_EXIT)
    atexit.register(stop_sglang)
    signal.signal(signal.SIGTERM, terminate)
    threading.Thread(target=watch, name='sglang-engine-watch', daemon=True).start()


def attest_sglang_source(python, fork, pythonpath='', *, warn=True):
    """Record the interpreter's actual SGLang fork commit (and dirty flag) for the actor attestation.

    The declared commit in training/neuralese/sglang-fork.json is a recommendation, never a gate: a different or
    modified fork checkout is recorded and warned about, and the actor launches (owner, 2026-11-09)."""
    import os
    import subprocess
    env = {**os.environ, 'PYTHONPATH': pythonpath}
    probe = subprocess.run([python, '-c',
        'import importlib.util, pathlib; s=importlib.util.find_spec("sglang"); '
        'print(pathlib.Path(s.origin).resolve())'], env=env, check=True, text=True, capture_output=True)
    package = Path(probe.stdout.strip())
    if package.name != '__init__.py' or package.parent.name != 'sglang':
        raise RuntimeError('SGLang interpreter did not resolve a source package')
    repository = package.parent.parent.parent

    def git(*arguments):
        done = subprocess.run(['git', '-C', str(repository), *arguments], text=True, capture_output=True)
        return done.stdout.strip() if done.returncode == 0 else None
    actual = git('rev-parse', 'HEAD') if git('rev-parse', '--show-toplevel') is not None else None
    dirty = bool(git('status', '--porcelain', '--untracked-files=all', '--', 'python/sglang')) if actual else None
    declared = fork.get('commit')
    from natlang_neuralese.serve.sglang_actor import (
        sglang_fork_supports_multimodal_images,
        sglang_fork_supports_position_memory,
    )
    lfm3 = package.parent / 'srt/models/lfm3.py'
    params = package.parent / 'srt/sampling/natlang_params.py'
    lfm3_text = lfm3.read_text() if lfm3.is_file() else ''
    params_text = params.read_text() if params.is_file() else ''
    record = {'commit': actual, 'declared_commit': declared, 'matches_declared': actual == declared, 'dirty': dirty,
              'package': str(package), 'python': str(Path(python).resolve()),
              'hybrid_swa_kv': 'NATLANG_HYBRID_SWA_KV = True' in lfm3_text,
              # custom_params.natlang_track_input_end: the scheduler stores a request's conv state at its input end
              'track_input_end': 'NATLANG_TRACK_INPUT_END = True' in params_text,
              # natlang_capture writes / natlang_import reads native-state files of the store's format (path handoff)
              'native_state_files': 'NATLANG_NATIVE_STATE_FILES = True' in params_text,
              # LFM3 serves n-gram speculative chains with exact rollback and the natlang records of the verify pass
              'speculative_ngram': 'NATLANG_SPECULATIVE_NGRAM = True' in params_text,
              # online FP8 weights run in LFM3's natlang projection paths and reload in place (collection profile)
              'fp8_weights': 'NATLANG_FP8_WEIGHTS = True' in lfm3_text,
              # grammars (structural_tag) under --skip-tokenizer-init, continued across requests (natlang_grammar_prefix)
              'grammar_prefix': 'NATLANG_GRAMMAR_PREFIX = True' in params_text,
              # decode graph variants at one batch size share their attention wrappers (adapter slots replay safely)
              'shared_graph_wrappers': 'NATLANG_SHARED_GRAPH_WRAPPERS = True' in params_text,
              # shared-basis B C A per-request adapter slots ({module}.U/.V resident once + per-slot [R, R] C)
              'shared_basis_bca': 'NATLANG_SHARED_BASIS_BCA = True' in params_text,
              # native per-token PositionReader + FFN HyperLoRA hooks inside SGLang
              'position_memory': sglang_fork_supports_position_memory(package),
              # native inline multimodal vision embedding splicing + visual-presence-gated LoRA inside SGLang
              'multimodal_images': sglang_fork_supports_multimodal_images(package)}
    if warn and (actual != declared or dirty):
        print(json.dumps({'event': 'sglang_fork_differs_from_declared', **record}), file=sys.stderr, flush=True)
    return record


def adapter_slots_on_fork(args, source):
    """No adapter slots on a fork whose adapted decode graph reads a freed attention plan (CUDA illegal memory access or
    wrong attention in adapted decode, 2026-11-24): before NATLANG_SHARED_GRAPH_WRAPPERS the "lora" decode graph was
    captured against FlashInfer wrappers that the "nolora" capture replaced. Adapted turns then run on the native engine
    (exact, slower). NATLANG_SGLANG_ADAPTER_SLOTS_ANY_FORK=1 opts out."""
    import os
    if (args.sglang_adapter_slots and not source.get('shared_graph_wrappers')
            and os.environ.get('NATLANG_SGLANG_ADAPTER_SLOTS_ANY_FORK') != '1'):
        print(json.dumps({'event': 'sglang_adapter_slots_disabled', 'requested': args.sglang_adapter_slots,
                          'reason': 'fork lacks NATLANG_SHARED_GRAPH_WRAPPERS (adapted decode graph reads a freed plan)',
                          'package': source.get('package')}), file=sys.stderr, flush=True)
        args.sglang_adapter_slots = 0
    return args.sglang_adapter_slots


FP8_MIN_CAPABILITY = (8, 9)   # FP8 tensor-core GEMM: Ada (sm_89), Hopper, Blackwell (GB10 sm_121); not A100 (sm_80)


def gpu_capability(device_index=0):
    """(major, minor) of the serving GPU, or None when it cannot be read."""
    try:
        import torch
        if torch.cuda.is_available():
            return tuple(torch.cuda.get_device_capability(device_index))
    except Exception:
        pass
    try:
        import subprocess
        done = subprocess.run(['nvidia-smi', '--query-gpu=compute_cap', '--format=csv,noheader'], text=True,
                              capture_output=True, timeout=30)
        major, minor = done.stdout.split()[device_index].split('.')
        return int(major), int(minor)
    except Exception:
        return None


def serving_weight_dtype(requested, source, capability):
    """(weight dtype the actor serves, reason when it is not the requested one). FP8 weights (the collection profile,
    async-train §3) need FP8 GEMM hardware (sm_89+) and a fork whose LFM3 natlang projections run them
    (``NATLANG_FP8_WEIGHTS``); otherwise the actor serves BF16 and says so."""
    if requested != 'fp8':
        return requested, None
    if not source.get('fp8_weights'):
        return 'bfloat16', 'the SGLang fork has no NATLANG_FP8_WEIGHTS (FP8 LFM3 natlang projections)'
    if capability is None or tuple(capability) < FP8_MIN_CAPABILITY:
        return 'bfloat16', f'GPU capability {capability} has no FP8 GEMM (needs sm_89+)'
    return 'fp8', None


def kv_layout(export_dir, args, source):
    """'hybrid-swa' when the fork keeps LFM3's sliding layers at their window (NATLANG_HYBRID_SWA_KV) and the export has
    sliding and full attention layers, unless --sglang-full-kv; else 'full'."""
    config = json.loads((Path(export_dir) / 'config.json').read_text())
    kinds = set(config.get('layer_types', []))
    mixed = {'sliding_attention', 'full_attention'} <= kinds and bool(config.get('sliding_window'))
    return 'hybrid-swa' if mixed and source.get('hybrid_swa_kv') and not args.sglang_full_kv else 'full'


def sglang_pool(export_dir, args, context, layout='full'):
    """(KV pool tokens, mem-fraction-static): the pool from --sglang-max-total-tokens or --sglang-kv-gb, the fraction so
    that SGLang's static allocation (weights + pool + ~6 GB graphs/activations) fits the memory free now, whatever
    other jobs hold. Bytes per pool token: KV heads x head dim x K and V x dtype bytes per attention layer; with hybrid
    SWA KV (``layout``) the full layers count once and the sliding layers ``--sglang-swa-ratio`` times (SGLang sizes the
    SWA pool as that share of the full pool's tokens). The pool tokens are the full layers' tokens."""
    config = json.loads((Path(export_dir) / 'config.json').read_text())
    kinds = config.get('layer_types', [])
    head_dim = config.get('head_dim') or config['hidden_size'] // config['num_attention_heads']
    per_layer = config['num_key_value_heads'] * head_dim * 2 * (1 if args.sglang_kv_cache_dtype.startswith('fp8') else 2)
    if layout == 'hybrid-swa':
        full = sum(1 for kind in kinds if kind == 'full_attention')
        sliding = sum(1 for kind in kinds if kind == 'sliding_attention')
        per_token = per_layer * (full + args.sglang_swa_ratio * sliding)
        total = args.sglang_max_total_tokens or int(args.sglang_kv_gb * 1e9 // per_token)
        # The SWA pool must hold every running request's window (+ SGLang's 128-token eviction interval and a page)
        # and two prefill chunks in flight; below that the ratio is raised (small pools only).
        floor = args.sglang_max_running * (config['sliding_window'] + 130) + 2 * 16384
        if args.sglang_swa_ratio * total < floor:
            if not args.sglang_max_total_tokens:   # the GB budget then holds the floor's SWA bytes first
                total = int((args.sglang_kv_gb * 1e9 / per_layer - floor * sliding) / full)
            args.sglang_swa_ratio = min(1.0, -(-floor * 1000 // max(total, 1)) / 1000)
            per_token = per_layer * (full + args.sglang_swa_ratio * sliding)
    else:
        layers = sum(1 for kind in kinds if 'attention' in kind) or config['num_hidden_layers']
        per_token = per_layer * layers
    total = args.sglang_max_total_tokens or int(args.sglang_kv_gb * 1e9 // per_token)
    if total < context:
        raise ValueError('the KV pool must hold one full-context sequence')
    if args.sglang_mem_fraction is not None:
        return total, args.sglang_mem_fraction
    weights = sum(f.stat().st_size for f in Path(export_dir).glob('*.safetensors'))
    need = weights + total * per_token + 6e9
    try:
        import torch
        free = torch.cuda.mem_get_info()[0] if torch.cuda.is_available() else None
    except Exception:
        free = None
    if not free:
        return total, 0.9
    fraction = need / free
    if fraction > 0.95:
        raise RuntimeError(f'SGLang needs {need / 1e9:.1f} GB (KV {total * per_token / 1e9:.1f} GB) but only '
                           f'{free / 1e9:.1f} GB is free; lower --sglang-kv-gb')
    print(json.dumps({'event': 'sglang_pool', 'tokens': total, 'kv_layout': layout, 'kv_bytes_per_token': round(per_token),
                      **({'swa_tokens': int(total * args.sglang_swa_ratio)} if layout == 'hybrid-swa' else {}),
                      'kv_gb': round(total * per_token / 1e9, 2), 'free_gb': round(free / 1e9, 1),
                      'mem_fraction_static': round(fraction, 4)}), flush=True)
    return total, fraction


def sglang_head_args(args):
    """SGLang's LM-head precision flags for ``--sglang-head-logits`` (fp32: ``--enable-fp32-lm-head``)."""
    return ['--enable-fp32-lm-head'] if getattr(args, 'sglang_head_logits', 'fp32') == 'fp32' else []


def memory_saver_library_path(python, current=''):
    """LD_LIBRARY_PATH with the SGLang venv's CUDA runtime wheel directories first: torch_memory_saver's preload hook
    needs libcudart at exec, before torch's own loader would find it (Pop: 'libcudart.so.13: cannot open shared object
    file', scheduler exit 127)."""
    import os
    wheels = sorted(str(lib.parent) for lib in Path(python).parent.parent.glob(
        'lib/python3*/site-packages/nvidia/cu*/lib/libcudart.so*'))
    return os.pathsep.join(dict.fromkeys([*wheels, *filter(None, current.split(os.pathsep))]))


DEFAULT_ADAPTER_RANK = 32


def release_slot_rank(release):
    """The slot rank a program fit's stack (`tune.build` output) needs on SGLang (`native_hf.packed_slot_rank`)."""
    from natlang_neuralese.export.native_hf import packed_slot_rank
    from natlang_neuralese.tune.stack_export import load_artifacts
    release = Path(release)
    artifacts = load_artifacts(release / 'artifacts')
    ids = [item['artifact'] for item in json.loads((release / 'result.json').read_text())['artifacts']]
    return packed_slot_rank(artifacts[ident].provenance['adapter_spec'] for ident in ids)


def adapter_slot_rank(args):
    """--sglang-adapter-rank, or the default raised to what --adapter-release needs: a stack over the slot rank runs
    every adapted turn on the native engine (`sglang_actor._sglang_reason` 'adapter rank'), on Pop's CPU front."""
    if args.sglang_adapter_rank is not None:
        return args.sglang_adapter_rank
    release = getattr(args, 'adapter_release', None)
    return max(DEFAULT_ADAPTER_RANK, release_slot_rank(release) if release is not None else 0)


def launch_sglang(engine, args, checkpoint, release=None):
    """Export the checkpoint for SGLang (cached by SHA-256), start the fork's server and bind the front to it."""
    import os
    args.sglang_adapter_rank = adapter_slot_rank(args)
    from natlang_neuralese.export.native_hf import export_loaded
    root = Path(__file__).resolve().parents[2]
    fork = json.loads((root / 'training/neuralese/sglang-fork.json').read_text())
    python = args.sglang_python or fork['python']
    if engine.model_config.get('native_linear_precision', 'ieee') != 'ieee':
        raise ValueError('SGLang native projection requires the ieee native linear policy')
    if engine.model_config.get('native_shared_execution', 'source-v1') not in ('source-v1', 'ffn-stable-v1'):
        raise ValueError('SGLang LFM3 FFN has not qualified this native shared execution policy')
    # The backend's native projection uses the same frozen serving runtime as
    # the front. Put it first so an editable or user-installed package cannot
    # silently substitute a different arithmetic implementation.
    backend_pythonpath = os.pathsep.join(filter(None, [str(root / 'training/neuralese'),
        os.environ.get('NATLANG_SGLANG_PYTHONPATH', '')]))
    source = attest_sglang_source(python, fork, backend_pythonpath)
    if not source['native_state_files']:
        # The front hands native state to the fork as store files (serve/sglang_actor.py); an older fork writes captures
        # the store refuses. Not a commit gate: a missing capability.
        raise RuntimeError(f"the SGLang fork at {source['package']} predates native-state file handoff "
                           f"(NATLANG_NATIVE_STATE_FILES): move it to the declared commit {fork.get('commit')}")
    adapter_slots_on_fork(args, source)
    # A transported model-only view (Pop) exports under the training checkpoint's identity, which the front attests.
    export_dir = args.hf_export_dir or ((args.store_dir or checkpoint.parent) / 'sglang-hf' / engine.checkpoint_sha256[:16])
    manifest = export_loaded(engine.shared_model, engine.tokenizer, engine.role_tokens, engine.model_config,
                             checkpoint=checkpoint, checkpoint_sha256=engine.checkpoint_sha256, out_dir=export_dir)
    if release is not None:
        engine.release_native(release)
    port = args.sglang_port or args.port + 1000
    context = min(args.sglang_context, engine.context)
    # The front sizes each reply to the room left in the backend's context; with the trained maximum it asked for
    # 8192 tokens after a 24.6k prompt and SGLang refused the request (w5 round 2: 2 episodes lost, 5 held-eval).
    engine.context = context
    layout = kv_layout(export_dir, args, source)
    total, fraction = sglang_pool(export_dir, args, context, layout)
    speculative = ({'algorithm': 'ngram', 'draft_tokens': args.sglang_spec_draft}
                   if args.sglang_spec_draft > 0 and source.get('speculative_ngram') else None)
    swa = (['--swa-full-tokens-ratio', str(args.sglang_swa_ratio)] if layout == 'hybrid-swa'
           else ['--disable-hybrid-swa-memory'] if args.sglang_full_kv else [])
    weight_dtype, why = serving_weight_dtype(getattr(args, 'sglang_weight_dtype', 'bfloat16'), source, gpu_capability())
    if why:
        print(json.dumps({'event': 'sglang_weight_dtype_fallback', 'requested': args.sglang_weight_dtype,
                          'serving': weight_dtype, 'reason': why}), flush=True)
    from natlang_neuralese.serve.sglang_actor import (
        sglang_position_memory_launch_args,
        sglang_visual_lora_launch_args,
    )
    overlap_schedule = resolve_sglang_overlap_schedule(args)
    memory_saver = resolve_sglang_memory_saver(args, python=python)
    posmem_args = sglang_position_memory_launch_args(
        getattr(args, 'position_memory_dir', None),
        source,
        scope=getattr(args, 'position_memory_scope', None),
        top_k=getattr(args, 'position_memory_top_k', None),
        threshold=getattr(args, 'position_memory_threshold', None),
    )
    vision_bridge_path = getattr(args, 'vision_bridge', None)
    vision_args = sglang_visual_lora_launch_args(vision_bridge_path, source)
    if vision_bridge_path is not None and not source.get('multimodal_images'):
        print(json.dumps({
            'event': 'vision_bridge_sglang_hybrid_route',
            'vision_bridge': str(Path(vision_bridge_path).resolve()),
            'reason': 'SGLang fork lacks NATLANG_MULTIMODAL_IMAGES; multimodal turns route to co-hosted native engine',
        }), flush=True)
    command = [python, '-m', 'sglang.launch_server', '--model-path', str(export_dir), '--host', '127.0.0.1',
               '--port', str(port), '--dtype', 'bfloat16', '--mem-fraction-static', f'{fraction:.4f}',
               *(['--quantization', 'fp8'] if weight_dtype == 'fp8' else []),
               '--context-length', str(context), '--max-total-tokens', str(total),
               '--max-running-requests', str(args.sglang_max_running),
               '--kv-cache-dtype', args.sglang_kv_cache_dtype,
               '--mamba-radix-cache-strategy', args.sglang_mamba_strategy,
               '--max-mamba-cache-size', str(8 * args.sglang_max_running),
               '--cuda-graph-max-bs-decode', str(args.sglang_max_running),
               '--incremental-streaming-output', '--stream-interval', '8',
               '--skip-tokenizer-init', '--trust-remote-code', *swa,
               *([] if overlap_schedule else ['--disable-overlap-schedule']),
               *sglang_head_args(args),
               *(['--enable-memory-saver'] if memory_saver else []),
               *(['--speculative-algorithm', 'NGRAM', '--speculative-num-draft-tokens', str(speculative['draft_tokens']),
                  '--speculative-ngram-max-bfs-breadth', '1', '--speculative-ngram-min-bfs-breadth', '1']
                 if speculative else []),
               *posmem_args, *vision_args, *args.sglang_arg]
    print(json.dumps({'event': 'sglang_launch', 'command': command, 'export': manifest, 'source': source}), flush=True)
    # FlashInfer and SGLang JIT-compile kernels: the fork venv's ninja and a CUDA toolkit's nvcc on PATH. Without a system
    # toolkit (Pop: /usr/bin/nvcc is CUDA 11.5, which rejects -std=c++20) the venv's own nvidia/cu13 wheel toolkit serves.
    cuda = os.environ.get('CUDA_HOME', '/usr/local/cuda')
    if not (Path(cuda) / 'bin/nvcc').exists():
        wheel = sorted(Path(python).parent.parent.glob('lib/python3*/site-packages/nvidia/cu1*/bin/nvcc'))
        cuda = str(wheel[-1].parent.parent) if wheel else cuda
    path = os.pathsep.join([str(Path(python).parent), cuda + '/bin', os.environ.get('PATH', '')])
    # NATLANG_SGLANG_PYTHONPATH: a fork worktree under test instead of the pinned checkout's editable install.
    env = {**os.environ, 'PYTHONPATH': backend_pythonpath, 'PATH': path, 'CUDA_HOME': cuda,
           'NATLANG_SGLANG_PROJECTION': args.sglang_projection, 'NATLANG_ADAPTER_SLOTS': str(args.sglang_adapter_slots),
           'NATLANG_ADAPTER_RANK': str(args.sglang_adapter_rank)}
    sb_path = getattr(args, 'sglang_shared_basis', None)
    sb_slots = resolve_sglang_shared_basis_slots(args)
    if sb_path and sb_slots > 0 and source.get('shared_basis_bca'):
        env['NATLANG_SHARED_BASIS_PATH'] = str(Path(sb_path).resolve())
        env['NATLANG_SHARED_BASIS_SLOTS'] = str(sb_slots)
    else:
        sb_path, sb_slots = None, 0
    if memory_saver:
        # torch_memory_saver refuses to start under expandable segments, which memory_ledger.py sets for every unit
        # ("TorchMemorySaver is disabled ... expandable_segments is not supported yet"): the engine allocates its pools
        # once, so it runs without them
        conf = [item for item in env.get('PYTORCH_CUDA_ALLOC_CONF', '').split(',')
                if item and item.split(':')[0].strip() != 'expandable_segments']
        if conf:
            env['PYTORCH_CUDA_ALLOC_CONF'] = ','.join(conf)
        else:
            env.pop('PYTORCH_CUDA_ALLOC_CONF', None)
        # its LD_PRELOAD hook links libcudart; without a system CUDA runtime (Pop) the venv's wheel provides it
        env['LD_LIBRARY_PATH'] = memory_saver_library_path(python, env.get('LD_LIBRARY_PATH', ''))
    url = f'http://127.0.0.1:{port}'
    process = start_sglang(command, env, url)
    supervise_sglang(process)
    engine.bind_sglang(url, export_manifest=manifest,
                       fork={**{key: fork[key] for key in ('repository', 'branch')}, 'commit': source['commit'],
                             'declared_commit': source['declared_commit'], 'dirty': source['dirty'],
                             'position_memory': bool(source.get('position_memory')),
                             'multimodal_images': bool(source.get('multimodal_images'))},
                       adapter_slots=args.sglang_adapter_slots, adapter_rank=args.sglang_adapter_rank,
                       shared_basis_path=sb_path, shared_basis_slots=sb_slots,
                       position_memory_dir=getattr(args, 'position_memory_dir', None),
                       position_memory_scope=getattr(args, 'position_memory_scope', None),
                       position_memory_top_k=getattr(args, 'position_memory_top_k', None),
                       position_memory_threshold=getattr(args, 'position_memory_threshold', None),
                       position_memory_active=bool(
                           getattr(args, 'position_memory_dir', None) and source.get('position_memory')
                       ),
                       vision_bridge_path=vision_bridge_path,
                       projection=args.sglang_projection, overlap_schedule=overlap_schedule,
                       kv_cache_dtype=args.sglang_kv_cache_dtype, kv_layout=layout, head_logits=args.sglang_head_logits,
                       weight_dtype=weight_dtype,
                       max_running=args.sglang_max_running, track_input_end=bool(source.get('track_input_end')),
                       speculative=speculative, tool_grammar=bool(source.get('grammar_prefix')), export_dir=export_dir)
    if engine.sglang_tool_grammar:
        engine._tool_grammar_info()   # before serving: the tokenizer identity every chat call's grammar is compiled over
    return process


if __name__ == '__main__':
    main()
