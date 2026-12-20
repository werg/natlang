"""Live open-goal catalog compatibility, holdout registry validation, and round-driver --live-work wiring."""
import copy
import json
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
for p in (REPO / 'training/neuralese', REPO, REPO / 'scripts/neuralese_data'):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))
import expert_iteration as ei  # noqa: E402
import sft_sources  # noqa: E402


def test_rounds_link_the_live_works_build_against_their_registry_and_fill_them_first(tmp_path, monkeypatch):
    sys.path.insert(0, str(REPO / 'tests/neuralese'))
    from test_async_train import _driver
    live = tmp_path / 'live-work'
    live.mkdir()
    (live / 'episodes-0000.jsonl.zst').write_bytes(b'x')
    (live / ei.LIVE_REGISTRY).write_text('{}\n')
    ei_mod, d = _driver(tmp_path, monkeypatch, argv=['--live-work', str(live)])
    work = Path(d.c.work)
    work.mkdir(parents=True, exist_ok=True)
    assert ei_mod.link_live_works(work, [live]) == 1 and ei_mod.link_live_works(work, [live]) == 0
    assert (work / 'episodes-0000-live-work.jsonl.zst').resolve() == (live / 'episodes-0000.jsonl.zst').resolve()
    (live / 'episodes-0001.jsonl.zst').write_bytes(b'y')                 # the next wave
    assert ei_mod.link_live_works(work, [live]) == 1
    cur = d.controller.current
    d.collect_dir(cur).mkdir(parents=True)
    (d.collect_dir(cur) / 'runs.jsonl').write_text(json.dumps({'started': 0}) + '\n')
    _, _, build = d.prepare_plan(d.root / 'r0001', [cur])
    assert build[build.index('--live-holdout-registry') + 1] == str(live / ei.LIVE_REGISTRY)
    monkeypatch.setattr('natlang_neuralese.common.data_registry.role_paths', lambda role, **kw: ['/role/work'])
    fill = d.c.fill_command({'sglang': 's', 'url': 'u', 'export': 'e'})
    works = [fill[i + 1] for i, x in enumerate(fill) if x == '--work']
    assert works[0] == str(live) and fill[fill.index('--prefer-work') + 1] == str(live)
    assert fill[fill.index('--rescan-minutes') + 1] == '30'
    assert fill[fill.index('--registry-repo') + 1] == str(d.c.live_data_owner())
    assert '--registry-ref' not in fill  # standing generation follows later publications
    assert build[build.index('--registry-repo') + 1] == str(d.c.live_data_owner())
    (tmp_path / 'other').mkdir()
    (tmp_path / 'other' / ei.LIVE_REGISTRY).write_text('{"different": 1}\n')
    with pytest.raises(SystemExit, match='different holdout registries'):
        ei_mod.live_holdout_registry([live, tmp_path / 'other'])
    assert ei_mod.live_holdout_registry([tmp_path]) is None


def identity_catalog(tmp_path):
    from live_teacher_sources import open_goal_fingerprint
    goal = 'Explain the café change.\nKeep "approved" exact.'
    rows = [{'taskId': f'vibestudio:{split}', 'interaction': 'open-user-goal', 'split': split,
             'sourceGroups': [f'{split}-world', f'{split}-source'], 'scenario': f'case-{split}',
             'goalSha256': open_goal_fingerprint(goal + split)[1], 'requiresReview': False,
             'entry': {'program': 'old.nl', 'callable': 'old', 'resultType': 'OldReport', 'skill': 'research',
                       'arguments': {'goal': goal + split, 'scope': 'owned'},
                       'argumentJson': {'goal': json.dumps(goal + split), 'scope': '"owned"'},
                       'parameterNames': ['scope', 'goal'], 'inputValues': ['owned', goal + split]}}
            for split in ('train', 'validation', 'test')]
    root, work = tmp_path / 'catalog-campaign', tmp_path / 'catalog-work'
    root.mkdir(); work.mkdir()
    source = root / 'catalog.jsonl'
    raw = ''.join(json.dumps(row) + '\n' for row in rows)
    source.write_text(raw)
    snapshot = work / ei.LIVE_REGISTRY
    snapshot.write_text(raw)
    return rows, root, work, source, snapshot


