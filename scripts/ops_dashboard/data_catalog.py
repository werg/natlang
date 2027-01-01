"""Training-data catalog (data.catalog / data.dataset queries): every dataset we have, wherever it lives.

Datasets come from providers, each reading a source of truth rather than a hand list where one exists:
  code       the constants the trainers actually use: grpo.py POOLS / MEMETIC_TASKS / HELD / ERRATA / SD_TEACHER_SOURCES
             (parsed with ast, never imported), so a new supply round appears as soon as it lands in POOLS
  runs       GRPO runs (ops/grpo-*/run*/train.jsonl), their held evals, SFT runs (ops/sft-v*/run*), teacher-gen campaigns
  registry   the training-data registry (natlang_neuralese.common.data_registry): the git layer
             (training/corpora, 3k+ entries, one browsable dataset) and the journal producers write; every
             registered dataset with a kind is a card, and its producer, inputs, license and consumers come from it
Each dataset: {id, title, group, kind, reader, path, parts, protected, size_bytes, rows, provenance, consumers, relations}.
Expensive facts (line counts, sizes) are cached under the dashboard cache and refreshed when files change.
"""
import ast
import glob
import json
import os
import re
import sys
import time

from data_service import handler, QueryError, DATA, REPO, DASH
from data_items import OPS, CACHE, read_json, jsonl, sig, line_index, task_summary, manifest_summary, is_held

HERE = os.path.dirname(os.path.abspath(__file__))
_NEURALESE_SRC = os.path.join(REPO, 'training', 'neuralese')
if os.path.isdir(_NEURALESE_SRC) and _NEURALESE_SRC not in sys.path:
    sys.path.insert(0, _NEURALESE_SRC)
from natlang_neuralese.common.paths import root as _root  # noqa: E402  (machine roots; the catalog never hard-codes them)
ROOTS = {name: str(_root(name)) for name in ('data_nvme', 'data_hdd', 'repo', 'archive')}
HDD = ROOTS['data_hdd']
GRPO = REPO + '/scripts/neuralese_data/grpo.py'
REGISTRY = REPO + '/training/corpora'   # one file per entry (natlang_neuralese.common.corpus_registry)


# ---------- cheap facts ----------

_FACTS = {}


def file_facts(path):
    """{bytes, lines} of a file; lines counted once per (size, mtime) for files under 1.5 GB (zst: not counted)."""
    try:
        s = sig(path)
    except OSError:
        return {'bytes': None, 'lines': None, 'missing': True}
    hit = _FACTS.get(path)
    if hit and hit[0] == s:
        return hit[1]
    cp = f'{CACHE}/facts.json'
    disk = _FACTS.setdefault('__disk__', (None, read_json(cp, {})))[1]
    if disk.get(path, {}).get('sig') == s:
        _FACTS[path] = (s, disk[path]['v'])
        return disk[path]['v']
    size = os.path.getsize(path)
    lines = None
    estimated = False
    if path.endswith('.jsonl'):
        slow = path.startswith(HDD) and size > 32e6 or size > 1.5e9
        n = 0
        with open(path, 'rb') as f:      # exact count on NVMe; on the HDD a 4 MB sample scaled to the file size
            for chunk in iter(lambda: f.read(1 << 22), b''):
                n += chunk.count(b'\n')
                if slow:
                    n = round(n * size / max(f.tell(), 1))
                    estimated = True
                    break
        lines = n
    v = {'bytes': size, 'lines': lines, 'estimated': estimated, 'mtime': int(os.path.getmtime(path))}
    _FACTS[path] = (s, v)
    disk[path] = {'sig': s, 'v': v}
    os.makedirs(CACHE, exist_ok=True)
    tmp = cp + '.tmp'
    json.dump(disk, open(tmp, 'w'))
    os.replace(tmp, cp)
    return v


def dir_bytes(d, max_files=4000):
    """Bytes of a directory's files (top two levels, bounded): an estimate for the catalog, not an accounting."""
    total, n = 0, 0
    for root, dirs, files in os.walk(d):
        if root.count('/') - d.count('/') >= 2:
            dirs[:] = []
        for f in files:
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
            n += 1
            if n > max_files:
                return total
    return total


# ---------- code constants (grpo.py) ----------

def _resolve_call(node):
    if isinstance(node, ast.Call) and getattr(node.func, 'id', None) == 'resolve_str':
        args = [a.value for a in node.args if isinstance(a, ast.Constant)]
        if len(args) == len(node.args) and args[0] in ROOTS:
            return os.path.join(ROOTS[args[0]], *args[1:])
    return None


_CODE = {}


