"""`python -m natlang_neuralese.tune.build --plan plan.json --out DIR`: one resumable joint program fit.

Plan: ``{"manifest": <natlang.adapters/v1 object or path>, "engine": {"checkpoint", "device", "dtype"},
"rows": <JSONL path of {binding, graph, evidence_weight, occurrence}>, "recipe": {...Recipe}}``. Rows are
already split-admitted training rows; this entry never selects or reads development/held data.

Writes every referenced native tensor artifact (coefficients, bases, optimizer states) to ``artifacts/`` and
``state.json`` after every logical update; rerunning the same command restores them and resumes. ``plan.artifacts``
lists further directories to import first (published family versions). Finally ``result.json`` holds the release
fragment (`artifacts`, `memberships`) and the training receipt. ``plan.emitBoundaries`` appends one free-tune target
boundary per committed update to ``boundaries.jsonl`` for the learned optimizer (plans/neuralese/JOINT_LEARNED_OPTIMIZER.md).
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import json
import os
import tempfile
import weakref
from pathlib import Path

import torch

from .trainer import JointTrainer, Recipe
from . import engine_dtype


def _write(path, value):
    temporary = path.with_suffix(path.suffix + '.tmp')
    temporary.write_text(json.dumps(value, indent=1, sort_keys=True))
    os.replace(temporary, path)


def _cleanup_store(db, lockfile, temporary):
    try:
        db.close()
    finally:
        lockfile.close()
        temporary.cleanup()


from ..common.owned_scratch import OWNER_FILE  # noqa: E402,F401  (the store's owner marker)


def sweep_dead_fit_stores(scratch):
    """Remove ``natlang-fit-store-*`` directories whose owning process is gone. A fit stopped by SIGTERM or killed never
    runs its finalizer, and each such store is several GB (operator fits paused beside SFT units leaked 7.6 GB per
    pause, 2026-11-22). A store without an owner file predates the marker and is left alone."""
    from ..common.owned_scratch import sweep_dead
    return sweep_dead(Path(scratch or tempfile.gettempdir()), 'natlang-fit-store-*')


def fit_store(config):
    """Disposable spill store; durable archives remain in the fit output directories.

    engine.store_scratch names an existing filesystem directory; store_resident_bytes
    defaults to 256 MiB. Set scratch on internal storage with enough free space for
    both the archive and its temporary verification stage.
    """
    from ..serve.store import TensorStore
    limit = config.get('store_resident_bytes', 256 * 2**20)
    if type(limit) is not int or limit < 0:
        raise ValueError('engine.store_resident_bytes must be a nonnegative integer')
    scratch = config.get('store_scratch')
    if scratch:
        Path(scratch).mkdir(parents=True, exist_ok=True)
    sweep_dead_fit_stores(scratch)
    temporary = tempfile.TemporaryDirectory(prefix='natlang-fit-store-', dir=scratch)
    from ..common.owned_scratch import claim, remove_on_exit
    claim(temporary.name)
    remove_on_exit(temporary.name)   # also on SIGTERM (a paused fit); a SIGKILL is swept by the next fit
    try:
        store = TensorStore(temporary.name, limit)
    except BaseException:
        temporary.cleanup()
        raise
    # The store is owned by its engine. Finalization closes SQLite before removing scratch.
    store._fit_cleanup = weakref.finalize(store, _cleanup_store, store._db, store._lockfile, temporary)
    return store


@contextmanager
def fit_store_context(config):
    store = fit_store(config)
    try:
        yield store
    finally:
        store._fit_cleanup()


def import_archive(engine, artifact_directories=(), state_directories=()):
    """Admit all archive directories as one verified mixed dependency closure."""
    from .archive_links import read_archive, remember
    references = {}
    def payloads():
        for directories, suffix in ((artifact_directories, 'nnt'), (state_directories, 'nzs')):
            for directory in directories:
                for path in sorted(Path(directory).glob(f'*.{suffix}')):
                    body, reference = read_archive(path)
                    references[path.stem] = reference
                    yield path.stem, body
    if engine.store.directory is not None and engine.store.resident_bytes is not None:
        engine.store.put_native_archive_payloads(payloads(), bounded=True)
    else:
        engine.store.put_native_archive_payloads(payloads())
    for ident, reference in references.items(): remember(engine, ident, reference)


def persist_artifacts(engine, ids, directory, states=None):
    """Write each artifact and its source closure once; content addressing makes rewrites unnecessary.

    Native states (`nzs1_`) go to ``states`` with their full derivation closure (parents, gradients, updates and
    optimizer histories), so the tuned soft states and their immutable lineage can be restored and verified."""
    from ..model.native_artifact import encode_native_tensor_artifact, native_tensor_dependencies
    from .archive_links import link_verified, remember, signature
    directory.mkdir(parents=True, exist_ok=True)
    # Dependency metadata is derived from verified store records and scoped to the
    # actual store. It contains IDs only, never tensor payloads. Every save still
    # traverses the full closure and checks each destination and store inventory.
    cached_store = getattr(engine, '_persist_dependency_store', None)
    if cached_store is not engine.store:
        engine._persist_dependency_store = engine.store
        engine._persist_dependencies = {}
    dependencies = engine._persist_dependencies
    pending = [ident for ident in ids if ident]
    seen = set()
    while pending:
        ident = pending.pop()
        if ident in seen:
            continue
        seen.add(ident)
        is_state = ident.startswith('nzs1_')
        if is_state and states is None:
            continue  # the caller that owns states persists this state closure
        if not engine.store.contains(ident):
            raise ValueError(f'trainer references unavailable native artifact {ident}')
        path = (states / f'{ident}.nzs') if is_state else (directory / f'{ident}.nnt')
        if is_state:
            states.mkdir(parents=True, exist_ok=True)
        record = None
        if ident not in dependencies:
            if is_state:
                from ..model.state_block import native_state_dependencies
                record = engine.store.get_native_state(ident)
                if record is None:
                    raise ValueError(f'trainer state references unavailable native state {ident}')
                deps = native_state_dependencies(record.block)
            else:
                record = engine.store.get_native_tensor_artifact(ident)
                if record is None:
                    raise ValueError(f'trainer state references unavailable artifact {ident}')
                deps = list(native_tensor_dependencies(record.artifact))
                if record.artifact.source_artifact_id:
                    deps.append(record.artifact.source_artifact_id)
            dependencies[ident] = tuple(deps)
        pending.extend(dependencies[ident])
        if not path.exists() and not link_verified(engine, ident, path):
            if record is None:
                record = (engine.store.get_native_state(ident) if is_state else
                          engine.store.get_native_tensor_artifact(ident))
            if record is None:
                raise ValueError(f'trainer references unavailable native artifact {ident}')
            if is_state:
                from ..serve.store import encode_native_state
                body = encode_native_state(record.block)
            else:
                body = encode_native_tensor_artifact(record.artifact)
            temporary = path.with_suffix('.tmp')
            temporary.write_bytes(body)
            os.replace(temporary, path)
            remember(engine, ident, (path.resolve(), signature(path)))
    return frozenset(seen)


def prune_unreferenced_artifacts(keep_ids, directory):
    """Remove intermediate `.nnt` artifacts no longer reachable from the latest saved state."""
    if not directory.is_dir():
        return 0
    keep = set(keep_ids)
    removed = 0
    for path in directory.glob('*.nnt'):
        if path.stem in keep:
            continue
        try:
            path.unlink()
            removed += 1
        except FileNotFoundError:
            pass
    return removed


def load_plan(path):
    plan = json.loads(Path(path).read_text())
    manifest = plan['manifest']
    if isinstance(manifest, str):
        manifest = json.loads((Path(path).parent / manifest).read_text())
    read = lambda name: [json.loads(line) for line in (Path(path).parent / name).read_text().splitlines() if line.strip()]
    rows = read(plan['rows']) if plan.get('rows') else []
    # §5.1a: scored student rollouts (natlang.tune-rollout/v1) are the RL rows of the same fit.
    return plan, manifest, rows, read(plan['rollouts']) if plan.get('rollouts') else []


SEGMENT_EXIT = 75   # a segment ended before the last step: rerun to continue (EX_TEMPFAIL)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--plan', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--segment-steps', type=int, default=0,
                        help='end this process after N steps (state saved, exit 75): a driver reruns it until result.json '
                             'exists. Bounds the host memory a long fit accumulates per step (2026-11-20: ~80 MB/step on '
                             'LFM3); the resume restores state.json and the artifacts exactly, as after a preemption')
    args = parser.parse_args(argv)
    plan, manifest, rows, rollouts = load_plan(args.plan)
    # The effective prompt weight: explicit, else the current default, except that an in-flight fit resuming its
    # own state keeps the value it was bound with (trainer.resolve_prompt_weight).
    existing = Path(args.out) / 'state.json'
    from .trainer import resolve_prompt_weight, resolve_soft_prefix_share
    existing_state = json.loads(existing.read_text()) if existing.exists() else None
    recipe = Recipe.from_json({**plan.get('recipe', {}),
                               'prompt_weight': resolve_prompt_weight(plan.get('recipe', {}), existing_state),
                               'soft_prefix_share': resolve_soft_prefix_share(plan.get('recipe', {}), existing_state)})
    # A continued round names the previous round's build directory: its state, versions and soft initialization.
    parent_dir = Path(args.plan).parent / plan['parent'] if plan.get('parent') else None
    from ..serve import load_native_engine
    config = plan.get('engine') or {'checkpoint': plan['student']['checkpoint'], **plan['student'].get('engine', {})}
    from ..common.cuda_context import prepare_gpu
    prepare_gpu(config.get('device', 'cpu'))   # GB10: context and large free blocks before the weights load
    with fit_store_context(config) as store:
        engine = load_native_engine(config['checkpoint'], base=config.get('base'), device=config.get('device', 'cpu'),
                                    dtype=engine_dtype(config), store=store, training_state=False)
        from ..common.cuda_context import drop_file_cache
        drop_file_cache(config['checkpoint'])   # the weights are on the device; its cached pages are not needed
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        import_archive(engine,
            [*(Path(args.plan).parent / item for item in plan.get('artifacts', [])),
             *([parent_dir / 'artifacts'] if parent_dir else []), out / 'artifacts'],
            [*((Path(args.plan).parent / item).parent / 'states' for item in plan.get('artifacts', [])),
             *([parent_dir / 'states'] if parent_dir else []), out / 'states'])
        state_path = out / 'state.json'
        # Published family versions are part of the release: archived beside the fit's own residuals.
        family_artifacts = [item['artifact'] for item in manifest.get('families', [])]
        def _snapshot_ids(st):
            extra = []
            extra.extend((st.get('init_node_artifacts') or {}).values())
            extra.extend((st.get('init_soft_states') or {}).values())
            qg = st.get('query_gate') or {}
            for snap_key in ('step0_snapshot', 'best_snapshot'):
                snap = qg.get(snap_key) or {}
                extra.extend((snap.get('node_artifacts') or {}).values())
                extra.extend((snap.get('optimizer_states') or {}).values())
                extra.extend((snap.get('soft_states') or {}).values())
                extra.extend((snap.get('soft_optimizer_states') or {}).values())
            return extra
        prune_intermediate = bool(plan.get('pruneUnreferencedArtifacts', not bool(plan.get('emitBoundaries'))))
        soft = {}
        def save():
            keep_ids = persist_artifacts(
                engine,
                [*trainer.state['node_artifacts'].values(), *trainer.state['optimizer_states'].values(),
                 *family_artifacts,
                 *trainer.state.get('soft_states', {}).values(),
                 *trainer.state.get('soft_optimizer_states', {}).values(),
                 *(record['state'] for record in soft.values() if isinstance(record, dict) and record.get('state')),
                 *_snapshot_ids(trainer.state)],
                out / 'artifacts',
                out / 'states',
            )
            _write(state_path, trainer.state)
            if prune_intermediate:
                prune_unreferenced_artifacts(keep_ids, out / 'artifacts')
        state = json.loads(state_path.read_text()) if state_path.exists() else None
        if plan.get('softStates'):
            # Plan §3.3: initialize once (in context, under the base = the zero-residual initial stack); a resumed run
            # reuses the recorded initial states rather than writing them again.
            from .soft import initialize_soft_states
            init_path = out / 'soft-init.json'
            if not init_path.exists() and parent_dir is not None and (parent_dir / 'soft-init.json').exists():
                _write(init_path, json.loads((parent_dir / 'soft-init.json').read_text()))
            soft = json.loads(init_path.read_text()) if init_path.exists() else initialize_soft_states(engine, rows)
            if not init_path.exists():
                persist_artifacts(engine, [record['state'] for record in soft.values()], out / 'artifacts', out / 'states')
                _write(init_path, soft)
        from .rows import lower_rows
        rows = lower_rows(engine, rows, prompt_weight=recipe.prompt_weight,
                          soft={key: record['state'] for key, record in soft.items()},
                          prefix_share=recipe.soft_prefix_share, prefix_tokens=tuple(recipe.soft_prefix_tokens)) if rows else []
        parent = json.loads((parent_dir / 'state.json').read_text()) if parent_dir is not None and state is None else None
        # Plan §8 incremental builds: `pinned` nodes stay frozen at earlier artifacts, `warm` nodes start from them (both
        # imported from the plan's `artifacts` directories, e.g. the active release's).
        privileged = None
        if rollouts and plan.get('jolt_cases'):
            from ..rl.jolt import jolt_privileged_source
            privileged = jolt_privileged_source(rows=[row['episode'] for row in rollouts], tokenizer=engine.tokenizer,
                cases=Path(args.plan).parent / plan['jolt_cases'], roles=engine.role_tokens,
                tokenizer_fingerprint=engine.native_identity['tokenizer_fingerprint'],
                fetch_text=lambda ident: engine.store.get_native_state(ident).block.text)
        trainer = JointTrainer(engine, manifest, rows + rollouts, recipe, state=state, privileged=privileged,
                               workdir=out / 'rl', parent=parent, pinned=plan.get('pinned'), warm=plan.get('warm'))
        save()
        segment_start = trainer.state['step']
        while trainer.state['step'] < trainer.total_steps:
            if args.segment_steps and trainer.state['step'] - segment_start >= args.segment_steps:
                print('progress: ' + json.dumps({'segment_end': trainer.state['step'], 'of': trainer.total_steps}), flush=True)
                return SEGMENT_EXIT
            before = json.loads(json.dumps(trainer.state)) if plan.get('emitBoundaries') else None
            record = trainer.step()
            save()
            if before is not None:
                # Free-tune target boundaries for the learned optimizer (tune/learned/targets.py), after the commit.
                from .learned.targets import tuner_boundary
                with (out / 'boundaries.jsonl').open('a') as stream:
                    stream.write(json.dumps(tuner_boundary(trainer, before_state=before, label=plan.get('label', 'fit')),
                                            sort_keys=True) + '\n')
            print('progress: ' + json.dumps({'step': record['step'], 'objective': record['objective'], 'lr_factor': record['lr_factor'],
                              'mean_row_loss': sum(record['row_losses']) / max(len(record['row_losses']), 1)}), flush=True)
        qg_summary = trainer.finalize_query_gate()
        if qg_summary is not None:
            save()
        fragment = trainer.manifest_fragment()
        families = [dict(item) for item in manifest.get('families', [])]
        if 'gguf' in plan.get('exports', []):
            export_nodes(trainer, engine, plan, out, fragment['artifacts'])
            export_families(trainer, engine, plan, out, families)
        # Soft states ship as their store files (states/<id>.nzs): every engine loads that file as it is, the llama.cpp
        # fork with --native-state and the in-page engine as native_states.
        soft_states = trainer.soft_fragment(soft) if soft else []
        _write(out / 'result.json', {
            'schema': 'natlang.tune.build-result/1',
            **({'program': dict(manifest['program'])} if isinstance(manifest.get('program'), dict) else {}),
            **({'tree': [dict(node) for node in manifest['tree']]} if isinstance(manifest.get('tree'), list) else {}),
            **({'bindings': [{**binding, 'ancestry': list(binding.get('ancestry') or ())} for binding in manifest['bindings']]}
               if isinstance(manifest.get('bindings'), list) else {}),
            **({'scales': dict(manifest['scales'])} if isinstance(manifest.get('scales'), dict) and manifest['scales'] else {}),
            **fragment,
            'families': families,
            'softStates': soft_states,
            'softStateFiles': {item['state']: f"states/{item['state']}.nzs" for item in soft_states},
            **({'accepted': qg_summary['accepted']} if qg_summary is not None else {}),
            'receipt': trainer.receipt(),
        })
        return 0


def export_families(trainer, engine, plan, out, families):
    """One unscaled GGUF per published family version this program uses; the binding's gate is the request scale."""
    import dataclasses
    for family in families:
        membership = next((item for item in trainer.memberships
                           if (item['family'], item['version']) == (family['family'], family['version'])), None)
        if membership is None:
            continue  # a family without members in this program is not served by it
        members, bases = trainer._members([('family', membership)])
        _export_gguf(trainer.targets, engine, plan, out, family, [dataclasses.replace(member, scale=1.) for member in members], bases)


