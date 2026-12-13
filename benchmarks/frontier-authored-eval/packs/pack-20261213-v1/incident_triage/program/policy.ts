import type { Cause, CiIncident, Evidence, FailureClass, IncidentTriage, KnownFlake, OwnerTeam, OwnershipRule, RetryAttempt } from './types.js';

export function retries(history: RetryAttempt[]) {
  const failed = history.filter(a => a.status === 'failed');
  const firstFailure = failed.reduce((n, a) => Math.min(n, a.attempt), Infinity);
  return {
    failures: failed.length,
    passed: history.some(a => a.status === 'passed'),
    recovered: history.some(a => a.status === 'passed' && a.attempt > firstFailure)
  };
}

function containsName(text: string, name: string): boolean {
  const literal = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|[^\\w])' + literal + '(?!\\w)').test(text);
}

function matches(entry: KnownFlake, test: string, diagnostic: string): boolean {
  const name = entry.test_name.trim();
  const signature = entry.signature.trim();
  return (name !== '' && (containsName(test, name) || containsName(diagnostic, name))) ||
    (signature !== '' && diagnostic.includes(signature));
}

// A catalog hit somewhere in the log is only a candidate. Require a second
// match inside the failing test or its diagnostic to exclude passing tests.
export function candidates(item: CiIncident): KnownFlake[] {
  return item.known_flakes.filter(entry => matches(entry, '', item.log_excerpt));
}

function knownFailure(item: CiIncident, evidence: Evidence): boolean {
  const { log_excerpt: log } = item;
  const test = log.includes(evidence.test) ? evidence.test : '';
  const diagnostic = log.includes(evidence.diagnostic) ? evidence.diagnostic : '';
  return item.known_flakes.some(entry => matches(entry, test, diagnostic));
}

function classify(item: CiIncident, cause: Cause, evidence: Evidence, recovered: boolean): FailureClass {
  if (cause === 'systemic_infra' || cause === 'persistent_registry' || cause === 'transient_infra')
    return 'infra_hiccup';
  if (recovered || cause === 'intermittent_test' ||
      (cause === 'test_failure' && knownFailure(item, evidence))) return 'flake';
  return 'regression';
}

function clean(path: string): string {
  return path.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/:\d+(?::\d+)?:?$/, '');
}

export function pathOwner(path: string, rules: OwnershipRule[]): OwnerTeam | undefined {
  const file = clean(path);
  const prefixes = rules.flatMap(rule => rule.paths.map(p => ({
    team: rule.team, prefix: clean(p).replace(/\/+$/, '') + '/'
  }))).filter(p => p.prefix !== '/').sort((a, b) => b.prefix.length - a.prefix.length);
  return prefixes.find(p => file.startsWith(p.prefix))?.team;
}

export function directOwner(item: CiIncident, evidence: Evidence): OwnerTeam | undefined {
  const file = clean(evidence.path);
  const rules = item.service_ownership;
  if (!file || !clean(item.log_excerpt).includes(file)) {
    // A qualified test identifier can identify a crate even on an unrelated PR.
    const namespace = evidence.test.split('::')[0];
    if (!namespace || !evidence.test.includes('::') || !item.log_excerpt.includes(evidence.test)) return undefined;
    const teams = new Set(rules.filter(rule => rule.paths.some(p =>
      clean(p).split('/').filter(Boolean).at(-1)?.replaceAll('-', '_') === namespace
    )).map(rule => rule.team));
    return teams.size === 1 ? [...teams][0] : undefined;
  }
  const changed = item.changed_files.map(clean).filter(p => p === file || file.endsWith('/' + p));
  const relative = changed.sort((a, b) => b.length - a.length)[0] ??
    file.split('/').map((_, i, parts) => parts.slice(i).join('/')).find(p => pathOwner(p, rules));
  return pathOwner(relative ?? file, rules) ??
    (/^(ci|docker)\//.test(relative ?? file) ? 'build-infra' : undefined);
}

export function policy(item: CiIncident, cause: Cause, evidence: Evidence):
    Omit<IncidentTriage, 'owner_team'> {
  const { failures, passed, recovered } = retries(item.retry_history);
  const classification = classify(item, cause, evidence, recovered);
  const main = item.branch === 'main' || item.branch === 'refs/heads/main';
  const systemic = cause === 'systemic_infra' || (main && cause === 'persistent_registry');
  const infra = classification === 'infra_hiccup';
  const recommended_action = classification === 'regression' ? 'block_merge'
    : infra ? (systemic || failures >= 2 ? 'page_infra' : 'auto_retry')
    : failures >= 2 && !passed ? 'quarantine_test' : 'auto_retry';
  return {
    classification,
    recommended_action,
    blocking: recommended_action === 'block_merge' || recommended_action === 'page_infra',
    suspected_root_cause: evidence.explanation.trim() || evidence.diagnostic.trim() || cause.replaceAll('_', ' ')
  };
}