def code_constants():
    """{name: path | [paths]} of the data constants in grpo.py, with line numbers."""
    s = sig(GRPO)
    if _CODE.get('sig') == s:
        return _CODE['v']
    tree = ast.parse(open(GRPO).read())
    out = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            name = node.targets[0].id
            if name not in ('POOLS', 'MEMETIC_TASKS', 'HELD', 'ERRATA', 'SD_TEACHER_SOURCES'):
                continue
            if isinstance(node.value, ast.List):
                out[name] = {'line': node.lineno, 'value': [p for p in map(_resolve_call, node.value.elts) if p]}
            else:
                out[name] = {'line': node.lineno, 'value': _resolve_call(node.value)}
    # The trainer may name its default data through registry roles instead of constants (data_registry.role_paths):
    # read those roles for whatever the file no longer lists.
    roles = {'POOLS': ('grpo-pool', True), 'MEMETIC_TASKS': ('grpo-memetic-tasks', False), 'SD_TEACHER_SOURCES': ('grpo-sd-teacher', True), 'HELD': ('held-eval', False)}
    for name, (role, many) in roles.items():
        if name in out:
            continue
        try:
            from natlang_neuralese.common import data_registry
            v = data_registry.role_paths(role) if many else data_registry.role_path(role)
        except Exception:
            continue
        out[name] = {'line': None, 'role': role, 'value': list(v) if many else v}
    _CODE.update(sig=s, v=out)
    return out


def _cref(entry, name):
    """Where the trainer names a dataset: 'grpo.py:108 POOLS', or 'registry role grpo-pool'."""
    return f"registry role {entry['role']}" if entry.get('role') else f"grpo.py:{entry['line']} {name}"


def _slug(path):
    for r in (HDD, ROOTS['data_nvme'], REPO):
        path = path.replace(r + '/', '')
    return re.sub(r'[^A-Za-z0-9._-]+', '-', path).strip('-')


def task_pools():
    c = code_constants()
    pools = []
    for p in c.get('POOLS', {}).get('value', []):
        d = os.path.dirname(p)
        name = os.path.basename(d) if os.path.basename(d) != os.path.basename(os.path.dirname(d)) else os.path.basename(d)
        pools.append({'id': f'pool:{name}', 'path': p, 'title': name, 'line': c['POOLS']['line'], 'ref': _cref(c['POOLS'], 'POOLS')})
    return pools


# ---------- runs ----------

def grpo_runs():
    out = []
    for tj in sorted(glob.glob(OPS + '/grpo-*/run*/train.jsonl') + glob.glob(OPS + '/grpo-*/*/run*/train.jsonl')):
        d = os.path.dirname(tj)
        run = os.path.relpath(d, OPS)
        if '/pin-' in run or '/hunt/' in run:
            continue
        out.append({'id': f'grpo:{run}', 'run': run, 'path': d})
    return out


def teacher_campaigns():
    out = []
    for m in sorted(glob.glob(OPS + '/teacher-gen-*/*/manifest.jsonl')):
        d = os.path.dirname(m)
        name = os.path.relpath(d, OPS)
        out.append({'id': f'teacher-gen:{name}', 'path': d, 'name': name,
                    'parts_map': {'tasks': m, 'deferred': d + '/deferred.jsonl'}})
    return out


def sft_mixes():
    out = []
    for d in sorted(glob.glob(REPO + '/runs/sft-*-2026111*-v*') + glob.glob(REPO + '/runs/sft-mix-*')):
        rows = d + '/rows.jsonl.zst'
        out.append({'id': f'sft:{os.path.basename(d)}', 'path': d,
                    'parts_map': {'rows': rows if os.path.exists(rows) else None, 'cases': d + '/cases.jsonl' if os.path.exists(d + '/cases.jsonl') else None}})
    return out


def sft_runs():
    out = []
    for lj in sorted(glob.glob(OPS + '/sft-v*/run*/launch.json')):
        d = os.path.dirname(lj)
        out.append({'run': os.path.relpath(d, OPS), 'path': d, 'launch': read_json(lj, {})})
    return out


# ---------- registry ----------

_REG = {}


def registry():
    from natlang_neuralese.common import corpus_registry
    s = corpus_registry.signature(REPO)
    if _REG.get('sig') != s:
        reg = corpus_registry.load(REPO)
        by_path = {}
        links = {}

        def top_target(rel):      # readlink of runs/X or data/X only: the repo side (NVMe), never a hop onto the HDD
            top = '/'.join(rel.split('/')[:2])
            if top not in links:
                try:
                    links[top] = os.path.normpath(os.path.join(REPO, os.path.dirname(top), os.readlink(os.path.join(REPO, top))))
                except OSError:
                    links[top] = None
            t = links[top]
            return t and os.path.normpath(t + rel[len(top):])
        for e in reg.get('corpora', []):
            rel = e.get('path', '').strip('/')
            by_path[os.path.join(REPO, rel)] = e
            t = top_target(rel)
            if t:
                by_path[t] = e
        _REG.update(sig=s, v=reg, by_path=by_path)
    return _REG['v'], _REG['by_path']


def registry_entry_for(path):
    _, by = registry()
    for p in (path, os.path.dirname(path)):
        if p in by:
            return by[p]
    return None


# ---------- consumers (who read a dataset, and how much) ----------

_CONS = {}


def _registry_signature():
    from natlang_neuralese.common import corpus_registry
    return corpus_registry.signature(REPO)