def test_catalog_metadata_updates_preserve_immutable_held_snapshot_and_registration(tmp_path):
    import hashlib
    from live_catalog_identity import compatible_catalogs
    rows, root, work, source, snapshot = identity_catalog(tmp_path)
    original = snapshot.read_bytes()
    before_held = (set(), set(), set())
    training = sft_sources.live_holdout_registry(snapshot, before_held)
    updated = copy.deepcopy(rows)
    for row in updated:
        row['requiresReview'] = True
        row['entry'].update(program='semantic-entry.nl', callable='semanticEntry', resultType='Findings')
        row['devices'] = ['desktop']
        row['sourceGroups'].reverse()  # group membership is a set, not an execution ordering
    source.write_text(''.join(json.dumps(row, sort_keys=True) + '\n' for row in reversed(updated)))
    receipt = compatible_catalogs(snapshot, source)
    assert snapshot.read_bytes() == original
    after_held = (set(), set(), set())
    assert sft_sources.live_holdout_registry(source, after_held) == training
    assert after_held == before_held
    sft_sources.require_registered_open_goal({'task_id': rows[0]['taskId'], 'source_groups': rows[0]['sourceGroups'],
        'open_goal': rows[0]['entry']['arguments']['goal']}, training)
    assert receipt['snapshot_sha256'] == hashlib.sha256(original).hexdigest()
    assert receipt['current_sha256'] == hashlib.sha256(source.read_bytes()).hexdigest()
    assert receipt['snapshot_sha256'] != receipt['current_sha256']
    assert len(receipt['execution_metadata_changes']) == 3
    assert 'entry.resultType' in receipt['execution_metadata_changes'][0]['fields']
    assert receipt['validator_sha256'] == hashlib.sha256((REPO/'scripts/neuralese_data/live_catalog_identity.py').read_bytes()).hexdigest()


@pytest.mark.parametrize('mutation', ['add', 'drop', 'id', 'split', 'groups', 'interaction', 'digest',
    'actual-goal', 'encoded-goal', 'bound-goal', 'non-goal-input', 'unknown', 'unknown-entry', 'duplicate', 'metadata-type'])
def test_catalog_identity_changes_fail_even_with_unchanged_digest_or_review_flags(tmp_path, mutation):
    from live_catalog_identity import compatible_catalogs
    rows, root, work, source, snapshot = identity_catalog(tmp_path)
    original = snapshot.read_bytes()
    row = rows[-1]  # exercise actual held rows, not only training registration
    if mutation == 'add': rows.append({**row, 'taskId': 'vibestudio:added'})
    elif mutation == 'drop': rows.pop()
    elif mutation == 'id': row['taskId'] = 'vibestudio:renamed'
    elif mutation == 'split': row['split'] = 'train'
    elif mutation == 'groups': row['sourceGroups'] = ['different-world']
    elif mutation == 'interaction': row['interaction'] = 'assigned-workflow'
    elif mutation == 'digest': row['goalSha256'] = 'b' * 64
    elif mutation == 'actual-goal': row['entry']['arguments']['goal'] += ' changed'
    elif mutation == 'encoded-goal': row['entry']['argumentJson']['goal'] = '"Other goal"'
    elif mutation == 'bound-goal': row['entry']['inputValues'][1] = 'Other goal'
    elif mutation == 'non-goal-input': row['entry']['arguments']['scope'] = 'foreign'
    elif mutation == 'unknown': row['futureAuthority'] = 'foreign'
    elif mutation == 'unknown-entry': row['entry']['futureInput'] = 'foreign'
    elif mutation == 'duplicate': rows.append(row)
    elif mutation == 'metadata-type': row['requiresReview'] = 'false'
    source.write_text(''.join(json.dumps(row) + '\n' for row in rows))
    with pytest.raises((ValueError, TypeError, KeyError)):
        compatible_catalogs(snapshot, source)
    assert snapshot.read_bytes() == original


