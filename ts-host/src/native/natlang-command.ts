/** The shared ask, call, and read pipelines for the shell command and the command-line entry point. */
import { Folder } from './scoped-fs.js';
import {
  dehydrateHandles,
  isNeuraleseHandleToken,
  NeuraleseHandleTable,
  parseJsonlHandleLine,
  readDeepNeuralese,
  rehydrateHandles,
  resolveLineHandle,
  resolveWholeHandleInput,
} from './neuralese-handles.js';

export type AskOptions = { lines?: boolean; jsonl?: boolean; files?: string; filter?: boolean;
  neuralese?: boolean; jobs?: number; returns?: string };
export type AskHost = (instruction: string, returns: string, input: unknown) => Promise<unknown>;
export type CallMode = 'whole' | 'line' | 'jsonl';
export type CallHost = (name: string, input: unknown, mode: CallMode) => Promise<unknown>;
export type ReadOptions = { lines?: boolean; jsonl?: boolean; json?: boolean };
export type ReadHost = (value: unknown) => Promise<unknown>;

const NEURALESE_TYPE_PREFIX = /^\s*Neuralese\s*</;

export function parseAskArgs(args: string[]): { instruction: string; options: AskOptions } {
  const options: AskOptions = {}, words: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === '--lines') options.lines = true;
    else if (arg === '--jsonl') options.jsonl = true;
    else if (arg === '--filter') options.filter = true;
    else if (arg === '--neuralese') options.neuralese = true;
    else if (arg === '--returns' || arg === '--files' || arg === '--jobs') {
      const value = args[++index];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      if (arg === '--returns') options.returns = value;
      else if (arg === '--files') options.files = value;
      else options.jobs = Number(value);
    } else if (arg.startsWith('--')) throw new Error(`unknown natlang ask option: ${arg}`);
    else words.push(arg);
  }
  if (!words.length) throw new Error('natlang ask needs an instruction');
  return { instruction: words.join(' '), options };
}

export function parseReadArgs(args: string[]): { handle?: string; options: ReadOptions } {
  const options: ReadOptions = {}, positional: string[] = [];
  for (const arg of args) {
    if (arg === '--lines') options.lines = true;
    else if (arg === '--jsonl') options.jsonl = true;
    else if (arg === '--json') options.json = true;
    else if (arg.startsWith('--')) throw new Error(`unknown natlang read option: ${arg}`);
    else positional.push(arg);
  }
  if (positional.length > 1) throw new Error('usage: natlang read [HANDLE] [--lines|--jsonl|--json]');
  return { ...(positional.length === 1 ? { handle: positional[0]! } : {}), options };
}

export function resolveAskReturns(options: AskOptions): string {
  const explicit = options.returns?.trim();
  const explicitNeuralese = explicit ? NEURALESE_TYPE_PREFIX.test(explicit) : false;
  if (options.filter && (options.neuralese || explicitNeuralese)) {
    throw new Error('--filter cannot be combined with --neuralese or a Neuralese return type; --filter requires a boolean verdict');
  }
  if (options.neuralese) {
    const inner = explicit || 'string';
    return NEURALESE_TYPE_PREFIX.test(inner) ? inner : `Neuralese<${inner}>`;
  }
  return explicit || (options.filter ? 'boolean' : 'string');
}