def consumers_index():
    """path -> [{run, how, amount}] from what runs recorded: GRPO pool.json pools, teacher-gen pool.json, sft-mix build.json
    inputs, SFT launch.json chains."""
    from natlang_neuralese.common.data_registry import journal_path
    key = tuple(sig(p) for p in glob.glob(OPS + '/grpo-*/run*/pool.json') + glob.glob(OPS + '/teacher-gen-*/*/pool.json')
                + glob.glob(REPO + '/runs/sft-*/build.json') + glob.glob(OPS + '/sft-v*/run*/launch.json')
                + [p for p in (str(journal_path()), REPO + '/training/corpus-registry.json') if os.path.exists(p)]) + (str(_registry_signature()),)
    if _CONS.get('key') == key:
        return _CONS['v']
    idx = {}

    def add(path, rec):
        idx.setdefault(os.path.normpath(path), []).append(rec)
    for pj in glob.glob(OPS + '/grpo-*/run*/pool.json'):
        run = os.path.relpath(os.path.dirname(pj), OPS)
        pj_ = read_json(pj, {})
        for p in pj_.get('pools') or []:
            add(p.get('path'), {'run': f'grpo:{run}', 'how': 'GRPO task pool', 'amount': f"{pj_.get('eligible')} eligible of {pj_.get('union_rows')} union rows (all pools)", 'sha256': p.get('sha256')})
        for e in pj_.get('excluded_errata') or []:
            add(e.get('path'), {'run': f'grpo:{run}', 'how': 'errata (excluded ids)', 'amount': f"{pj_.get('excluded_errata_ids')} ids"})
        if pj_.get('held_manifest'):
            add(pj_['held_manifest'], {'run': f'grpo:{run}', 'how': 'held exclusion', 'amount': f"{pj_.get('excluded_ids')} ids excluded"})
    for pj in glob.glob(OPS + '/teacher-gen-*/*/pool.json'):
        name = os.path.relpath(os.path.dirname(pj), OPS)
        pj_ = read_json(pj, {})
        for p in pj_.get('pools') or []:
            add(p.get('path'), {'run': f'teacher-gen:{name}', 'how': 'teacher task pool', 'amount': f"{pj_.get('eligible')} eligible"})
    for bj in glob.glob(REPO + '/runs/sft-*/build.json'):
        mix = os.path.basename(os.path.dirname(bj))
        b = read_json(bj, {})
        inputs = b.get('inputs') or {}
        for k, v in inputs.items():
            vals = v if isinstance(v, list) else [v]
            for x in vals:
                p = x.get('path') if isinstance(x, dict) else x
                if isinstance(p, str) and p.startswith('/'):
                    add(p, {'run': f'sft:{mix}', 'how': f'SFT build input ({k})', 'amount': None})
                    add(os.path.dirname(p), {'run': f'sft:{mix}', 'how': f'SFT build input ({k})', 'amount': None})
        for name, aux in ((b.get('mix') or {}).get('aux') or {}).items():
            if isinstance(aux, dict) and aux.get('path'):
                add(aux['path'], {'run': f'sft:{mix}', 'how': f'SFT aux {name}', 'amount': f"share {aux.get('share')}"})
                add(os.path.dirname(aux['path']), {'run': f'sft:{mix}', 'how': f'SFT aux {name}', 'amount': f"share {aux.get('share')}"})
    for r in sft_runs():
        ch = (r['launch'].get('args') or r['launch']).get('chains') if isinstance(r['launch'], dict) else None
        if isinstance(ch, str):
            add(ch, {'run': f"sft-run:{r['run']}", 'how': 'SFT training chains', 'amount': None})
            add(os.path.dirname(ch), {'run': f"sft-run:{r['run']}", 'how': 'SFT training chains', 'amount': None})
    reg = dreg()
    for r in reg.consumption:          # consumption records every consumer writes (grpo, teacher_gen, exp0_sft)
        for item in r.get('items') or []:
            ds = reg.datasets.get(item.get('id'))
            where = ds and ds.get('path')
            try:
                from natlang_neuralese.common.data_registry import absolute
                target = str(absolute(where)) if where else None
            except ValueError:
                target = None
            if target:
                add(os.path.realpath(target), {'run': r['run'], 'how': r['how'], 'amount': r.get('amount'),
                                               'sha256': item.get('sha256') or item.get('manifest_sha256'), 'time': r.get('time')})
    for ident, ds in reg.datasets.items():   # datasets built from it (producer records' inputs)
        for item in ds.get('inputs') or []:
            src = reg.datasets.get(item.get('id')) if isinstance(item, dict) else None
            if src:
                try:
                    from natlang_neuralese.common.data_registry import absolute
                    add(os.path.realpath(absolute(src['path'])), {'run': f'dataset:{ident}', 'how': f"input of {ds.get('kind') or 'dataset'} {ident}",
                                                                   'amount': None, 'sha256': item.get('sha256') or item.get('manifest_sha256')})
                except ValueError:
                    pass
    _CONS.update(key=key, v=idx)
    return idx


def consumers_of(*paths):
    idx = consumers_index()
    out, seen = [], set()
    for p in [x for q in paths if q for x in {os.path.normpath(q), os.path.realpath(q)}]:
        for rec in idx.get(p, []):
            k = (rec['run'], rec['how'])
            if k not in seen:
                seen.add(k)
                out.append(rec)
    return out


# ---------- dataset assembly ----------



def dreg():
    """The merged data registry (git layer + journal), reloaded when either changes."""
    from natlang_neuralese.common import data_registry
    return data_registry.load()