def test_registry_validates_actual_goal_even_without_comparison(tmp_path):
    rows, _, _, source, _ = identity_catalog(tmp_path)
    rows[0]['entry']['arguments']['goal'] = 'Forged goal with retained hash'
    source.write_text(''.join(json.dumps(row) + '\n' for row in rows))
    with pytest.raises(ValueError, match='actual goal differs'):
        sft_sources.live_holdout_registry(source, (set(), set(), set()))


def test_round_driver_accepts_metadata_only_registry_differences(tmp_path):
    rows, _, work, source, snapshot = identity_catalog(tmp_path)
    other = tmp_path/'other-work'; other.mkdir()
    rows[0]['requiresReview'] = True
    rows[0]['entry']['resultType'] = 'Findings'
    (other/ei.LIVE_REGISTRY).write_text(''.join(json.dumps(row) + '\n' for row in reversed(rows)))
    assert ei.live_holdout_registry([work, other]) == snapshot
    rows[-1]['sourceGroups'] = ['unregistered-held-group']
    (other/ei.LIVE_REGISTRY).write_text(''.join(json.dumps(row) + '\n' for row in rows))
    with pytest.raises(SystemExit, match='different holdout registries'):
        ei.live_holdout_registry([work, other])


def add_adapter_default(row, value=None):
    entry = row['entry']
    entry['arguments']['research'] = value
    entry['argumentJson']['research'] = json.dumps(value)
    entry['parameterNames'].append('research')
    entry['inputValues'].append(value)
    entry['adapterDefaults'] = {'values': {'research': value},
        'source': {'path': 'skills/open-user-goal/entries.json', 'sha256': 'a' * 64}}


def test_source_declared_empty_adapter_context_preserves_held_task_and_actual_bindings(tmp_path):
    from live_catalog_identity import compatible_catalogs
    rows, root, work, source, snapshot = identity_catalog(tmp_path)
    before = snapshot.read_bytes()
    for row in rows:
        add_adapter_default(row)
    source.write_text(''.join(json.dumps(row) + '\n' for row in rows))
    proof = compatible_catalogs(snapshot, source)
    assert snapshot.read_bytes() == before
    assert rows[0]['entry']['arguments']['research'] is None
    assert rows[0]['entry']['parameterNames'][-1] == 'research'
    assert all('entry.adapterDefaults' in item['fields'] for item in proof['execution_metadata_changes'])


@pytest.mark.parametrize('mutation', ['undeclared-null', 'nonnull', 'encoded', 'positional',
    'binding-absent', 'default-differs', 'goal', 'source-absolute', 'source-escape', 'source-hash',
    'source-extra', 'metadata-null', 'unhashable-name'])
