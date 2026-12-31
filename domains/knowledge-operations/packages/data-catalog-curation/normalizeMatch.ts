// Crisp deterministic entity-matching helpers for product and catalog record pairs.
// Pure string/logic builders — no Node fs imports. Exported functions are auto-bound in the Executor's eval scope.

const STOP = new Set([
  'the', 'a', 'an', 'and', 'or', 'for', 'with', 'from', 'to', 'of', 'in', 'on', 'by', 'at', 'is', 'it', 'its',
  'upgrade', 'upgrades', 'version', 'ver', 'edition', 'editions', 'pack', 'pc', 'mac', 'macintosh',
  'macos', 'macosx', 'win', 'windows', 'linux', 'dvd', 'cd', 'cd-rom', 'cdrom', 'dvd-rom', 'dvdrom',
  'product', 'package', 'packaged', 'user', 'users', 'license', 'licenses', 'additional',
  'server', 'servers', 'client', 'clients', 'media', 'hybrid', 'audio', 'video',
  'game', 'games', 'suite',
]);

export function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 0 && !STOP.has(w)).join(' ');
}

export function normalizeManufacturer(mfr: string): string {
  return mfr.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 0 && !STOP.has(w)).join(' ');
}

export function coreTokens(title: string): string[] {
  return normalizeTitle(title).split(' ').filter(w => w.length > 0);
}

export function titleMatches(leftTitle: string, rightTitle: string): boolean {
  const lt = normalizeTitle(leftTitle);
  const rt = normalizeTitle(rightTitle);
  if (lt === rt) return true;
  const lTokens = coreTokens(leftTitle);
  const rTokens = coreTokens(rightTitle);
  if (lTokens.length === 0 || rTokens.length === 0) return false;
  const rSet = new Set(rTokens);
  const overlap = lTokens.filter(t => rSet.has(t)).length;
  const minLen = Math.min(lTokens.length, rTokens.length);
  if (overlap >= minLen) return true;
  const overlapRatio = overlap / Math.max(lTokens.length, rTokens.length);
  return overlapRatio >= 0.6 && overlap >= 4;
}

export function manufacturerMatches(leftMfr: string, rightMfr: string): boolean {
  const lm = normalizeManufacturer(leftMfr);
  const rm = normalizeManufacturer(rightMfr);
  if (lm.length === 0 || rm.length === 0) return true;
  if (lm === rm) return true;
  const lTokens = lm.split(' ').filter(t => t.length > 0);
  const rTokens = rm.split(' ').filter(t => t.length > 0);
  const rSet = new Set(rTokens);
  const overlap = lTokens.filter(t => rSet.has(t)).length;
  return overlap >= Math.min(lTokens.length, rTokens.length);
}

export function isMatch(left: { title: string; manufacturer: string }, right: { title: string; manufacturer: string }): boolean {
  return titleMatches(left.title, right.title) && manufacturerMatches(left.manufacturer, right.manufacturer);
}