def _prov_registry(path):
    e = dreg().find(path) if path else None
    if not e:
        e = registry_entry_for(path)
    if not e:
        return None
    out = {k: e.get(k) for k in ('id', 'kind', 'layer', 'admission', 'training_admission', 'license_provenance', 'license',
                                 'derived_from', 'supersedes', 'superseded_by', 'note', 'owner', 'manifest_sha256', 'rows',
                                 'files', 'bytes', 'time') if e.get(k) is not None}
    if e.get('producer'):
        p = e['producer']
        out['producer'] = {'script': p.get('script'), 'git_commit': p.get('git_commit') or (p.get('code') or {}).get('git_commit'),
                           'dirty': p.get('dirty') if 'dirty' in p else (p.get('code') or {}).get('dirty')}
    if e.get('inputs'):
        out['inputs'] = [{k: i.get(k) for k in ('id', 'path', 'sha256', 'manifest_sha256') if i.get(k)} for i in e['inputs']][:50]
    return out


def _task_pool_ds(p, title, group, *, code_ref=None, protected=False, extra=None):
    d = os.path.dirname(p)
    f = file_facts(p)
    sides = {n: os.path.exists(f'{d}/{n}') for n in ('receipt.json', 'qualification.json', 'verification.json', 'selection.json', 'custody.json', 'repetition.json', 'build.json', 'protection-union.json')}
    reg = _prov_registry(d)
    ds = {'id': None, 'title': title, 'group': group, 'kind': 'held' if protected else 'rl-tasks', 'reader': 'held-set' if protected else 'jsonl',
          'item_kind': 'task', 'path': p, 'dir': d, 'format': 'JSONL, one natlang.program/2 task per line',
          'parts': [{'id': 'tasks', 'title': 'Tasks'}], 'parts_map': {'tasks': p}, 'part_kind': {'tasks': 'task'},
          'protected': protected, 'size_bytes': f['bytes'], 'rows': f['lines'], 'rows_estimated': f.get('estimated'), 'mtime': f.get('mtime'), 'missing': f.get('missing'),
          'provenance': {'registry': reg, 'code_ref': code_ref, 'records': [k for k, v in sides.items() if v],
                         'receipt': read_json(f'{d}/receipt.json', None) and {k: v for k, v in read_json(f'{d}/receipt.json', {}).items() if isinstance(v, (str, int, float))}},
          'consumers': consumers_of(p, d)}
    if extra:
        ds.update(extra)
    return ds


_CAT = {}


_BG = {}


def build_catalog(wait=100):
    """All datasets. Served from the last build (memory, else <cache>/catalog.json) while a background thread rebuilds it
    when it is older than 10 minutes: the first build stats and samples files on a contended HDD and can take minutes."""
    import threading
    if not _CAT.get('v'):
        disk = read_json(CACHE + '/catalog.json')
        if disk:
            _CAT.update(ts=disk['ts'], v=disk['v'])
    stale = _CAT.get('ts', 0) < time.time() - 600
    t = _BG.get('thread')
    if stale and not (t and t.is_alive()):
        t = _BG['thread'] = threading.Thread(target=_rebuild, daemon=True)
        t.start()
    if not _CAT.get('v'):
        t.join(wait)
        if not _CAT.get('v'):
            raise QueryError('The catalog is still being built (first build reads the HDD); try again in a minute.', 'busy')
    return _CAT['v']


def _rebuild():
    try:
        v = _build_catalog()
        _CAT.update(ts=time.time(), v=v)
        os.makedirs(CACHE, exist_ok=True)
        tmp = CACHE + '/catalog.json.tmp'
        json.dump({'ts': _CAT['ts'], 'v': v}, open(tmp, 'w'), default=str)
        os.replace(tmp, CACHE + '/catalog.json')
    except Exception:
        import traceback
        traceback.print_exc()