def test_adapter_metadata_cannot_hide_task_evidence_or_incoherent_bindings(tmp_path, mutation):
    from live_catalog_identity import compatible_catalogs
    rows, root, work, source, snapshot = identity_catalog(tmp_path)
    original = snapshot.read_bytes()
    row = rows[0]
    add_adapter_default(row)
    entry = row['entry']
    if mutation == 'undeclared-null': del entry['adapterDefaults']
    elif mutation == 'nonnull':
        entry['arguments']['research'] = {'findings': 'new actual evidence'}
        entry['argumentJson']['research'] = json.dumps(entry['arguments']['research'])
        entry['inputValues'][-1] = entry['arguments']['research']
        entry['adapterDefaults']['values']['research'] = entry['arguments']['research']
    elif mutation == 'encoded': entry['argumentJson']['research'] = '"different"'
    elif mutation == 'positional': entry['inputValues'][-1] = 'different'
    elif mutation == 'binding-absent': del entry['arguments']['research']
    elif mutation == 'default-differs': entry['adapterDefaults']['values']['research'] = 'different'
    elif mutation == 'goal': entry['adapterDefaults']['values'] = {'goal': None}
    elif mutation == 'source-absolute': entry['adapterDefaults']['source']['path'] = '/tmp/entries.json'
    elif mutation == 'source-escape': entry['adapterDefaults']['source']['path'] = '../entries.json'
    elif mutation == 'source-hash': entry['adapterDefaults']['source']['sha256'] = 'not-a-hash'
    elif mutation == 'source-extra': entry['adapterDefaults']['source']['trustMe'] = True
    elif mutation == 'metadata-null': entry['adapterDefaults'] = None
    elif mutation == 'unhashable-name': entry['parameterNames'][-1] = []
    source.write_text(''.join(json.dumps(row) + '\n' for row in rows))
    with pytest.raises((ValueError, TypeError, KeyError)):
        compatible_catalogs(snapshot, source)
    assert snapshot.read_bytes() == original


def test_adapter_default_projection_has_strict_input_identity_optout(tmp_path, monkeypatch):
    from live_catalog_identity import compatible_catalogs
    rows, root, work, source, snapshot = identity_catalog(tmp_path)
    for row in rows:
        add_adapter_default(row)
    source.write_text(''.join(json.dumps(row) + '\n' for row in rows))
    monkeypatch.setenv('NATLANG_CATALOG_ADAPTER_DEFAULTS', '0')
    with pytest.raises(ValueError):
        compatible_catalogs(snapshot, source)


def test_adapter_declaration_can_describe_existing_identical_legacy_empty_context(tmp_path):
    from live_catalog_identity import compatible_catalogs
    rows, root, work, source, snapshot = identity_catalog(tmp_path)
    for row in rows:
        add_adapter_default(row)
        del row['entry']['adapterDefaults']
    original = ''.join(json.dumps(row) + '\n' for row in rows)
    snapshot.write_text(original)
    for row in rows:
        row['entry']['adapterDefaults'] = {'values': {'research': None},
            'source': {'path': 'skills/open-user-goal/entries.json', 'sha256': 'a' * 64}}
    source.write_text(''.join(json.dumps(row) + '\n' for row in rows))
    assert compatible_catalogs(snapshot, source)['tasks'] == 3
    assert snapshot.read_text() == original


@pytest.mark.parametrize('mutation', ['nonnull-legacy', 'legacy-encoded-disagrees', 'legacy-positional-disagrees'])
def test_adapter_declaration_never_erases_different_legacy_context(tmp_path, mutation):
    from live_catalog_identity import compatible_catalogs
    rows, root, work, source, snapshot = identity_catalog(tmp_path)
    for row in rows:
        add_adapter_default(row)
        del row['entry']['adapterDefaults']
    if mutation == 'nonnull-legacy':
        entry = rows[0]['entry']
        entry['arguments']['research'] = 'actual original evidence'
        entry['argumentJson']['research'] = '"actual original evidence"'
        entry['inputValues'][-1] = 'actual original evidence'
    elif mutation == 'legacy-encoded-disagrees': rows[0]['entry']['argumentJson']['research'] = '"other"'
    else: rows[0]['entry']['inputValues'][-1] = 'other'
    snapshot.write_text(''.join(json.dumps(row) + '\n' for row in rows))
    for row in rows:
        row['entry']['arguments']['research'] = None
        row['entry']['argumentJson']['research'] = 'null'
        row['entry']['inputValues'][-1] = None
        row['entry']['adapterDefaults'] = {'values': {'research': None},
            'source': {'path': 'skills/open-user-goal/entries.json', 'sha256': 'a' * 64}}
    source.write_text(''.join(json.dumps(row) + '\n' for row in rows))
    with pytest.raises(ValueError): compatible_catalogs(snapshot, source)
