import test from 'node:test';
import assert from 'node:assert/strict';
import { candidates, directOwner, pathOwner, policy } from './policy.ts';

const evidence = { path: '', test: 'vault::rotate', diagnostic: 'deadline exceeded', explanation: 'Rotation timed out.' };
const incident = {
  branch: 'topic',
  changed_files: ['lib/query/parser.rs'],
  log_excerpt: 'test vault::rotate_old ... ok\ntest vault::rotate ... FAILED\ndeadline exceeded',
  known_flakes: [],
  service_ownership: [
    {team: 'query-planner', paths: ['lib/']},
    {team: 'security-platform', paths: ['lib/vault/']}
  ],
  retry_history: [{attempt: 2, status: 'failed'}, {attempt: 1, status: 'failed'}]
};
const single = {...incident, retry_history: incident.retry_history.slice(1)};
const pass = {attempt: 3, status: 'passed'};

test('longest directory prefix and namespace, independent of edits', () => {
  assert.equal(pathOwner('./lib/vault/key.rs:20:3', incident.service_ownership), 'security-platform');
  assert.equal(pathOwner('lib/vaulting/key.rs', incident.service_ownership), 'query-planner');
  assert.equal(directOwner(incident, evidence), 'security-platform');
  const path = '/runner/work/lib/vault/key.rs';
  assert.equal(directOwner({...incident, log_excerpt: path + ':22'}, {...evidence, path}), 'security-platform');
});

test('passing catalog entry and substring collisions are excluded', () => {
  const item = {...incident, known_flakes: [{test_name:'rotate_old', signature:''}, {test_name:'rot',signature:''}]};
  assert.equal(candidates(item).length, 1);
  assert.equal(policy(item, 'test_failure', evidence).recommended_action, 'block_merge');
});

test('name or signature independently establishes flakiness', () => {
  for (const entry of [{test_name:'rotate',signature:''}, {test_name:'other', signature:'deadline exceeded'}]) {
    const item = {...incident, known_flakes: [entry]};
    const result = policy(item, 'test_failure', evidence);
    assert.equal(result.recommended_action, 'quarantine_test');
    assert.equal(result.blocking, false);
    assert.equal(policy({...single, known_flakes:[entry]}, 'test_failure', evidence).recommended_action, 'auto_retry');
  }
});

test('recovery follows attempt number, even with unordered history', () => {
  const recovered = {...incident, retry_history: [pass, ...incident.retry_history]};
  assert.equal(policy(recovered, 'test_failure', evidence).recommended_action, 'auto_retry');
  assert.equal(policy(recovered, 'transient_infra', evidence).recommended_action, 'page_infra');
  const earlier = {...incident, retry_history: [{...pass, attempt:0}, ...incident.retry_history]};
  assert.equal(policy(earlier, 'test_failure', evidence).classification, 'regression');
});

test('paging thresholds and blocking stay coupled', () => {
  for (const [item, cause, page] of [
    [single, 'systemic_infra', true], [single, 'transient_infra', false],
    [incident, 'transient_infra', true], [single, 'persistent_registry', false],
    [{...single, branch:'main'}, 'persistent_registry', true]
  ]) {
    const result = policy(item, cause, evidence);
    assert.equal(result.recommended_action, page ? 'page_infra' : 'auto_retry');
    assert.equal(result.blocking, page);
  }
});