def _build_catalog():
    out = []
    c = code_constants()
    # RL task pools in POOLS
    for pool in task_pools():
        out.append({**_task_pool_ds(pool['path'], pool['title'], 'RL task pools', code_ref=pool['ref']), 'id': pool['id']})
    mt = (c.get('MEMETIC_TASKS') or {}).get('value')
    if mt:
        out.append({**_task_pool_ds(mt, os.path.basename(os.path.dirname(mt)), 'RL task pools', code_ref=_cref(c['MEMETIC_TASKS'], 'MEMETIC_TASKS')),
                    'id': 'memetic-tasks-' + os.path.basename(os.path.dirname(mt)).split('-')[-1]})
    held = (c.get('HELD') or {}).get('value')
    if held:
        d = os.path.dirname(held)
        out.append({**_task_pool_ds(d + '/cases.jsonl', 'held-v3 (the held-out set)', 'Held-out (protected)', code_ref=_cref(c['HELD'], 'HELD'), protected=True),
                    'id': 'held-v3', 'manifest': held,
                    'note': 'View only. 256 tasks paired against the base policy; training excludes these ids and their split groups (held_eval.exclusion_ids).'})
    er = (c.get('ERRATA') or {}).get('value')
    if er:
        files = sorted(glob.glob(er + '/*.jsonl'))
        out.append({'id': 'pool-errata', 'title': 'Pool errata (excluded task ids)', 'group': 'Edit layers', 'kind': 'index', 'reader': 'jsonl', 'item_kind': 'raw',
                    'path': er, 'parts': [{'id': os.path.basename(f), 'title': os.path.basename(f)} for f in files],
                    'parts_map': {os.path.basename(f): f for f in files}, 'part_kind': {os.path.basename(f): 'errata' for f in files},
                    'rows': sum(file_facts(f)['lines'] or 0 for f in files), 'size_bytes': sum(file_facts(f)['bytes'] or 0 for f in files),
                    'provenance': {'code_ref': f"grpo.py:{c['ERRATA']['line']} ERRATA"}, 'consumers': consumers_of(*files),
                    'note': 'Every *.jsonl here is excluded from GRPO and teacher-gen task pools at start/resume. ops-dashboard.jsonl is written by page edits.'})
    sd_set = {os.path.normpath(p) for p in (c.get('SD_TEACHER_SOURCES') or {}).get('value') or []}
    # GRPO runs and their held evals
    for r in grpo_runs():
        d = r['path']
        f = file_facts(d + '/train.jsonl')
        pj = read_json(d + '/pool.json', {})
        out.append({'id': r['id'], 'run': r['run'], 'title': r['run'], 'group': 'GRPO runs', 'kind': 'run', 'reader': 'grpo-run', 'path': d,
                    'format': 'run directory: train.jsonl, groups/, step-chains/, rollouts archive, held/',
                    'parts': [{'id': 'steps', 'title': 'Steps (selection)'}, {'id': 'groups', 'title': 'Groups and episodes'}, {'id': 'held', 'title': 'Held evals'}],
                    'rows': None, 'size_bytes': f['bytes'], 'mtime': f.get('mtime'),
                    'provenance': {'pool': {k: pj.get(k) for k in ('union_rows', 'excluded_ids', 'eligible', 'excluded_errata_ids', 'excluded_family_regex', 'held_manifest')},
                                   'pools': [p.get('path') for p in pj.get('pools') or []], 'rollouts': None},
                    'consumers': consumers_of(d)})
        for hd in sorted(glob.glob(d + '/held/step-*/result.json')):
            h = os.path.dirname(hd)
            out.append({'id': f"held-eval:{r['run']}:{os.path.basename(h)}", 'title': f"{r['run']} {os.path.basename(h)}", 'group': 'Held-out evaluations (protected)',
                        'kind': 'held', 'reader': 'held-eval', 'path': h, 'protected': True, 'parts': [{'id': 'tasks', 'title': 'Per task vs base'}, {'id': 'samples', 'title': 'Episodes'}],
                        'format': 'held eval directory (result.json, row-RRR/sample-KK/results.jsonl native traces)', 'run': r['run'], 'hidden': True})
    # teacher-gen campaigns
    for tc in teacher_campaigns():
        f = file_facts(tc['parts_map']['tasks'])
        pj = read_json(tc['path'] + '/pool.json', {})
        out.append({**tc, 'title': tc['name'], 'group': 'Teacher-generation campaigns', 'kind': 'teacher-demos', 'reader': 'teacher-gen', 'item_kind': 'manifest',
                    'format': 'manifest.jsonl (one task, its teacher episodes and outcomes) + episodes/tNNNNNN/rollouts.jsonl',
                    'parts': [{'id': 'tasks', 'title': 'Tasks and teacher episodes'}], 'part_kind': {'tasks': 'manifest'},
                    'rows': f['lines'], 'size_bytes': f['bytes'], 'mtime': f.get('mtime'),
                    'provenance': {'pools': [p.get('path') for p in pj.get('pools') or []], 'eligible': pj.get('eligible'),
                                   'launches': len(jsonl(tc['path'] + '/launches.jsonl', 200)), 'producer': 'scripts/neuralese_data/teacher_gen.py'},
                    'consumers': consumers_of(tc['path'], tc['parts_map']['tasks'])})
    # registry as one dataset
    reg, _ = registry()
    out.append({'id': 'corpus-registry', 'title': 'Corpus registry (training/corpora)', 'group': 'Registries', 'kind': 'index', 'reader': 'registry',
                'path': REGISTRY, 'parts': [{'id': 'entries', 'title': 'Entries'}], 'rows': len(reg.get('corpora', [])),
                'size_bytes': sum(e.stat().st_size for e in os.scandir(REGISTRY)), 'format': 'training/corpora/<id>.json (one registry entry each) + corpus-manifests/<id>.json (natlang.corpus-snapshot/1)',
                'provenance': {'writer': 'scripts/neuralese_data/register_corpora.py'}})
    # every other registered dataset (producer records, backfill, git entries with a kind)
    out += _registry_datasets(out, sd_set, c)
    for ds in out:
        ds.setdefault('protected', False)
        ds.setdefault('relations', {})
        if ds.get('code_consumer'):
            ds['consumers'] = (ds.get('consumers') or []) + [{'run': 'grpo (default)', 'how': ds['code_consumer'], 'amount': None}]
    _relations(out)
    _pending(out)
    return out