function format(value: unknown, json = false): string {
  return json || value === null || typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/**
 * The same JSON/line input contract for the CLI and the folder shell. With `text` (a function whose one parameter is a
 * string), whole input that is not a JSON object is that text. `json` prints every result as JSON, strings quoted.
 * Neuralese handles (`@nlref:<n>`) are rehydrated on input and dehydrated back to handles on output.
 */
export async function executeNatlangCall(name: string, stdin: string, mode: CallMode, call: CallHost,
  options: { text?: boolean; json?: boolean; handles?: NeuraleseHandleTable } = {}): Promise<string> {
  const handles = options.handles ?? new NeuraleseHandleTable();
  const whole = () => {
    const handleInput = resolveWholeHandleInput(stdin, handles);
    if (handleInput.matched) return handleInput.value;
    if (!options.text) return stdin.trim() ? rehydrateHandles(JSON.parse(stdin), handles) : {};
    try {
      const parsed: unknown = JSON.parse(stdin);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return rehydrateHandles(parsed, handles);
    } catch { /* text */ }
    return stdin.replace(/\r?\n$/, '');
  };
  const inputs = mode === 'whole' ? [whole()] :
    stdin.split(/\r?\n/).filter(line => line.length).map(line =>
      mode === 'jsonl' ? parseJsonlHandleLine(line, handles) : resolveLineHandle(line, handles));
  const values: string[] = [];
  for (const input of inputs) {
    const result = await call(name, input, mode);
    values.push(format(dehydrateHandles(result, handles), options.json));
  }
  return values.length ? `${values.join('\n')}\n` : '';
}

/** Apply one instruction to stdin, each line/record, or each matched file, preserving input order. */
export async function executeNatlangAsk(folder: Folder, instruction: string, stdin: string,
  options: AskOptions, ask: AskHost, handles = new NeuraleseHandleTable()): Promise<string> {
  if (options.lines && options.jsonl) throw new Error('--lines and --jsonl are mutually exclusive');
  if (options.files && (options.lines || options.jsonl)) throw new Error('--files cannot be combined with --lines or --jsonl');
  const jobs = options.jobs ?? 1;
  if (!Number.isSafeInteger(jobs) || jobs < 1 || jobs > 64) throw new RangeError('--jobs must be between 1 and 64');
  const returns = resolveAskReturns(options);
  type Item = { input: unknown; display: string; path?: string };
  let items: Item[];
  if (options.files) items = (await folder.root().files(options.files)).map(file =>
    ({ input: file, display: file.path, path: file.path }));
  else if (options.lines || options.jsonl) items = stdin.split(/\r?\n/).filter(line => line.length).map(line =>
    ({ input: options.jsonl ? parseJsonlHandleLine(line, handles) : resolveLineHandle(line, handles), display: line }));
  else {
    const whole = stdin ? resolveWholeHandleInput(stdin, handles) : { matched: false as const };
    items = [{ input: stdin ? (whole.matched ? whole.value : stdin) : folder.root(), display: stdin }];
  }
  const results = new Array<unknown>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await ask(instruction, returns, items[index]!.input);
    }
  }));
  const lines = items.flatMap((item, index) => {
    const result = results[index];
    if (options.filter) return result === true ? [item.display] : [];
    const output = format(dehydrateHandles(result, handles));
    return [item.path ? `${item.path}\t${output}` : output];
  });
  return lines.length ? `${lines.join('\n')}\n` : '';
}

/** Decode one or more Neuralese handles (or JSON/lines containing handles) into concrete text or JSON. */
export async function executeNatlangRead(
  handle: string | undefined,
  stdin: string,
  options: ReadOptions,
  read: ReadHost,
  handles = new NeuraleseHandleTable(),
): Promise<string> {
  if (options.lines && options.jsonl) throw new Error('--lines and --jsonl are mutually exclusive');
  if (handle !== undefined && (options.lines || options.jsonl)) {
    throw new Error('a positional HANDLE cannot be combined with --lines or --jsonl; pass one handle or pipe lines on stdin');
  }
  if (handle !== undefined) {
    const input = resolveLineHandle(handle, handles);
    const decoded = await readDeepNeuralese(input, read);
    return `${format(decoded, options.json)}\n`;
  }
  if (options.jsonl) {
    const rawLines = stdin.split(/\r?\n/).filter(line => line.length);
    const out: string[] = [];
    for (const line of rawLines) {
      const parsed = parseJsonlHandleLine(line, handles);
      out.push(format(await readDeepNeuralese(parsed, read), true));
    }
    return out.length ? `${out.join('\n')}\n` : '';
  }
  if (options.lines) {
    const rawLines = stdin.split(/\r?\n/).filter(line => line.length);
    const out: string[] = [];
    for (const line of rawLines) {
      const item = resolveLineHandle(line, handles);
      out.push(format(await readDeepNeuralese(item, read), options.json));
    }
    return out.length ? `${out.join('\n')}\n` : '';
  }
  const trimmed = stdin.trim();
  if (!trimmed) return '';
  if (options.json) {
    const input = isNeuraleseHandleToken(trimmed)
      ? handles.resolve(trimmed)
      : rehydrateHandles(JSON.parse(stdin), handles);
    const decoded = await readDeepNeuralese(input, read);
    return `${format(decoded, true)}\n`;
  }
  if (isNeuraleseHandleToken(trimmed)) {
    const decoded = await readDeepNeuralese(handles.resolve(trimmed), read);
    return `${format(decoded, false)}\n`;
  }
  const nonEmptyLines = stdin.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0);
  if (nonEmptyLines.length > 1 && nonEmptyLines.every(line => isNeuraleseHandleToken(line))) {
    const out: string[] = [];
    for (const token of nonEmptyLines) {
      out.push(format(await readDeepNeuralese(handles.resolve(token), read), false));
    }
    return `${out.join('\n')}\n`;
  }
  const whole = resolveWholeHandleInput(stdin, handles);
  if (whole.matched) {
    const decoded = await readDeepNeuralese(whole.value, read);
    return `${format(decoded, false)}\n`;
  }
  const decoded = await read(stdin.replace(/\r?\n$/, ''));
  return `${format(decoded, false)}\n`;
}