def export_nodes(trainer, engine, plan, out, artifacts):
    for artifact in artifacts:
        _export_gguf(trainer.targets, engine, plan, out, artifact, *trainer.node_members(artifact['node']))


def export_release_nodes(engine, plan, out, artifacts):
    """Per-node GGUF exports of a release fragment's stored adapters (e.g. a learned-optimizer release), through the
    same exact stack export as tuner nodes."""
    from .targets import module_map
    from .trainer import artifact_member
    for artifact in artifacts:
        bases = {}
        member = artifact_member(engine, artifact['artifact'], artifact['node'], 'lambda', 1., bases)
        targets, _ = module_map(sorted(member.deltas))
        _export_gguf(targets, engine, plan, out, artifact, [member], bases)


def _export_gguf(targets, engine, plan, out, artifact, members, bases):
    """One unscaled GGUF LoRA per scope node or family: llama.cpp sums the loaded residuals of a call's stack with its
    per-request scales, which equals the exported-stack sum exactly (§5.3). Each export binds the base GGUF."""
    from ..common.hashing import sha256_file_hex
    from ..model.native_adapters import target_parameters
    from .export import export_gguf, export_peft
    from .stack import stack_factors
    student = plan['student']
    if not student.get('hfConfigDir') or not student.get('baseGgufSha256'):
        raise ValueError('GGUF export needs student.hfConfigDir and student.baseGgufSha256')
    shapes = {name: tuple(value.shape) for name, value in target_parameters(engine.shared_model).items() if name in targets}
    file = f"exports/{artifact['artifact']}.gguf"
    target = out / file
    if not target.exists():
        peft = out / 'exports' / (artifact['artifact'] + '.peft')
        export_peft(stack_factors(members, bases, shapes), targets, peft, base_identity=dict(engine.native_identity),
                    base_model_name_or_path=student['hfConfigDir'], stack_identity=artifact['artifact'])
        export_gguf(peft, student['hfConfigDir'], target)
    artifact['exports'] = {'gguf': {'file': file, 'sha256': sha256_file_hex(target), 'baseGgufSha256': student['baseGgufSha256']}}


if __name__ == '__main__':
    raise SystemExit(main())