# kind -> (group, reader, item kind, part files) of a registry dataset's card
KIND_VIEW = {
    'rl-tasks': ('RL task pools', 'jsonl', 'task', {'tasks': 'cases.jsonl'}),
    'held': ('Held-out (protected)', 'held-set', 'task', {'tasks': 'cases.jsonl', 'dev': 'dev.jsonl', 'confirmation': 'confirmation.jsonl'}),
    'held-eval': ('Held-out evaluations (protected)', 'held-eval', None, {}),
    'teacher-demos': ('Teacher-generation campaigns', 'info', None, {}),
    'trajectories': ('SFT sources and teacher demonstrations', 'teacher-demos', 'demo',
                     {'teacher': 'episodes-teacher.jsonl.zst', 'own': 'episodes-own.jsonl.zst', 'v6': 'episodes-v6.jsonl.zst',
                      'episodes': 'episodes.jsonl.zst'}),
    'sft-rows': ('SFT mixes and built sets', 'sft-mix', 'sft_row', {'rows': 'rows.jsonl.zst', 'cases': 'cases.jsonl'}),
    'chains': ('Neuralese and operators', 'info', None, {}),
    'rollouts': ('GRPO rollout archives', 'info', None, {}),
    'step-chains': ('GRPO rollout archives', 'info', None, {}),
    'corpus': ('Upstream sources', 'info', None, {}),
    'index': ('Indexes', 'jsonl', 'raw', {'index': 'index.jsonl'}),
    'probe': ('Indexes', 'info', None, {}),
    'edits': ('Edit layers', 'info', None, {}),
    'archive': ('Archives (inventory only)', 'info', None, {}),
}


def _registry_datasets(out, sd_set, c):
    """Cards for the registry's datasets the providers above did not produce: what replaced the hand list."""
    from natlang_neuralese.common.data_registry import absolute
    reg = dreg()
    seen = {os.path.realpath(x) for d in out for x in (d.get('path'), d.get('dir')) if x}
    cards = []
    for ident, e in reg.datasets.items():
        kind = e.get('kind')
        if kind not in KIND_VIEW or e.get('retired'):
            continue
        try:
            d = str(absolute(e['path']))
        except (ValueError, KeyError):
            continue
        if os.path.realpath(d) in seen:
            continue
        group, reader, item_kind, files = KIND_VIEW[kind]
        protected = bool(e.get('protected')) or kind in ('held', 'held-eval') or str(e.get('admission') or '').startswith('evaluation-only')
        title = ident
        ds = {'id': f'reg:{ident}', 'title': title, 'group': group, 'kind': 'held' if kind == 'held-eval' else kind, 'reader': reader,
              'item_kind': item_kind, 'path': d, 'dir': d, 'protected': protected, 'format': e.get('format'),
              'note': e.get('note'), 'hidden': kind == 'held-eval',
              'provenance': {'registry': _prov_registry(d), 'producer': ((e.get('producer') or {}).get('script')),
                             'source': 'registry'},
              'relations': {k: e[k] for k in ('superseded_by', 'supersedes') if e.get(k)}}
        if os.path.normpath(d) in sd_set:
            ds['code_consumer'] = f"{_cref(c['SD_TEACHER_SOURCES'], 'SD_TEACHER_SOURCES')} (TeacherDemos, self-distillation)"
        if os.path.isfile(d):
            pm = {'tasks' if kind in ('rl-tasks', 'held') else 'file': d}
        else:
            pm = {k: f'{d}/{v}' for k, v in files.items() if os.path.exists(f'{d}/{v}')}
        if reader == 'sft-mix':
            if 'rows' not in pm:
                ds['reader'] = 'info'
            b = read_json(d + '/build.json', None) or read_json(d + '/merge.json', None)
            if b:
                mix = b.get('mix') or {}
                ds['mix'] = {'parts': mix.get('parts'), 'aux': {k: {x: y for x, y in v.items() if x in ('path', 'share', 'chains', 'loss_share')} for k, v in (mix.get('aux') or {}).items()} if isinstance(mix.get('aux'), dict) else None,
                             'funnel': b.get('funnel'), 'stats': b.get('stats'), 'code': b.get('code'), 'policy': b.get('policy'),
                             'inputs': {k: (v if not isinstance(v, dict) else {x: y for x, y in v.items() if not isinstance(y, (list, dict))}) for k, v in (b.get('inputs') or {}).items()} if isinstance(b.get('inputs'), dict) else None}
        kinds = {'sft-mix': {'rows': 'sft_row', 'cases': 'task'}, 'teacher-demos': {k: 'demo' for k in pm}}.get(ds['reader'], {k: item_kind or 'raw' for k in pm})
        ds.update(parts=[{'id': k, 'title': k} for k in pm], parts_map=pm, part_kind=kinds)
        if pm and kind not in ('archive',):
            sizes = [file_facts(p) for p in pm.values()]
            ds['size_bytes'] = sum(x['bytes'] or 0 for x in sizes)
            ds['rows'] = sum(x['lines'] or 0 for x in sizes) if all(x['lines'] is not None for x in sizes) else e.get('rows')
            ds['rows_estimated'] = any(x.get('estimated') for x in sizes)
        else:
            ds['size_bytes'], ds['rows'] = e.get('bytes'), e.get('rows')
        if reader in ('jsonl', 'held-set') and 'tasks' in pm:
            ds['path'] = pm['tasks']
        ds['consumers'] = consumers_of(d, *pm.values())
        cards.append(ds)
    return cards


