export interface TarPlan { create: string; integrity: string; list: string }
/** Quote one literal POSIX shell argument, rejecting NUL. */
export function shellArgument(value: string): string {
  if (value.includes('\u0000')) throw new Error('NUL is not a shell argument');
  return "'" + value.replace(/'/g, "'\"'\"'") + "'";
}
/** Build GNU tar commands for directory contents with literal relative exclusions. */
export function tarContents(source: string, output: string, excluded: readonly string[] = []): TarPlan {
  for (const path of [source, output]) {
    if (!path.startsWith('/') || path.includes('\u0000') || /[\r\n]/.test(path)) throw new Error('Use absolute single-line paths');
  }
  const exclusions = excluded.map(path => {
    if (!path || path.split('/').some(part => !part || part === '.' || part === '..') || /[\r\n\u0000]/.test(path)) throw new Error('Use relative exclusion components');
    return '--exclude=' + shellArgument('./' + path);
  });
  return {
    create: ['tar', '--no-wildcards', ...exclusions, '-czf', shellArgument(output), '-C', shellArgument(source), '.'].join(' '),
    integrity: 'gzip -t -- ' + shellArgument(output),
    list: 'tar -tzf ' + shellArgument(output)
  };
}
/** Find excluded directory members in a complete newline-delimited tar listing. */
export function excludedMembers(listing: string, directory: string): string[] {
  const clean = (name: string): string => name.replace(/^(\.\/)+/, '').replace(/\/+$/, '');
  const target = clean(directory);
  if (!target || target.startsWith('/') || target.split('/').includes('..')) throw new Error('Expected relative directory');
  return listing.split('\n').filter(name => name.length > 0 && (clean(name) === target || clean(name).startsWith(target + '/')));
}
