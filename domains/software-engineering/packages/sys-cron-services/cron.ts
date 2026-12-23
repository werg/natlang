/** Quote one literal shell argument, rejecting NUL and line breaks. */
export function shellArgument(value: string): string {
  if (/[\0\r\n]/.test(value)) throw new Error('Expected single-line shell argument');
  return "'" + value.replace(/'/g, "'\"'\"'") + "'";
}

/** Render a Bash wrapper sourcing a readable config before executing Python. */
export function pythonCronWrapper(bashrcPath: string, scriptPath: string): string {
  if (!bashrcPath.startsWith('/') || !scriptPath.startsWith('/')) throw new Error('Absolute paths required');
  const config = shellArgument(bashrcPath);
  return ['#!/bin/bash', 'test -r ' + config + ' || exit 1',
    'source ' + config + ' || exit 1', 'exec python3 ' + shellArgument(scriptPath), ''].join('\n');
}

/** Render one standard five-field crontab entry at hours 0, 6, 12, and 18. */
export function everySixHours(command: string): string {
  if (!command.trim() || /[\0\r\n]/.test(command)) throw new Error('Expected one nonempty command line');
  if (command.includes('%')) throw new Error('Cron percent processing requires an explicit caller policy; use a wrapper path');
  return '0 */6 * * * ' + command + '\n';
}

/** Render a literal crontab PATH assignment without environment expansion. */
export function cronPath(path: string): string {
  if (!path || path.split(':').some(part => !/^\/[A-Za-z0-9_./-]*$/.test(part))) throw new Error('Expected complete literal absolute PATH entries');
  return 'PATH=' + path + '\n';
}

/** Render a crontab entry with odd values in the minute or hour field. */
export function oddField(field: 'minute' | 'hour', command: string): string {
  if (!command.trim() || /[\0\r\n]/.test(command)) throw new Error('Expected one nonempty command line');
  if (command.includes('%')) throw new Error('Cron percent processing requires an explicit caller policy; use a wrapper path');
  const odd = (max: number): string => Array.from({ length: Math.ceil(max / 2) }, (_, i) => String(2 * i + 1)).join(',');
  const line = field === 'minute' ? odd(59) + ' * * * * ' + command : '* ' + odd(23) + ' * * * ' + command;
  return line + '\n';
}