def _pending(out):
    """Trainer default pools (grpo.py POOLS / registry role grpo-pool) that an active GRPO run does not read yet: they enter
    at that run's next start or resume on a newer pin. Active = train.jsonl written in the last two hours."""
    now = time.time()
    active = []
    for ds in out:
        if ds.get('reader') != 'grpo-run':
            continue
        try:
            if now - os.path.getmtime(ds['path'] + '/train.jsonl') > 7200:
                continue
        except OSError:
            continue
        rec = None
        for rec in jsonl(ds['path'] + '/runs.jsonl'):
            pass
        active.append({'run': ds['run'], 'id': ds['id'], 'pin': os.path.basename(str((rec or {}).get('pin') or '')) or None,
                       'started': (rec or {}).get('started')})
    for ds in out:
        ref = (ds.get('provenance') or {}).get('code_ref') or ''
        if not (ref.endswith(' POOLS') or ref.endswith('grpo-pool')):
            continue
        users = {c.get('run') for c in ds.get('consumers') or []}
        pend = [a for a in active if a['id'] not in users]
        if pend:
            ds['pending'] = pend


def _relations(out):
    """Derived-from / superseded-by / duplicates from registry fields and identical file signatures."""
    by_sig = {}
    for ds in out:
        p = ds.get('path')
        if p and os.path.isfile(p):
            try:
                by_sig.setdefault((os.path.getsize(p), os.path.basename(p)), []).append(ds['id'])
            except OSError:
                pass
        reg = (ds.get('provenance') or {}).get('registry') or {}
        for k in ('derived_from', 'supersedes', 'superseded_by'):
            if reg.get(k):
                ds['relations'][k] = reg[k]
    for ids in by_sig.values():
        if len(ids) > 1:
            for ds in out:
                if ds['id'] in ids:
                    ds['relations']['same_size_as'] = [i for i in ids if i != ds['id']]


def dataset(ds_id):
    for ds in build_catalog():
        if ds['id'] == ds_id:
            return ds
    raise QueryError(f'unknown dataset {ds_id}', 'not_found')


WHAT = {'rl-tasks': 'RL tasks with exact oracles (natlang programs, worlds, expected results)',
        'held': 'Held-out evaluation data: never trained on, view only',
        'run': 'GRPO run: per-step selection, sampled groups and episodes, held evals',
        'teacher-demos': 'Teacher attempts on pool tasks, with outcomes',
        'trajectories': 'Episodes: every model call with context, reply, tool calls and sampled tokens',
        'sft-rows': 'SFT rows: one model call each, context (weight 0) and trained target',
        'chains': 'Learner-ready chains (token ids with trained segments)',
        'corpus': 'Upstream source data, before conversion into tasks or rows',
        'index': 'Index or registry over other datasets',
        'rollouts': 'Archived GRPO episodes (one compressed file per group)',
        'step-chains': 'Exact learner batches of recent GRPO steps',
        'probe': 'Fixed probe calls scored after every step',
        'edits': 'Edit layer: exclusions, corrections and flags applied to other datasets',
        'archive': 'Inventory of a stored tree (file counts and sizes; not admitted as training data)'}


def describe(ds):
    """(one-line description, how the catalog found it) in plain words."""
    prov = ds.get('provenance') or {}
    what = ds.get('description') or WHAT.get(ds.get('kind'), '')
    if ds.get('reader') == 'teacher-gen':
        what = 'Teacher-generation campaign: tasks drawn from RL pools, teacher episodes and outcomes'
    elif ds.get('reader') == 'sft-mix':
        what = 'Built SFT mix: per-call rows from teacher demos, own RL successes and operators, with loss shares'
    ref = prov.get('code_ref') or ''
    if ref:
        name = ref.split()[-1] if not ref.startswith('registry role') else ref.split()[-1]
        found = {'POOLS': 'trainer task pools (grpo.py POOLS)', 'grpo-pool': 'registry role grpo-pool (trainer default pools)', 'MEMETIC_TASKS': 'trainer memetic tasks (grpo.py)', 'HELD': 'trainer held set (grpo.py HELD)',
                 'ERRATA': 'trainer errata directory (grpo.py)'}.get(name, f'registry role {name}' if ref.startswith('registry role') else f'trainer constant {name}')
    elif prov.get('registry'):
        found = 'corpus registry'
    elif ds.get('reader') == 'grpo-run':
        found = 'run directory (runs.jsonl)'
    elif ds.get('reader') == 'teacher-gen':
        found = 'teacher-gen campaign directory'
    elif prov.get('source') == 'registry':
        found = 'data registry (' + str(((prov.get('registry') or {}).get('layer')) or 'journal') + ')'
    elif ds.get('reader') == 'registry':
        found = 'the registry file itself'
    else:
        found = 'run records'
    return what, found


def _card(ds):
    keep = ('id', 'title', 'group', 'kind', 'reader', 'path', 'protected', 'size_bytes', 'rows', 'rows_estimated', 'mtime', 'missing', 'consumers',
            'relations', 'consumers_note', 'note', 'run', 'hidden', 'pending')
    out = {k: ds.get(k) for k in keep if ds.get(k) is not None}
    prov = ds.get('provenance') or {}
    out['what'], out['found_via'] = describe(ds)
    out['format'] = ds.get('format')
    out['provenance_brief'] = {'registered': bool(prov.get('registry')), 'code_ref': prov.get('code_ref'), 'producer': prov.get('producer'),
                               'records': prov.get('records'), 'license': (prov.get('registry') or {}).get('license_provenance') or (prov.get('registry') or {}).get('license')}
    return out


@handler('data.catalog')
def data_catalog(_):
    cat = build_catalog()
    return {'datasets': [_card(d) for d in cat if not d.get('hidden')], 'generated': int(_CAT.get('ts', time.time()) * 1000),
            'sources': {'code': GRPO, 'registry': REGISTRY, 'journal': _journal_path()}}


def _journal_path():
    from natlang_neuralese.common.data_registry import journal_path
    return str(journal_path())


@handler('data.dataset')
def data_dataset(inp):
    ds = dict(dataset(inp.get('ds')))
    ds.pop('parts_map', None)
    ds['what'], ds['found_via'] = describe(ds)
    if ds['reader'] == 'grpo-run':
        from data_items import rollout_archive, run_args
        args, rec = run_args(ds['path'])
        ds['args'] = args
        ds['settings'] = (rec or {}).get('args') or {}
        ds['code'] = (rec or {}).get('code')
        ds['started'] = (rec or {}).get('started')
        pj = read_json(ds['path'] + '/pool.json', {})
        ds['errata_files'] = [p.get('path') for p in pj.get('excluded_errata') or []]
        ds['rollouts'] = rollout_archive(ds['path'])
    if ds.get('manifest'):
        m = read_json(ds['manifest'], {})
        ds['held_manifest'] = {k: m.get(k) for k in ('seed', 'included', 'by_level', 'families', 'also_excludes', 'cases', 'pool') if k in m}
    return ds


@handler('data.registry')
def data_registry(inp):
    """Corpus registry entries: {q?, filter{admission, owner}, offset, limit} or {id} for one entry with its manifest."""
    reg, _ = registry()
    if inp.get('id'):
        e = next((x for x in reg.get('corpora', []) if x.get('id') == inp['id']), None)
        if not e:
            raise QueryError('no such registry entry', 'not_found')
        man = read_json(f"{REPO}/training/corpus-manifests/{e['id']}.json", None)
        from natlang_neuralese.common.data_registry import absolute
        try:
            full = str(absolute(e.get('path', '')))
        except ValueError:
            full = os.path.join(REPO, e.get('path', ''))
        return {'kind': 'registry_entry', 'entry': e, 'manifest': man and {**{k: v for k, v in man.items() if k != 'files'}, 'files': (man.get('files') or [])[:300]},
                'exists': os.path.exists(full), 'realpath': os.path.realpath(full)}
    q = (inp.get('q') or '').lower()
    f = inp.get('filter') or {}
    rows = []
    for e in reg.get('corpora', []):
        r = {'id': e.get('id'), 'path': e.get('path'), 'owner': e.get('owner'), 'admission': e.get('admission') or e.get('source_class'),
             'training_admission': e.get('training_admission'), 'superseded_by': e.get('superseded_by')}
        if q and q not in json.dumps(e).lower():
            continue
        if any(v and str(r.get(k)) != str(v) for k, v in f.items()):
            continue
        rows.append(r)
    fac = {}
    for k in ('admission', 'owner'):
        cnt = {}
        for r in rows:
            cnt[r.get(k)] = cnt.get(r.get(k), 0) + 1
        fac[k] = sorted(([str(a), b] for a, b in cnt.items()), key=lambda x: -x[1])[:40]
    off, lim = int(inp.get('offset') or 0), min(int(inp.get('limit') or 100), 500)
    return {'total': len(rows), 'offset': off, 'rows': rows[off:off + lim], 'facets': fac}


@handler('data.search')
def data_search(inp):
    """Global search: dataset titles/ids, and task ids / families across the task pools (from their cached indexes)."""
    q = (inp.get('q') or '').strip().lower()
    if len(q) < 2:
        return {'datasets': [], 'tasks': []}
    cat = build_catalog()
    dss = [_card(d) for d in cat if q in d['id'].lower() or q in (d.get('title') or '').lower()][:40]
    tasks = []
    for ds in cat:
        if ds.get('item_kind') == 'task' and ds.get('path') and os.path.isfile(ds['path']) and (ds.get('rows') or 0) < 60000:
            for loc, s in line_index(ds['path'], task_summary):
                if q in (s.get('id') or '').lower() or q in (s.get('family') or '').lower():
                    tasks.append({'ds': ds['id'], 'protected': ds.get('protected'), **{k: s.get(k) for k in ('id', 'family', 'level', 'source')}})
                    if len(tasks) >= 200:
                        break
        if len(tasks) >= 200:
            break
    return {'datasets': dss, 'tasks': tasks}
