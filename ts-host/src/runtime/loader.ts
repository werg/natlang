/**
 * Loading named natlang functions and callable folders.
 *
 * A callable folder (`foo/` beside `foo.nl`, or `natlang.d/`) contains `.nl` functions, TypeScript
 * modules, and nested folders. Each item becomes a JSON-serializable record; the tree of records is the
 * callable context a named lambda (and its inline descendants) may use. TypeScript modules execute as
 * module instances, one per source revision, through the shared lowering.
 */
import ts from 'typescript';
import {sourceLoadMemo,withSourceLoadSession} from './source-session.js';
import type {SourceTypeExports} from './source-type-context.js';
import YAML from 'yaml';
import { hexDigest } from '../native/hash.js';
import { readTypeAliases } from '../native/type-aliases.js';
import { parseAliases, parseTypeCached, TypeEnv } from '../native/types.js';
import { decisionDomain } from '../native/decision.js';
import { JS_RESERVED_WORDS, RESERVED_CALLABLE_PROPERTIES, camelCaseName, invalidNameMessage, reservedNameMessage, reservedWordMessage } from '../compiler/intrinsics.js';
import { closestName } from '../compiler/suggest.js';
import { checkConstrainedSource } from '../compiler/policy.js';
import { checkItems, expressionError, parseEnsures, unknownName, type EnsuresClause } from './ensures.js';
import { loadNzSync, registerImportedNativeArtifacts } from '../native/nz-file.js';
import { genericResult, type GenericResult } from '../native/representation.js';
import { readTypesFile } from './linked-types.js';
import { writesFields } from './writes.js';

export { readTypesFile } from './linked-types.js';

export type SourceFiles = {
  join(...parts: string[]): string;
  dirname(path: string): string;
  basename(path: string, extension?: string): string;
  extname(path: string): string;
  isFile(path: string): boolean;
  isDirectory(path: string): boolean;
  read(path: string): string;
  list(path: string): string[];
  /** Opt out of per-load graph sharing; source revisions are never shared across loads. */
  sourceGraphReuse?: boolean;
  /** Exact immutable frontend aliases; records and live bindings are always fresh. */
  linkedTypes?: SourceTypeExports;
  /** Display path relative to the loaded root. */
  relative?(path: string): string;
  /** The loaded root (the directory `relative` counts from): where package-root `uses:` paths resolve when no manifest is above. */
  root?: string;
  /** Binary contents, for `.nz` files. Without it, `.nz` files in callable folders are not loaded. */
  readBytes?(path: string): Uint8Array;
};

export type ExportRecord =
  | { kind: 'function'; args: Record<string, string>; returns: string; async: boolean; doc?: string; rest?: string }
  | { kind: 'value'; type?: string };

export type NatlangRecord = { programId?: string; kind: 'natlang'; id: string; name: string; source: string; revision: string; text: string;
  description: string; args: Record<string, string>; declaredParameters?: true;
  /** The result type; for a representation-generic result, its crisp instance (what a call with no expected type runs). */
  returns: string; instructions: string;
  types: Record<string, string>; subtype: 'function' | 'directory-reducer'; codebase: Record<string, ItemRecord>;
  /**
   * `generic: { R: T | Neuralese<T> }` with `returns: R` in the frontmatter: a representation-generic result, which each
   * call site instantiates from the type its result is used as (native/representation.ts).
   */
  generic?: GenericResult;
  /** `readout: decision` in the frontmatter: answer by scoring the finite result values after the model's own reasoning;
   * `readout: instant`: score them without reasoning, in one pass (native/decision.ts);
   * `readout: json`: direct structured JSON reply without tools, validated against the declared return type. */
  readout?: 'decision' | 'instant' | 'json' | 'template';
  /** `model: NAME` in the frontmatter: the call runs on the runtime's model of that name (`models`), else the default. */
  model?: string;
  /**
   * `uses:` in the frontmatter: package, relative (`./`, `../`), or `natlang.json` package-export items this function
   * may call besides its companion folder. List form binds under basename; map form binds under explicit alias keys.
   */
  uses?: string[];
  /** Canonical alias -> specifier map for `uses:` (populated for both list and map forms). */
  usesMap?: Record<string, string>;
  /** `withhold: [delegate]` in the frontmatter: tools this function's own calls are not offered (WITHHOLDABLE_TOOLS). */
  withhold?: string[];
  /**
   * `protect: [checks/citations.ts]` in the frontmatter: items of the companion folder that judge this function's calls
   * (verifiers, checkers, fixtures), by path from that folder. A call can read them but never edit them (edit_code).
   */
  protect?: string[];
  /** `budget: { maxTurns: 8 }` in the frontmatter: the model work one call may take, instead of its model's own budget. */
  budget?: CallBudget;
  /** `recursive: structural` in the frontmatter: the function may call itself on a smaller argument (runtime/context.ts). */
  recursive?: 'structural';
  /** `measure: <TypeScript over the arguments>`: the function may call itself where this non-negative whole number falls. */
  measure?: string;
  /** `ensures:` in the frontmatter: postconditions relating the result to the arguments (runtime/ensures.ts). */
  ensures?: EnsuresClause[];
  /** `writes:` of a directory reducer: the type whose fields are the files its calls write (runtime/writes.ts). */
  writes?: string;
  /**
   * Data entries of the companion folder bound by default (S0 §7): each `.nz` file's exports under the file's name,
   * as loaded (Neuralese references, data, soft-function specs). Its blocks are registered as imported blocks.
   */
  contextData?: Record<string, unknown> };
export type ModuleRecord = { programId?: string; kind: 'module'; id: string; name: string; source: string; revision: string; text: string;
  types: Record<string, string>; exports: Record<string, ExportRecord>; imports: string[];
  /** TypeScript declarations of the module's classes (and method-bearing interfaces), for function listings. */
  declarations?: Record<string, string>;
  codebase: Record<string, ItemRecord> };
export type FunctionExportRecord = Extract<ExportRecord, { kind: 'function' }>;
/**
 * Primary callable export of a TypeScript helper module: an explicit `default` function export,
 * or a named function export matching the module's base name (e.g. `export function foo` in `foo.ts`),
 * so callers can invoke `foo(...)` directly as well as `foo.foo(...)`.
 */
export function primaryModuleCallable(record: ModuleRecord): { exportName: string; spec: FunctionExportRecord } | undefined {
  if (record.exports.default?.kind === 'function') return { exportName: 'default', spec: record.exports.default };
  const sameNamed = record.exports[record.name];
  if (sameNamed?.kind === 'function') return { exportName: record.name, spec: sameNamed };
  return undefined;
}
export type NamespaceRecord = { kind: 'namespace'; name: string; source: string; codebase: Record<string, ItemRecord> };
export type ItemRecord = NatlangRecord | ModuleRecord | NamespaceRecord;

/** A source file that is not a valid natlang item: `reason` says why, at `line` (1-based) when it is known. */
/** One positioned problem of a source file, kept with its own code (a refused loop is `forbidden-loop` at the loop). */
export type SourceDiagnostic = { line: number; column: number; code: string; message: string };
export class NatlangSourceError extends Error {
  constructor(readonly path: string, readonly reason: string, readonly line?: number, readonly hint?: string,
      readonly diagnostics?: readonly SourceDiagnostic[], readonly code?: string) {
    super(`${path}${line === undefined ? '' : `:${line}`}: ${reason}${hint ? ` (${hint})` : ''}`); this.name = 'NatlangSourceError';
  }
  /** A source error made of positioned diagnostics: the message lists each as `line:column message`. */
  static of(path: string, items: readonly SourceDiagnostic[]): NatlangSourceError {
    return new NatlangSourceError(path, items.map(item => `${item.line}:${item.column} ${item.message}`).join('\n'),
      undefined, undefined, items);
  }
}
/** A frontmatter error at `line` (1-based, counted from the first frontmatter line). */
const atLine = (message: string, line: number) => Object.assign(new Error(message), { line });
const lineOf = (error: unknown): number | undefined => typeof (error as { line?: unknown }).line === 'number' ? (error as { line: number }).line :
  (error as { linePos?: { line: number }[] }).linePos?.[0]?.line;
/** The type names a signature can use, for "did you mean" on an unknown one. */
const PLAIN_TYPES = ['string', 'number', 'boolean', 'null', 'undefined', 'unknown', 'Date', 'Map', 'Set', 'URL', 'Error', 'RegExp'];

/**
 * The line (1-based, in the whole `.nl` file) of frontmatter key `key`, or of its member `member` (`args: note: Nope`, in
 * block or inline form); the key's own line when the member is not found, undefined when neither is.
 */
function frontmatterLine(text: string, key: string, member?: string): number | undefined {
  const lines = text.split(/\r?\n/);
  const end = lines.indexOf('---', 1);
  const start = lines.findIndex((line, index) => index > 0 && (end < 0 || index < end) && line.startsWith(`${key}:`));
  if (start < 0) return undefined;
  if (member === undefined) return start + 1;
  const name = new RegExp(`(?:^\\s+|[{,;]\\s*)${member.replace(/[$?]/g, '\\$&')}\\??\\s*:`);
  for (let index = start; index < (end < 0 ? lines.length : end); index++) {
    if (index > start && !/^\s/.test(lines[index]!)) break;
    const line = index === start ? lines[index]!.slice(key.length + 1) : lines[index]!;
    if (name.test(line)) return index + 1;
  }
  return start + 1;
}

/**
 * Executable nodes built from source files (spec "Contexts": executable nodes come from files). The loader registers
 * every record it parses from a file; compiled modules register the records embedded at build time. Records parsed from
 * text at run time (`defineNatlang`) are not registered, so a context refuses them as new executable nodes.
 */
const FILE_NODES = new Set<string>();
/** Resolved package-relative and package-export imports for callable-folder modules, kept off records so records stay JSON-serializable. */
const MODULE_IMPORTS = new WeakMap<ModuleRecord, Record<string, ItemRecord>>();
export function moduleResolvedImports(record: ModuleRecord): Record<string, ItemRecord> | undefined { return MODULE_IMPORTS.get(record); }
/** The relative specifiers a module imports for types only (`import type { Lot } from '../types.js'`); erased at run time. */
const TYPE_ONLY_IMPORTS = new WeakMap<ModuleRecord, string[]>();
/**
 * The package `.ts` sources a callable-folder module imports for types only, by specifier: text and path from the package
 * root. They are never loaded at run time, but the module's checker needs them: without them an imported type is `any`,
 * and an inline `nl` typed by it showed its parameter as `unknown` to the model.
 */
const MODULE_TYPE_SOURCES = new WeakMap<ModuleRecord, Record<string, string>>();
/** Specifier -> key in MODULE_TYPE_SOURCES for package-export and relative type-only imports. */
const MODULE_TYPE_SPECIFIERS = new WeakMap<ModuleRecord, Record<string, string>>();
/** Text of each package `.ts` file the module imports for types only, by its path from the package root. */
export function moduleTypeSources(record: ModuleRecord): Readonly<Record<string, string>> | undefined {
  return MODULE_TYPE_SOURCES.get(record);
}
/** Map from type-only import specifier to its source key in `moduleTypeSources(record)`. */
export function moduleTypeSpecifiers(record: ModuleRecord): Readonly<Record<string, string>> | undefined {
  return MODULE_TYPE_SPECIFIERS.get(record);
}
export const nodeKey = (record: NatlangRecord | ModuleRecord): string => `${record.kind}:${record.id}@${record.revision}`;
export function registerFileRecords(codebase: Record<string, ItemRecord> | ItemRecord): void {
  const seen = new Set<ItemRecord>();
  const visit = (item: ItemRecord) => {
    if (seen.has(item)) return;
    seen.add(item);
    if (item.kind !== 'namespace') FILE_NODES.add(nodeKey(item));
    for (const child of Object.values(item.codebase)) visit(child);
    if (item.kind === 'module') for (const dep of Object.values(MODULE_IMPORTS.get(item) ?? {})) visit(dep);
  };
  const single = typeof (codebase as ItemRecord).kind === 'string' && 'codebase' in codebase && typeof (codebase as ItemRecord).codebase === 'object';
  if (single) visit(codebase as ItemRecord);
  else for (const item of Object.values(codebase as Record<string, ItemRecord>)) visit(item);
}
/** Whether an executable node and all its children come from files. */
export function isFileRecord(record: ItemRecord, seen = new Set<ItemRecord>()): boolean {
  if (seen.has(record)) return true;
  seen.add(record);
  if (record.kind !== 'namespace' && !FILE_NODES.has(nodeKey(record))) return false;
  return Object.values(record.codebase).every(child => isFileRecord(child, seen));
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const NL_KEYS = new Set(['description', 'args', 'returns', 'generic', 'types', 'kind', 'readout', 'model', 'uses', 'withhold', 'protect', 'budget',
  'recursive', 'measure', 'ensures', 'writes']);
/** What a `budget:` frontmatter map may bound: a call's turns, the reply tokens of one turn, all its tokens, its context window. */
export const CALL_BUDGET_KEYS = ['maxTurns', 'turnTokens', 'maxTokens', 'contextTokens'] as const;
export type CallBudget = Partial<Record<typeof CALL_BUDGET_KEYS[number], number>>;
function callBudget(path: string, value: unknown, line?: number): CallBudget | undefined {
  if (value === undefined) return undefined;
  const entries = value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : [];
  if (!entries.length || entries.some(([key, limit]) => !(CALL_BUDGET_KEYS as readonly string[]).includes(key) ||
      !Number.isSafeInteger(limit) || (limit as number) < 1))
    throw new NatlangSourceError(path, `budget maps ${CALL_BUDGET_KEYS.join(', ')} to positive whole numbers, such as ` +
      'budget: { maxTurns: 8, turnTokens: 1024 }', line);
  return Object.fromEntries(entries) as CallBudget;
}
/** Optional tools a `.nl` function may withhold from its own calls (`withhold:` frontmatter). eval, return_result,
 * read_page, compact_history and read_code are the call protocol itself and always offered. */
export const WITHHOLDABLE_TOOLS: readonly string[] = ['edit_code', 'diff_code', 'list_files', 'search_files', 'read_file',
  'write_file', 'edit_file', 'diff_files', 'bash', 'python', 'delegate', 'editor'];
const revisionOf = (text: string) => hexDigest(text).slice(0, 16);
const TYPE_KEYS = /^(args|types|generic|returns|writes):(.*)$/;

/** A type written as a YAML-quoted string is its contents, so `"string[]"` and `string[]` are the same type. */
function unquoteType(text: string): string {
  const trimmed = text.trim();
  if (/^(".*"|'.*')$/s.test(trimmed)) {
    try { const value = YAML.parse(trimmed); if (typeof value === 'string') return value.trim(); } catch { /* not one scalar */ }
  }
  return trimmed;
}

/** `{ a: T, b?: U }` read as a TypeScript object type: member names to type text. */
function typeLiteralMap(key: string, text: string): Record<string, string> {
  const file = ts.createSourceFile('frontmatter.ts', `type __ = ${text};`, ts.ScriptTarget.Latest, true);
  const alias = file.statements[0];
  const diagnostics = (file as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? [];
  if (diagnostics.length || file.statements.length !== 1 || !alias || !ts.isTypeAliasDeclaration(alias) || !ts.isTypeLiteralNode(alias.type))
    throw new Error(`${key} must map names to types, as \`${key}: { name: string }\` or one \`name: type\` per indented line`);
  const map: Record<string, string> = {};
  for (const member of alias.type.members) {
    if (!ts.isPropertySignature(member) || !member.type || !(ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)))
      throw new Error(`${key}: each entry needs a name and a type`);
    const type = ts.isLiteralTypeNode(member.type) && ts.isStringLiteral(member.type.literal) ? member.type.literal.text : member.type.getText(file);
    map[member.name.text + (member.questionToken ? '?' : '')] = type;
  }
  return map;
}

/**
 * `.nl` frontmatter. `args`, `types`, `generic` and `returns` hold TypeScript type text, read verbatim rather than as YAML, so types
 * need no quoting: `names: string[]`, `rows: { title: string }[]`, `f: (x: string) => number`. A value wrapped entirely
 * in quotes is the quoted text, as in YAML. The other keys are YAML.
 */
export function readNatlangFrontmatter(source: string): Record<string, unknown> {
  const lines = source.split(/\r?\n/), yaml: string[] = [], yamlLines: number[] = [], typed: Record<string, unknown> = {};
  for (let index = 0; index < lines.length; index++) {
    const match = TYPE_KEYS.exec(lines[index]!);
    if (!match) { yaml.push(lines[index]!); yamlLines.push(index + 1); continue; }
    const key = match[1]!, inline = match[2]!.trim(), block: string[] = [], keyLine = index + 1;
    while (index + 1 < lines.length && /^(\s|$)/.test(lines[index + 1]!)) block.push(lines[++index]!);
    const body = block.filter(line => line.trim() && !line.trim().startsWith('#'));
    try { readTyped(key, inline, body); } catch (error) { throw lineOf(error) ? error : atLine((error as Error).message, keyLine); }
  }
  function readTyped(key: string, inline: string, body: string[]): void {
    if (key in typed) throw new Error(`frontmatter repeats ${key}`);
    if (key === 'returns' || key === 'writes') {
      const text = unquoteType([inline, ...body.map(line => line.trim())].filter(Boolean).join('\n'));
      if (!text) throw new Error(`${key} needs a type`);
      typed[key] = text;
    } else if (inline || body[0]?.trim().startsWith('{')) {
      if (/^["']/.test(inline)) throw new Error(`${key} must map names to types, not be one string`);
      typed[key] = typeLiteralMap(key, [inline, ...body.map(line => line.trim())].join(' ').trim());
    } else {
      const map: Record<string, string> = {};
      let entry: string | undefined;
      const indent = body[0]?.match(/^\s*/)![0].length ?? 0;
      for (const line of body) {
        const own = line.match(/^\s*/)![0].length;
        const named = own === indent ? /^\s*([A-Za-z_$][\w$]*\??)\s*:(.*)$/.exec(line) : null;
        if (named) { entry = named[1]!; if (entry in map) throw new Error(`${key} repeats ${entry}`); map[entry] = named[2]!.trim(); }
        else if (entry && own > indent) map[entry] += ' ' + line.trim();
        else throw new Error(`${key}: expected \`name: type\` on each indented line, got ${JSON.stringify(line.trim())}`);
      }
      for (const name of Object.keys(map)) {
        map[name] = unquoteType(map[name]!);
        if (!map[name]) throw new Error(`${key}: ${name} needs a type`);
      }
      typed[key] = map;
    }
  }
  let meta: unknown;
  // A YAML error's line is of the YAML lines alone; it is reported at its line in the frontmatter.
  try { meta = YAML.parse(yaml.join('\n')) ?? {}; }
  catch (error) {
    const line = lineOf(error);
    if (!line) throw error;
    const at = yamlLines[line - 1] ?? line, plain = /^([A-Za-z_][\w-]*):[ \t]+([^"'\s|>[{].*)$/.exec(lines[at - 1] ?? '');
    // A plain value holding `: ` (or ` #`) is YAML syntax; the fix is to quote the value.
    const quoted = plain && /:\s|\s#/.test(plain[2]!) ?
      `the ${plain[1]} value contains ${/:\s/.test(plain[2]!) ? '": "' : '" #"'}, which YAML reads as syntax; put the whole value in double quotes (${plain[1]}: "${plain[2]!.trim().replace(/"/g, '\\"').slice(0, 40)}${plain[2]!.trim().length > 40 ? '...' : ''}")` : undefined;
    throw Object.assign(atLine(quoted ?? `frontmatter is YAML: ${(error as Error).message.split('\n')[0]!.replace(/ at line \d+, column \d+:?$/, '')}; quote a value that holds YAML punctuation`, at),
      { code: 'frontmatter-yaml' });
  }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw atLine('frontmatter must be a mapping', 1);
  return { ...meta, ...typed };
}

function checkName(path: string, name: string): void {
  if (!IDENTIFIER.test(name)) throw new NatlangSourceError(path, invalidNameMessage(name));
  if (JS_RESERVED_WORDS.has(name)) throw new NatlangSourceError(path, reservedWordMessage(name));
  if (RESERVED_CALLABLE_PROPERTIES.has(name)) throw new NatlangSourceError(path, reservedNameMessage(name));
}

/** An argument is a binding in the call's eval scope (`const { name } = ...`), so its name is a JavaScript identifier. */
function checkArgumentNames(path: string, args: Record<string, string>, text: string): void {
  for (const raw of Object.keys(args)) {
    const name = raw.replace(/\?$/, ''), line = frontmatterLine(text, 'args', name);
    if (!IDENTIFIER.test(name)) throw new NatlangSourceError(path, `${JSON.stringify(name)} is not a valid argument name; name it with ` +
      `letters, digits, _ and $, such as ${JSON.stringify(camelCaseName(name) || 'input')}.`, line);
    if (JS_RESERVED_WORDS.has(name)) throw new NatlangSourceError(path, reservedWordMessage(name, 'an argument name'), line);
  }
}

/** The TypeScript helper beside a `.nl` file (or in a folder above it) that declares type `name`, if one does. */
function helperDeclaring(path: string, name: string, files?: SourceFiles): string | undefined {
  if (!files) return;
  const declares = new RegExp(`\\bexport\\s+(?:type|interface)\\s+${name}\\b`);
  let dir = files.dirname(path);
  for (let depth = 0; depth < 4; depth++) {
    try {
      for (const entry of files.list(dir)) {
        const file = files.join(dir, entry);
        if (/\.ts$/.test(entry) && !/\.d\.(nl\.)?ts$/.test(entry) && entry !== 'types.ts' && files.isFile(file) && declares.test(files.read(file)))
          return file;
      }
    } catch { return; }
    const up = files.dirname(dir);
    if (up === dir || files.isFile(files.join(dir, 'natlang.json'))) return;
    dir = up;
  }
}

function checkSignature(path: string, args: Record<string, string>, returns: string, types: Record<string, string>,
  text = '', files?: SourceFiles): void {
  const env = new TypeEnv(parseAliases(types));
  const check = (type: string, line: () => number | undefined) => {
    try { env.checkNames(parseTypeCached(type)); }
    catch (error) {
      const unknown = /^unknown type name (\S+)/.exec((error as Error).message)?.[1];
      // A type a helper exports is TypeScript's, not the judgment's: signatures read the aliases of types.ts.
      const helper = unknown ? helperDeclaring(path, unknown, files) : undefined;
      if (helper) throw new NatlangSourceError(path, `unknown type name ${unknown}: it is declared in ${files!.basename(helper)}, ` +
        `and a function's signature reads the aliases of types.ts; move ${unknown} to types.ts and import it from there in the helper`, line());
      const near = unknown && closestName(unknown, [...Object.keys(types), ...PLAIN_TYPES]);
      throw new NatlangSourceError(path, (error as Error).message, line(), near ? `did you mean ${near}?` : undefined);
    }
  };
  for (const [name, type] of Object.entries(args)) check(type, () => frontmatterLine(text, 'args', name.replace(/\?$/, '')));
  check(returns, () => frontmatterLine(text, 'returns'));
}

/** Parse a `.nl` file. */
export function parseNatlang(path: string, text: string, inherited: Record<string, string>, files: SourceFiles): NatlangRecord {
  const match = FRONTMATTER.exec(text);
  if (!match) throw new NatlangSourceError(path, 'a natural-language function needs frontmatter between --- lines');
  let meta: Record<string, unknown>;
  // Frontmatter lines are counted from the line after the opening ---.
  try { meta = readNatlangFrontmatter(match[1]!); }
  catch (error) {
    const line = lineOf(error), code = (error as { code?: unknown }).code;
    throw new NatlangSourceError(path, (error as Error).message, line === undefined ? undefined : line + 1, undefined, undefined,
      typeof code === 'string' ? code : undefined);
  }
  for (const key of Object.keys(meta)) if (!NL_KEYS.has(key)) {
    const near = closestName(key, NL_KEYS);
    throw new NatlangSourceError(path, `unknown frontmatter field ${JSON.stringify(key)}; allowed: ${[...NL_KEYS].join(', ')}`,
      frontmatterLine(text, key), near ? `did you mean ${near}?` : undefined);
  }
  if (typeof meta.returns !== 'string') throw new NatlangSourceError(path, 'frontmatter needs a returns type', 2);
  const subtype = String(meta.kind ?? 'function');
  if (subtype !== 'function' && subtype !== 'directory-reducer')
    throw new NatlangSourceError(path, 'kind must be function or directory-reducer', frontmatterLine(text, 'kind'));
  const name = files.basename(path, '.nl');
  checkName(path, name);
  const types = { ...inherited, ...(meta.types as Record<string, string> ?? {}) };
  const args = (meta.args ?? {}) as Record<string, string>;
  if (args && typeof args === 'object' && !Array.isArray(args)) checkArgumentNames(path, args, text);
  let generic: GenericResult | undefined;
  try { generic = genericResult(meta.generic as Record<string, string> | undefined, meta.returns); }
  catch (error) { throw new NatlangSourceError(path, (error as Error).message, frontmatterLine(text, 'generic')); }
  if (generic && (Object.hasOwn(types, generic.name) || Object.values(args).some(type => new RegExp(`(?<![\\w$])${generic!.name}(?![\\w$])`).test(type))))
    throw new NatlangSourceError(path, `${generic.name} is the generic result; name the parameter something no argument or type alias uses`,
      frontmatterLine(text, 'generic'));
  if (generic && (meta.readout === 'decision' || meta.readout === 'instant'))
    throw new NatlangSourceError(path, `readout: ${meta.readout} scores a finite crisp result; declare returns: ${generic.crisp} for it`, frontmatterLine(text, 'readout'));
  const returns = generic?.crisp ?? meta.returns;
  checkSignature(path, args, returns, types, text, files);
  if (generic) checkSignature(path, {}, generic.neuralese, types);
  if (meta.readout !== undefined) {
    if (meta.readout !== 'decision' && meta.readout !== 'instant' && meta.readout !== 'json' && meta.readout !== 'template')
      throw new NatlangSourceError(path, 'readout must be decision (reason, then score the values), instant (score them without reasoning), json (direct structured JSON reply) or template',
        frontmatterLine(text, 'readout'));
  }
  // A model name is a word (small) or, where the runtime names models by provider, a "provider:id" ref.
  if (meta.model !== undefined && (typeof meta.model !== 'string' || !/^[A-Za-z_][\w.:/-]*$/.test(meta.model)))
    throw new NatlangSourceError(path, 'model must name one of the runtime\'s models, such as small', frontmatterLine(text, 'model'));
const USES_SEGMENT = '(?!\\.\\.?$)[A-Za-z0-9_$.-]+';
const USES_SPECIFIER = new RegExp(`^(?:(?:\\.\\.?\\/)+)?(?:@[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+|${USES_SEGMENT})(?:\\/${USES_SEGMENT})*$`);

function usesAliasFromSpecifier(specifier: string): string {
  const leaf = specifier.slice(specifier.lastIndexOf('/') + 1);
  return leaf.replace(/\.(?:nl|ts|js)$/, '');
}

function parseUsesFrontmatter(path: string, value: unknown, text: string): { uses?: string[]; usesMap?: Record<string, string> } {
  if (value === undefined) return {};
  const line = frontmatterLine(text, 'uses');
  if (Array.isArray(value)) {
    const uses: string[] = [];
    const usesMap: Record<string, string> = {};
    for (const item of value) {
      if (typeof item !== 'string' || !USES_SPECIFIER.test(item))
        throw new NatlangSourceError(path, 'uses must list package, relative (./ or ../), or package-export specifiers, such as [harness/cut] or { rubric: "./shared/rubric" }', line);
      const alias = usesAliasFromSpecifier(item);
      checkName(path, alias);
      if (Object.hasOwn(usesMap, alias))
        throw new NatlangSourceError(path, `uses lists two items with the same base name ${JSON.stringify(alias)}; use map form to give them distinct aliases, such as uses: { ${alias}A: ${JSON.stringify(usesMap[alias])}, ${alias}B: ${JSON.stringify(item)} }`, line);
      uses.push(item);
      usesMap[alias] = item;
    }
    return uses.length ? { uses, usesMap } : {};
  }
  if (value && typeof value === 'object') {
    const usesMap: Record<string, string> = {};
    for (const [alias, spec] of Object.entries(value as Record<string, unknown>)) {
      checkName(path, alias);
      if (typeof spec !== 'string' || !USES_SPECIFIER.test(spec))
        throw new NatlangSourceError(path, `uses.${alias} must be a package, relative (./ or ../), or package-export specifier`,
          frontmatterLine(text, 'uses', alias));
      usesMap[alias] = spec;
    }
    const aliases = Object.keys(usesMap);
    return aliases.length ? { uses: aliases, usesMap } : {};
  }
  throw new NatlangSourceError(path, 'uses must be a list of paths ([harness/cut]) or a map of aliases to specifiers ({ rubric: "./shared/rubric" })', line);
}

  const budget = callBudget(path, meta.budget, frontmatterLine(text, 'budget'));
  const parsedUses = parseUsesFrontmatter(path, meta.uses, text);
  if (meta.withhold !== undefined && (!Array.isArray(meta.withhold) ||
      meta.withhold.some(item => typeof item !== 'string' || !WITHHOLDABLE_TOOLS.includes(item))))
    throw new NatlangSourceError(path, `withhold lists tools this function's calls are not offered, from: ${WITHHOLDABLE_TOOLS.join(', ')}`,
      frontmatterLine(text, 'withhold'));
  if (meta.protect !== undefined && (!Array.isArray(meta.protect) || meta.protect.some(item => typeof item !== 'string' ||
      !/^(?:\.\/)?[\w$.-]+(?:\/[\w$.-]+)*\/?$/.test(item) || item.split('/').some(part => part === '..'))))
    throw new NatlangSourceError(path, 'protect lists items of this function\'s folder by path from that folder, such as [checks/citations.ts]',
      frontmatterLine(text, 'protect'));
  if (meta.readout === 'decision' || meta.readout === 'instant') {
    const env = new TypeEnv(parseAliases(types));
    const declared = env.resolve(parseTypeCached(returns));
    // An open string or number result is a choice among values each caller names with fn.among(values).
    const named = declared.kind === 'prim' && (declared.name === 'string' || declared.name === 'number');
    if (!named && (decisionDomain(declared, env)?.size ?? 0) < 2)
      throw new NatlangSourceError(path, `readout: ${meta.readout} needs a finite returns type with at least two values, such as "yes" | "no" or a record whose fields are all finite, or returns: string for options each caller names with fn.among(values)`,
        frontmatterLine(text, 'returns'));
  }
  const params = Object.keys(args).map(raw => raw.replace(/\?$/, ''));
  if (meta.recursive !== undefined && meta.recursive !== 'structural')
    throw new NatlangSourceError(path, 'recursive must be structural: the function may call itself on a part of an argument, ' +
      'a shorter array or string, or a smaller non-negative integer', frontmatterLine(text, 'recursive'));
  if (meta.measure !== undefined) {
    const problem = typeof meta.measure !== 'string' || !meta.measure.trim() ? 'it must be one string' : expressionError(meta.measure);
    if (problem) throw new NatlangSourceError(path, `measure is a TypeScript expression over the arguments whose value falls at each ` +
      `self-call, such as measure: "items.length"; ${problem}`, frontmatterLine(text, 'measure'));
  }
  let ensures: EnsuresClause[] | undefined;
  if (meta.ensures !== undefined) {
    if (params.includes('result')) throw new NatlangSourceError(path, 'an argument named result hides the result in ensures checks; rename the argument',
      frontmatterLine(text, 'args', 'result'));
    try { ensures = parseEnsures(meta.ensures, params); }
    catch (error) { throw new NatlangSourceError(path, (error as Error).message, frontmatterLine(text, 'ensures')); }
  }
  let writes: string | undefined;
  if (meta.writes !== undefined) {
    if (subtype !== 'directory-reducer')
      throw new NatlangSourceError(path, 'writes declares the files a directory reducer writes; add kind: directory-reducer, or remove writes',
        frontmatterLine(text, 'writes'));
    writes = String(meta.writes);
    try { writesFields(writes, new TypeEnv(parseAliases(types))); }
    catch (error) { throw new NatlangSourceError(path, (error as Error).message, frontmatterLine(text, 'writes')); }
  }
  const source = files.relative?.(path) ?? path;
  return { kind: 'natlang', id: `nl:${source}`, name, source, revision: revisionOf(text), text,
    description: String(meta.description ?? ''), args, returns,
    instructions: match[2]!.replace(/^\n+|\n+$/g, '') + '\n', types, subtype, codebase: {}, ...(generic ? { generic } : {}),
    ...(meta.readout === 'decision' || meta.readout === 'instant' || meta.readout === 'json' || meta.readout === 'template' ? { readout: meta.readout as 'decision' | 'instant' | 'json' | 'template' } : {}),
    ...(typeof meta.model === 'string' ? { model: meta.model } : {}),
    ...(parsedUses.uses ? { uses: parsedUses.uses } : {}),
    ...(parsedUses.usesMap ? { usesMap: parsedUses.usesMap } : {}),
    ...(Array.isArray(meta.withhold) && meta.withhold.length ? { withhold: [...new Set(meta.withhold as string[])] } : {}),
    ...(Array.isArray(meta.protect) && meta.protect.length ? { protect: [...new Set(meta.protect as string[])] } : {}),
    ...(budget ? { budget } : {}), ...(meta.recursive === 'structural' ? { recursive: 'structural' as const } : {}),
    ...(typeof meta.measure === 'string' ? { measure: meta.measure.trim() } : {}), ...(ensures ? { ensures } : {}),
    ...(writes ? { writes } : {}) };
}

/**
 * The sources a `protect:` list names, from the source of the function that declares it: each entry is a path from that
 * function's companion folder (`review.nl` with `protect: [checks/citations.ts]` names `review/checks/citations.ts`).
 * The extension is dropped, so an entry names a `.nl`, `.ts` or `.js` item, or a whole subfolder.
 */
export function protectedSources(source: string, entries: readonly string[] | undefined): string[] {
  if (!entries?.length) return [];
  const companion = source.replace(/\.nl$/, '');
  return entries.map(entry => `${companion}/${entry.replace(/^\.\//, '').replace(/\/+$/, '')}`.replace(/\.(?:nl|ts|js|mjs|mts)$/, ''));
}
/** Whether an item at `source` is one of `protectedList` (protectedSources) or inside a protected folder. */
export function isProtectedSource(source: string, protectedList: readonly string[]): boolean {
  const stem = source.replace(/\.(?:nl|ts|js|mjs|mts)$/, '');
  return protectedList.some(entry => stem === entry || stem.startsWith(`${entry}/`));
}
/**
 * Everything one function's frontmatter protects: its `protect:` list and the items its `ensures:` checks name (they
 * judge its calls, so a call's edits can never weaken a postcondition), as sources (protectedSources).
 */
export function recordProtectedSources(record: Pick<NatlangRecord, 'source' | 'protect' | 'ensures' | 'args' | 'codebase'>): string[] {
  const params = Object.keys(record.args).map(raw => raw.replace(/\?$/, ''));
  return [...protectedSources(record.source, record.protect), ...protectedSources(record.source, checkItems(record.ensures, params, record.codebase))];
}
/** Every source a record tree protects: its natural-language functions' `protect:` lists and `ensures:` checks, resolved. */
export function treeProtectedSources(codebase: Record<string, ItemRecord>): string[] {
  const found: string[] = [];
  const seen = new Set<ItemRecord>();
  const visit = (item: ItemRecord) => {
    if (seen.has(item)) return;
    seen.add(item);
    if (item.kind === 'natlang') found.push(...recordProtectedSources(item));
    for (const child of Object.values(item.codebase)) visit(child);
  };
  for (const item of Object.values(codebase)) visit(item);
  return found;
}
/**
 * A `protect:` entry must name an item of the function's companion folder: a misspelt one would protect nothing. The
 * names an `ensures:` check or a `measure:` uses must be `result`, an argument, an item of that folder or a standard global.
 */
function checkProtect(record: NatlangRecord, path: string): void {
  const params = Object.keys(record.args).map(raw => raw.replace(/\?$/, ''));
  const items = Object.keys(record.codebase);
  const expressions: [string, string, boolean][] = [...(record.ensures ?? []).flatMap(clause => 'check' in clause ?
    [['ensures', clause.check, true] as [string, string, boolean]] : []), ...(record.measure ? [['measure', record.measure, false] as [string, string, boolean]] : [])];
  for (const [key, expression, withResult] of expressions) {
    const unknown = unknownName(expression, params, items, withResult);
    if (unknown) throw new NatlangSourceError(path, `${key} uses ${unknown}, which is not ${withResult ? 'result, ' : ''}an argument, ` +
      `an item of ${record.name}/ or a standard global; name the arguments (${params.join(', ') || 'none'}) or put a helper in ${record.name}/`,
      frontmatterLine(record.text, key));
  }
  if (!record.protect?.length) return;
  const sources: string[] = [];
  const seen = new Set<ItemRecord>();
  const visit = (item: ItemRecord) => {
    if (seen.has(item)) return;
    seen.add(item);
    sources.push(item.source);
    for (const child of Object.values(item.codebase)) visit(child);
  };
  for (const item of Object.values(record.codebase)) visit(item);
  record.protect.forEach(entry => {
    if (!sources.some(source => isProtectedSource(source, [protectedSources(record.source, [entry])[0]!])))
      throw new NatlangSourceError(path, `protect names ${JSON.stringify(entry)}, which is not an item of ${record.name}/; list items by path from that folder, such as [checks/citations.ts]`,
        frontmatterLine(record.text, 'protect'));
  });
}

function normalizePath(path: string): string {
  const unix = path.replace(/\\/g, '/');
  const absolute = unix.startsWith('/');
  const parts: string[] = [];
  for (const part of unix.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (parts.length && parts[parts.length - 1] !== '..') parts.pop();
      else if (!absolute) parts.push('..');
    } else parts.push(part);
  }
  return (absolute ? '/' : '') + parts.join('/') || (absolute ? '/' : '.');
}

function isWithinRoot(root: string, target: string): boolean {
  const r = normalizePath(root).replace(/\/+$/, '') || '/';
  const t = normalizePath(target);
  return r === '/' ? t.startsWith('/') : t === r || t.startsWith(`${r}/`);
}

/** The nearest directory with `natlang.json` or `package.json`, or undefined when none exists. */
export function findPackageRoot(dir: string, files: SourceFiles): string | undefined {
  for (let current = dir; ; current = files.dirname(current)) {
    if (files.isFile(files.join(current, 'natlang.json')) || files.isFile(files.join(current, 'package.json'))) return current;
    if (files.dirname(current) === current) return undefined;
  }
}

/** The package root above `dir`: the nearest directory with `natlang.json` or `package.json`. */
export function packageRoot(dir: string, files: SourceFiles): string {
  return findPackageRoot(dir, files) ?? (() => {
    let current = dir;
    while (files.dirname(current) !== current) current = files.dirname(current);
    return current;
  })();
}

/** Whether `targetPath` escapes the package or loaded project boundary of `fromPath`. */
function escapesBoundary(fromPath: string, targetPath: string, files: SourceFiles): boolean {
  const pkgRoot = findPackageRoot(files.dirname(fromPath), files);
  if (pkgRoot && !isWithinRoot(pkgRoot, targetPath)) return true;
  if (files.relative) {
    const fromRel = files.relative(fromPath).replace(/\\/g, '/');
    const targetRel = files.relative(targetPath).replace(/\\/g, '/');
    if (targetRel === '..' || targetRel.startsWith('../')) return true;
    if (!fromRel.startsWith('/') && targetRel.startsWith('/')) return true;
  }
  return false;
}

function readManifestExports(dir: string, files: SourceFiles, fileName: 'natlang.json' | 'package.json'):
    { name?: string; exports?: Record<string, unknown> } | undefined {
  const manifestPath = files.join(dir, fileName);
  if (!files.isFile(manifestPath)) return undefined;
  try {
    const parsed = JSON.parse(files.read(manifestPath)) as { name?: unknown; exports?: unknown };
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    const exports = parsed.exports && typeof parsed.exports === 'object' && !Array.isArray(parsed.exports)
      ? parsed.exports as Record<string, unknown> : undefined;
    return { ...(typeof parsed.name === 'string' ? { name: parsed.name } : {}), ...(exports ? { exports } : {}) };
  } catch { return undefined; }
}

function exportTargetString(entry: unknown, conditions: readonly string[] = ['natlang', 'import', 'default']): string | undefined {
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
    const record = entry as Record<string, unknown>;
    for (const key of conditions)
      if (typeof record[key] === 'string') return record[key] as string;
  }
  return undefined;
}

export function packageExportTarget(exportsMap: Record<string, unknown>, key: string, conditions?: readonly string[]): string | undefined {
  if (Object.hasOwn(exportsMap, key)) return exportTargetString(exportsMap[key], conditions);
  for (const [pattern, rawTarget] of Object.entries(exportsMap)) {
    const star = pattern.indexOf('*');
    if (star < 0 || pattern.indexOf('*', star + 1) >= 0) continue;
    const prefix = pattern.slice(0, star), suffix = pattern.slice(star + 1);
    if (!key.startsWith(prefix) || !key.endsWith(suffix) || key.length < prefix.length + suffix.length) continue;
    const target = exportTargetString(rawTarget, conditions);
    if (target) return target.replace('*', key.slice(prefix.length, key.length - suffix.length));
  }
  return undefined;
}

function resolveTargetFile(base: string, files: SourceFiles, extensions: readonly ('nl' | 'ts' | 'js')[]): string | undefined {
  const allowed = new Set(extensions);
  if (base.endsWith('.nl')) return allowed.has('nl') && files.isFile(base) ? base : undefined;
  if (base.endsWith('.ts')) return allowed.has('ts') && files.isFile(base) ? base : undefined;
  if (base.endsWith('.js')) {
    const asTs = `${base.slice(0, -3)}.ts`;
    if (allowed.has('ts') && files.isFile(asTs)) return asTs;
    return allowed.has('js') && files.isFile(base) ? base : undefined;
  }
  for (const ext of extensions) if (files.isFile(`${base}.${ext}`)) return `${base}.${ext}`;
  return undefined;
}

function resolvePackageExport(specifier: string, root: string, files: SourceFiles,
    extensions: readonly ('nl' | 'ts' | 'js')[]): { target?: string; error?: string } {
  const parts = specifier.split('/');
  const scoped = specifier.startsWith('@');
  if (scoped && parts.length < 2) return {};
  const pkgName = scoped ? `${parts[0]}/${parts[1]}` : parts[0]!;
  const subpath = (scoped ? parts.length > 2 : parts.length > 1)
    ? `./${parts.slice(scoped ? 2 : 1).join('/')}` : '.';

  const resolveMapped = (pkgDir: string, mapped: string): { target?: string; error?: string } => {
    const joined = normalizePath(files.join(pkgDir, ...mapped.split('/')));
    if (!isWithinRoot(pkgDir, joined)) return { error: `export target ${JSON.stringify(mapped)} escapes its package root` };
    const target = resolveTargetFile(joined, files, extensions);
    return target ? { target } : { error: `export target ${JSON.stringify(mapped)} does not exist` };
  };

  // 1. Current package's natlang.json exports (direct key, self-package name, or ./subpath).
  const rootManifest = readManifestExports(root, files, 'natlang.json');
  if (rootManifest?.exports) {
    const mapped = packageExportTarget(rootManifest.exports, specifier)
      ?? (rootManifest.name === pkgName ? packageExportTarget(rootManifest.exports, subpath) : undefined)
      ?? (!scoped ? packageExportTarget(rootManifest.exports, `./${specifier}`) : undefined);
    if (mapped) return resolveMapped(root, mapped);
    if (rootManifest.name === pkgName) return { error: `package ${pkgName} does not export ${JSON.stringify(subpath)}` };
  }

  // 2. Installed packages under node_modules/<pkgName>/natlang.json (or package.json).
  for (let current = root; ; current = files.dirname(current)) {
    const pkgDir = files.join(current, 'node_modules', ...pkgName.split('/'));
    if (files.isDirectory(pkgDir)) {
      const nlManifest = readManifestExports(pkgDir, files, 'natlang.json');
      const pkgManifest = nlManifest?.exports ? nlManifest : readManifestExports(pkgDir, files, 'package.json');
      const exportsMap = nlManifest?.exports ?? pkgManifest?.exports;
      if (exportsMap) {
        const mapped = packageExportTarget(exportsMap, subpath);
        if (mapped) return resolveMapped(pkgDir, mapped);
        if (nlManifest) return { error: `package ${pkgName} does not export ${JSON.stringify(subpath)}` };
      } else if (nlManifest) {
        const rel = subpath === '.' ? 'index' : subpath.slice(2);
        return resolveMapped(pkgDir, rel);
      }
      break;
    }
    if (files.dirname(current) === current) break;
  }
  return {};
}

function resolveUsesTarget(specifier: string, fromPath: string, root: string, files: SourceFiles): string {
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const base = normalizePath(files.join(files.dirname(fromPath), ...specifier.split('/')));
    if (escapesBoundary(fromPath, base, files))
      throw new NatlangSourceError(fromPath, `uses ${JSON.stringify(specifier)}, which escapes the package root`);
    const target = resolveTargetFile(base, files, ['nl', 'ts', 'js']);
    if (!target) throw new NatlangSourceError(fromPath, `uses ${specifier}, but no matching .nl, .ts or .js file exists at ${specifier}`);
    return target;
  }
  const exported = resolvePackageExport(specifier, root, files, ['nl', 'ts', 'js']);
  if (exported.error) throw new NatlangSourceError(fromPath, `uses ${specifier}: ${exported.error}`);
  if (exported.target) return exported.target;
  const base = normalizePath(files.join(root, ...specifier.split('/')));
  const target = resolveTargetFile(base, files, ['nl', 'ts', 'js']);
  if (!target) throw new NatlangSourceError(fromPath, `uses ${specifier}, but the package has no ${specifier}.nl or ${specifier}.ts`);
  return target;
}

/**
 * The file each `uses:` alias of a record resolved to (normalized path), kept beside the record rather than on it so a
 * record's content (and every identity hashed from it) does not depend on where the package sits on this machine. The
 * compiler's `.d.nl.ts` emit reads it to reference a used function's own declaration (`import type`).
 */
const USES_TARGETS = new WeakMap<NatlangRecord, Record<string, string>>();
export function usesTargetsOf(record: NatlangRecord): Readonly<Record<string, string>> | undefined { return USES_TARGETS.get(record); }

/** Items being attached through `uses`, outermost first: a function cannot use itself or one of its users. */
const ATTACHING: string[] = [];
/**
 * Functions of callable folders read by the load still running, by normalized file path: a `uses` naming one shares that
 * record (a sibling, a cousin under the same owner, a child of an owner), never a second copy reloaded through its owner.
 * Kept until the outermost load ends, so a folder that finished earlier in the same load is found here.
 */
const LOADING = new Map<string, NatlangRecord>();
/** The `uses` edges between records of the running load, by normalized file path, to find a cycle among them. */
const LOADING_EDGES = new Map<string, Set<string>>();
/** Nesting depth of the running load (folders and named functions); LOADING and LOADING_EDGES end with the outermost. */
let loadDepth = 0;
/** Callable folders whose load is running, innermost last (normalized paths), with the `uses` binds waiting for each. */
const LOAD_DIRS: { dir: string; deferred: DeferredUse[] }[] = [];
/** A `uses` naming a function of a folder tree still being read, bound when the folder that holds both has loaded. */
type DeferredUse = { record: NatlangRecord; path: string; name: string; item: string; target: string; normTarget: string };
/** Records with `uses` binds still waiting: their `ensures:`/`measure:` names are checked once those are bound. */
const PENDING_USES = new Map<NatlangRecord, number>();
function withLoadScope<T>(run: () => T): T {
  loadDepth++;
  try { return run(); }
  finally { if (--loadDepth === 0) { LOADING.clear(); LOADING_EDGES.clear(); PENDING_USES.clear(); } }
}
/** The innermost folder being loaded whose tree will hold the `.nl` file `normTarget` (not under `node_modules` or a dot folder). */
function loadingDirOf(normTarget: string) {
  if (!normTarget.endsWith('.nl')) return undefined;
  for (let index = LOAD_DIRS.length - 1; index >= 0; index--) {
    const entry = LOAD_DIRS[index]!;
    if (!normTarget.startsWith(`${entry.dir}/`)) continue;
    const parts = normTarget.slice(entry.dir.length + 1).split('/');
    return parts.some(part => part === 'node_modules' || part.startsWith('.')) ? undefined : entry;
  }
  return undefined;
}
const addEdge = (from: string, to: string) => { LOADING_EDGES.set(from, (LOADING_EDGES.get(from) ?? new Set()).add(to)); };
/** Bind a `uses` target that is a record of the running load, rejecting a cycle among those records. */
function bindLive(record: NatlangRecord, path: string, name: string, item: string, normTarget: string, live: NatlangRecord, files: SourceFiles): void {
  const normPath = normalizePath(path);
  const base0 = (file: string) => files.relative?.(file) ?? file;
  const backPath = findEdgePath(normTarget, normPath);
  if (backPath) throw new NatlangSourceError(path, cycleMessage(item, [normPath, ...backPath].map(base0)));
  addEdge(normPath, normTarget);
  record.codebase[name] = live;
}
/** Bind the `uses` waiting for the folder that has just loaded, then check the records whose binds are all done. */
function bindDeferredUses(deferred: DeferredUse[], files: SourceFiles): void {
  const done = new Set<NatlangRecord>();
  for (const use of deferred) {
    const live = LOADING.get(use.normTarget);
    if (live) bindLive(use.record, use.path, use.name, use.item, use.normTarget, live, files);
    else {
      // Not read by this load after all: load it on its own, as an attach outside any running folder would.
      const normPath = normalizePath(use.path);
      addEdge(normPath, use.normTarget);
      ATTACHING.push(normPath, use.normTarget);
      try { use.record.codebase[use.name] = loadNamedFunction(use.target, files); }
      finally { ATTACHING.pop(); ATTACHING.pop(); }
    }
    const left = (PENDING_USES.get(use.record) ?? 1) - 1;
    if (left > 0) PENDING_USES.set(use.record, left);
    else { PENDING_USES.delete(use.record); done.add(use.record); }
  }
  for (const record of done) checkProtect(record, record.source);
}
const findEdgePath = (from: string, to: string, seen = new Set<string>()): string[] | undefined => {
  if (from === to) return [from];
  if (seen.has(from)) return undefined;
  seen.add(from);
  for (const next of LOADING_EDGES.get(from) ?? []) {
    const rest = findEdgePath(next, to, seen);
    if (rest) return [from, ...rest];
  }
  return undefined;
};
// A codebase is a tree of records built eagerly (callables, declarations, fingerprints), so it holds no cycle. Recursion
// is a function calling itself by its own name (recursive: structural or measure:); two functions using each other is not.
const cycleMessage = (item: string, path: string[]) =>
  `uses ${item}, which leads back to this function (${path.join(' -> ')}); remove one of these uses: a recursive function ` +
  'calls itself by its own name (recursive: structural), so merge functions that call each other into one';

/**
 * Add the items `record.uses` / `record.usesMap` names to its codebase under their aliases (or base names in list form).
 * Supports package-root paths (`harness/cut`), relative specifiers (`./`, `../`), and `natlang.json` package exports.
 * Rejects a cyclic `uses:` chain with the cycle path.
 */
function attachUses(record: NatlangRecord, path: string, files: SourceFiles): void {
  const usesMap = record.usesMap ?? (record.uses?.length
    ? Object.fromEntries(record.uses.map(item => [item.slice(item.lastIndexOf('/') + 1).replace(/\.(?:nl|ts|js)$/, ''), item]))
    : undefined);
  if (!usesMap || !Object.keys(usesMap).length || files === PATH_ONLY) return;
  const dir = files.dirname(path);
  // Without a manifest above, package-root paths count from the loaded root, not from the filesystem root.
  const root = findPackageRoot(dir, files) ?? (files.root !== undefined && isWithinRoot(files.root, dir) ? files.root : packageRoot(dir, files));
  const normPath = normalizePath(path);
  const base0 = (file: string) => files.relative?.(file) ?? file;
  const pushedSelf = !ATTACHING.includes(normPath);
  if (pushedSelf) ATTACHING.push(normPath);
  try {
    for (const [name, item] of Object.entries(usesMap)) {
      if (Object.hasOwn(record.codebase, name))
        throw new NatlangSourceError(path, `uses ${item}, but its folder already has an item named ${name}; rename one of them`);
      const target = resolveUsesTarget(item, path, root, files);
      const normTarget = normalizePath(target);
      USES_TARGETS.set(record, { ...USES_TARGETS.get(record), [name]: normTarget });
      if (normTarget === normPath || ATTACHING.includes(normTarget)) {
        const at = ATTACHING.indexOf(normTarget);
        const chain = at >= 0 ? [...ATTACHING.slice(at), normTarget] : [normPath, normTarget];
        throw new NatlangSourceError(path, cycleMessage(item, chain.map(base0)));
      }
      // A function this load has read (sibling, cousin, owner's child) is that very record, not a second copy of its owner.
      const live = LOADING.get(normTarget);
      if (live) { bindLive(record, path, name, item, normTarget, live, files); continue; }
      // One in a folder tree this load has yet to read is bound once the folder holding both has loaded.
      const waiting = loadingDirOf(normTarget);
      if (waiting) {
        waiting.deferred.push({ record, path, name, item, target, normTarget });
        PENDING_USES.set(record, (PENDING_USES.get(record) ?? 0) + 1);
        continue;
      }
      // Kept as an edge too, so a bind deferred until later still sees a cycle that runs through this load.
      addEdge(normPath, normTarget);
      ATTACHING.push(normTarget);
      try {
        if (target.endsWith('.nl')) record.codebase[name] = loadNamedFunction(target, files);
        else {
          const dir = files.dirname(target);
          const stem = files.basename(target, files.extname(target));
          const module = parseModule(target, files.read(target), packageTypes(dir, files), files,
            { allowUntypedExports: target.endsWith('.js') });
          if (target.endsWith('.ts')) module.codebase = loadCallableFolder(files.join(dir, stem), files, module.types);
          attachModuleImports(module, target, {}, files);
          record.codebase[name] = module;
        }
      } finally { ATTACHING.pop(); }
    }
  } finally {
    if (pushedSelf) ATTACHING.pop();
  }
}

const RUNTIME_OR_BUILTIN_IMPORT = /^(?:natlang:|@natlang\/(?:node|browser|core)(?:\/|$)|__natlang__)/;
const SUPPORTED_RELATIVE_EXT = /\.(?:ts|js|nl)$/;
const HAS_EXTENSION = /\/[^/]+\.[A-Za-z0-9]+$/;

function siblingHasSpecifier(specifier: string, siblings: Record<string, ItemRecord>): boolean {
  if (!specifier.startsWith('./')) return false;
  const parts = specifier.slice(2).replace(/\.(ts|js|nl)$/, '').split('/');
  let scope: Record<string, ItemRecord> = siblings;
  for (const part of parts) {
    const item = scope[part];
    if (!item) return false;
    scope = item.codebase;
  }
  return true;
}

/** Shared source resolution for runtime module loading and explicit compiler import closure. */
export function resolveImportedSource(specifier: string, from: string, files: SourceFiles): string | undefined {
  if (RUNTIME_OR_BUILTIN_IMPORT.test(specifier)) return undefined;
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const base = normalizePath(files.join(files.dirname(from), ...specifier.split('/')));
    return resolveTargetFile(base, files, ['ts', 'js', 'nl']);
  }
  if (!specifier.startsWith('/')) return resolvePackageExport(specifier, packageRoot(files.dirname(from), files), files, ['ts', 'js', 'nl']).target;
  return undefined;
}

/**
 * Resolve package-relative `.ts`/`.js`/`.nl` imports and `natlang.json` package exports for a callable-folder module.
 * Enforces the project-root boundary and the same finite-iteration policy (`parseModule`) on every imported module.
 */
function attachModuleImports(record: ModuleRecord, path: string, siblings: Record<string, ItemRecord>,
    files: SourceFiles, seen = new Map<string, ModuleRecord>()): void {
  if (files === PATH_ONLY) return;
  attachTypeSources(record, path, siblings, files);
  if (!record.imports.length) return;
  const normSelf = normalizePath(path);
  seen.set(normSelf, record);
  const root = packageRoot(files.dirname(path), files);
  const resolved: Record<string, ItemRecord> = {};
  for (const specifier of record.imports) {
    if (RUNTIME_OR_BUILTIN_IMPORT.test(specifier)) continue;
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      if (specifier.startsWith('./') && siblingHasSpecifier(specifier, siblings)) continue;
      // Only handle extensionless or .ts/.js/.nl imports; other extensions (such as .mjs) stay rejected by modules.ts.
      if (HAS_EXTENSION.test(specifier) && !SUPPORTED_RELATIVE_EXT.test(specifier)) continue;
      const base = normalizePath(files.join(files.dirname(path), ...specifier.split('/')));
      if (escapesBoundary(path, base, files))
        throw new NatlangSourceError(path, `cannot import ${JSON.stringify(specifier)}: import escapes the project root`);
      const target = resolveImportedSource(specifier, path, files);
      if (!target) continue;
      const normTarget = normalizePath(target);
      if (target.endsWith('.nl')) {
        resolved[specifier] = loadNamedFunction(target, files);
      } else {
        const existing = seen.get(normTarget);
        if (existing) { resolved[specifier] = existing; continue; }
        const dir = files.dirname(target);
        const mod = parseModule(target, files.read(target), packageTypes(dir, files), files,
          { allowUntypedExports: target.endsWith('.js') });
        if (target.endsWith('.ts')) {
          const stem = files.basename(target, '.ts');
          mod.codebase = loadCallableFolder(files.join(dir, stem), files, mod.types);
        }
        attachModuleImports(mod, target, {}, files, seen);
        registerFileRecords(mod);
        resolved[specifier] = mod;
      }
      continue;
    }
    if (!specifier.startsWith('/')) {
      const exported = resolvePackageExport(specifier, root, files, ['ts', 'js', 'nl']);
      if (exported.target) {
        const target = exported.target;
        const normTarget = normalizePath(target);
        if (target.endsWith('.nl')) {
          resolved[specifier] = loadNamedFunction(target, files);
        } else {
          const existing = seen.get(normTarget);
          if (existing) { resolved[specifier] = existing; continue; }
          const dir = files.dirname(target);
          const mod = parseModule(target, files.read(target), packageTypes(dir, files), files,
            { allowUntypedExports: target.endsWith('.js') });
          if (target.endsWith('.ts')) {
            const stem = files.basename(target, '.ts');
            mod.codebase = loadCallableFolder(files.join(dir, stem), files, mod.types);
          }
          attachModuleImports(mod, target, {}, files, seen);
          registerFileRecords(mod);
          resolved[specifier] = mod;
        }
      }
    }
  }
  if (Object.keys(resolved).length) MODULE_IMPORTS.set(record, resolved);
}

const NODE_BUILTINS = new Set(['assert', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console', 'constants', 'crypto',
  'dgram', 'diagnostics_channel', 'dns', 'domain', 'events', 'fs', 'http', 'http2', 'https', 'inspector', 'module', 'net',
  'os', 'path', 'perf_hooks', 'process', 'punycode', 'querystring', 'readline', 'repl', 'stream', 'string_decoder', 'timers',
  'tls', 'trace_events', 'tty', 'url', 'util', 'v8', 'vm', 'wasi', 'worker_threads', 'zlib']);

function hasInstalledNodePackage(specifier: string, root: string, files: SourceFiles): boolean {
  if (specifier.startsWith('node:') || NODE_BUILTINS.has(specifier.split('/')[0]!)) return true;
  const parts = specifier.split('/');
  const pkgName = specifier.startsWith('@') && parts.length >= 2 ? `${parts[0]}/${parts[1]}` : parts[0]!;
  for (let current = root; ; current = files.dirname(current)) {
    if (files.isDirectory(files.join(current, 'node_modules', ...pkgName.split('/')))) return true;
    if (files.dirname(current) === current) break;
  }
  return false;
}

/** Collect every module specifier referenced by imports or re-exports in a TypeScript file (parsed via AST). */
function typeFileSpecifiers(filePath: string, text: string): string[] {
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.ES2022, false, ts.ScriptKind.TS);
  const out: string[] = [];
  for (const statement of sf.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      out.push(statement.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
      out.push(statement.moduleSpecifier.text);
    }
  }
  return out;
}

/** Read the package `.ts` files a module imports for types only (MODULE_TYPE_SOURCES), following their own imports/exports. */
function attachTypeSources(record: ModuleRecord, path: string, siblings: Record<string, ItemRecord>, files: SourceFiles): void {
  const specifiers = TYPE_ONLY_IMPORTS.get(record) ?? [];
  if (!specifiers.length) return;
  const root = packageRoot(files.dirname(path), files);
  const normRoot = normalizePath(root).replace(/\/+$/, '');
  const sources: Record<string, string> = {};
  const specifierTargets: Record<string, string> = {};
  const fromRoot = (file: string): string => {
    const norm = normalizePath(file);
    return isWithinRoot(normRoot, norm) ? norm.slice(normRoot.length).replace(/^\/+/, '') : norm.replace(/^\/+/, '');
  };
  const resolveTypeFile = (base: string): string | undefined =>
    resolveTargetFile(base, files, ['ts']) ??
    (base.endsWith('.d.ts') && files.isFile(base) ? base : undefined) ??
    (files.isFile(`${base}.d.ts`) ? `${base}.d.ts` : undefined) ??
    (files.isFile(files.join(base, 'index.ts')) ? files.join(base, 'index.ts') : undefined) ??
    (files.isFile(files.join(base, 'index.d.ts')) ? files.join(base, 'index.d.ts') : undefined);

  const loadFile = (target: string, depth: number): string => {
    const source = fromRoot(target);
    if (!Object.hasOwn(sources, source)) {
      const text = files.read(target);
      sources[source] = text;
      for (const next of typeFileSpecifiers(target, text)) visit(target, next, depth + 1, false);
    }
    return source;
  };

  const visit = (from: string, specifier: string, depth: number, isRootModule: boolean): void => {
    if (depth > 8 || RUNTIME_OR_BUILTIN_IMPORT.test(specifier)) return;
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      if (isRootModule && specifier.startsWith('./') && siblingHasSpecifier(specifier, siblings)) return;
      const base = normalizePath(files.join(files.dirname(from), ...specifier.replace(/\.js$/, '').split('/')));
      // A type file outside the loaded root (a sub-function loaded on its own whose types live in the program root) is
      // not read: the loader never reads past its root, and type-only imports never load at run time, so the imported
      // names stay untyped there, as before. Missing files and packages inside the root are still errors below.
      if (escapesBoundary(path, base, files)) return;
      const target = resolveTypeFile(base);
      if (!target) {
        // Synthesized sibling `./types` backed by inherited/record types, or a `.nl` sibling/target.
        if (isRootModule && /^\.\/types(?:\.(?:ts|js))?$/.test(specifier) && Object.keys(record.types).length > 0) return;
        if (resolveTargetFile(base, files, ['nl'])) return;
        throw new NatlangSourceError(from, `cannot import type ${JSON.stringify(specifier)}: no matching .ts file exists`);
      }
      const source = loadFile(target, depth);
      if (isRootModule) specifierTargets[specifier] = source;
      return;
    }
    if (specifier.startsWith('/')) {
      throw new NatlangSourceError(from, `cannot import type ${JSON.stringify(specifier)}: absolute type imports are not allowed`);
    }
    const exported = resolvePackageExport(specifier, root, files, ['ts']);
    if (exported.error)
      throw new NatlangSourceError(from, `cannot import type ${JSON.stringify(specifier)}: ${exported.error}`);
    if (exported.target) {
      const source = loadFile(exported.target, depth);
      specifierTargets[specifier] = source;
      return;
    }
    if (!hasInstalledNodePackage(specifier, root, files))
      throw new NatlangSourceError(from, `cannot import type ${JSON.stringify(specifier)}: package or export not found`);
  };
  for (const specifier of specifiers) visit(path, specifier, 0, true);
  if (Object.keys(sources).length) MODULE_TYPE_SOURCES.set(record, sources);
  if (Object.keys(specifierTargets).length) MODULE_TYPE_SPECIFIERS.set(record, specifierTargets);
}

function functionRecord(path: string, node: ts.SignatureDeclaration, file: ts.SourceFile, label: string,
    allowUntyped = false, compiled = false): ExportRecord {
  const args: Record<string, string> = {};
  let rest: string | undefined;
  for (const parameter of node.parameters) {
    if (!compiled && (!ts.isIdentifier(parameter.name) || (!parameter.type && !allowUntyped)))
      throw new NatlangSourceError(path, `${label}: parameters need names and explicit types`);
    const name = ts.isIdentifier(parameter.name) ? parameter.name.text : `arg${node.parameters.indexOf(parameter)}`;
    args[name + (parameter.questionToken || parameter.initializer ? '?' : '')] = parameter.type ? parameter.type.getText(file) : parameter.dotDotDotToken ? 'unknown[]' : 'unknown';
    if (parameter.dotDotDotToken) rest = name;
  }
  if (!node.type && !allowUntyped && !compiled) throw new NatlangSourceError(path, `${label}: an exported function needs an explicit return type`);
  let returns = node.type ? node.type.getText(file) : 'unknown';
  const promised = !!node.type && ts.isTypeReferenceNode(node.type) && ts.isIdentifier(node.type.typeName) &&
    node.type.typeName.text === 'Promise' && node.type.typeArguments?.length === 1;
  if (promised) returns = node.type!.typeArguments![0]!.getText(file);
  const isAsync = promised || !!ts.getModifiers(node as ts.FunctionDeclaration)?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword);
  const doc = docComment(node);
  return { kind: 'function', args, returns, async: isAsync, ...(doc ? { doc } : {}), ...(rest ? { rest } : {}) };
}

/** The text of a function's JSDoc comment, on one line; for a function expression, its variable statement's. */
function docComment(node: ts.Node): string | undefined {
  const owner = ts.isFunctionDeclaration(node) ? node : node.parent && ts.isVariableDeclaration(node.parent) ?
    node.parent.parent?.parent : undefined;
  const docs = owner ? ((owner as { jsDoc?: ts.JSDoc[] }).jsDoc ?? []) : [];
  const text = docs.map(doc => ts.getTextOfJSDocComment(doc.comment) ?? '').join(' ').replace(/\s+/g, ' ').trim();
  return text || undefined;
}

/**
 * Types a module declares other than aliases. `types` gives them in natlang type text: a class is a live
 * class value; an interface of properties is a record, and one with methods is a live value checked by
 * its members. `declarations` gives the TypeScript a function listing shows for the live ones: the public
 * members of a class, or the interface itself.
 */
function declaredTypes(file: ts.SourceFile): { types: Record<string, string>; declarations: Record<string, string> } {
  const types: Record<string, string> = {}, declarations: Record<string, string> = {};
  const doc = (node: ts.Node, indent: string) => {
    const text = ((node as { jsDoc?: ts.JSDoc[] }).jsDoc ?? []).map(item => ts.getTextOfJSDocComment(item.comment) ?? '').join(' ').replace(/\s+/g, ' ').trim();
    return text ? [`${indent}/** ${text} */`] : [];
  };
  const hidden = (member: ts.ClassElement) => ts.getModifiers(member as ts.HasModifiers)?.some(modifier =>
    [ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword, ts.SyntaxKind.StaticKeyword].includes(modifier.kind)) ||
    (member.name !== undefined && ts.isPrivateIdentifier(member.name));
  for (const statement of file.statements) {
    if (ts.isClassDeclaration(statement) && statement.name) {
      const name = statement.name.text, lines = [`declare class ${name} {`];
      for (const member of statement.members) {
        if (hidden(member) || !member.name || !ts.isIdentifier(member.name)) continue;
        const readonly = ts.getModifiers(member as ts.HasModifiers)?.some(modifier => modifier.kind === ts.SyntaxKind.ReadonlyKeyword);
        if (ts.isMethodDeclaration(member)) {
          const params = member.parameters.map(parameter => `${parameter.name.getText(file)}${parameter.questionToken || parameter.initializer ? '?' : ''}: ${parameter.type?.getText(file) ?? 'unknown'}`);
          lines.push(...doc(member, '  '), `  ${member.name.text}(${params.join(', ')}): ${member.type?.getText(file) ?? 'unknown'};`);
        } else if (ts.isPropertyDeclaration(member) && member.type)
          lines.push(...doc(member, '  '), `  ${readonly ? 'readonly ' : ''}${member.name.text}: ${member.type.getText(file)};`);
      }
      lines.push('}');
      types[name] = `Live<${JSON.stringify(name)}, "class", ${JSON.stringify(name)}>`;
      declarations[name] = lines.join('\n');
    } else if (ts.isInterfaceDeclaration(statement) && !statement.typeParameters?.length && !statement.heritageClauses?.length) {
      const name = statement.name.text, members = statement.members;
      const fields = members.map(member => ts.isPropertySignature(member) && member.type && (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)) ?
        `${member.name.text}${member.questionToken ? '?' : ''}: ${member.type.getText(file)}` : undefined);
      if (fields.every(field => field !== undefined)) { types[name] = `{ ${fields.join(', ')} }`; continue; }
      types[name] = `Live<${JSON.stringify(name)}, "shape", ${JSON.stringify(members.flatMap(member =>
        member.name && (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)) ? [member.name.text] : []).join(','))}>`;
      declarations[name] = statement.getText(file).replace(/^export\s+/, '');
    }
  }
  return { types, declarations };
}

/** Parse a TypeScript (or constrained JavaScript) module in a callable folder: its exports, imports, and type aliases. */
export function parseModule(path: string, text: string, inherited: Record<string, string>, files: SourceFiles,
    options: { allowUntypedExports?: boolean; compiled?: boolean } = {}): ModuleRecord {
  const allowUntyped = options.allowUntypedExports === true;
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.ES2022, true, path.endsWith('.js') ? ts.ScriptKind.JS : ts.ScriptKind.TS);
  const errors = (file as unknown as { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics ?? [];
  if (errors.length) throw NatlangSourceError.of(path, errors.map(item => {
    const at = file.getLineAndCharacterOfPosition(item.start ?? 0);
    return { line: at.line + 1, column: at.character + 1, code: `TS${item.code}`, message: ts.flattenDiagnosticMessageText(item.messageText, '\n') };
  }));
  const policy = options.compiled ? [] : checkConstrainedSource(file);
  if (policy.length) throw NatlangSourceError.of(path, policy);
  const exports: Record<string, ExportRecord> = {};
  const imports: string[] = [];
  const typeImports: string[] = [];
  const locals = new Map<string, ts.Node>();
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) locals.set(statement.name.text, statement);
    if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations)
      if (ts.isIdentifier(declaration.name)) locals.set(declaration.name.text, declaration);
  }
  /** Type of a simple literal initializer, for exported values without an annotation. */
  const literalType = (expression: ts.Expression): string | undefined => {
    let node = expression;
    while (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) node = node.expression;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) return 'string';
    if (ts.isNumericLiteral(node) || (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand))) return 'number';
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return 'boolean';
    if (node.kind === ts.SyntaxKind.NullKeyword) return 'null';
    if (ts.isArrayLiteralExpression(node)) {
      const kinds = [...new Set(node.elements.map(element => literalType(element)))];
      return kinds.length === 1 && kinds[0] ? `${kinds[0].includes(' ') ? `(${kinds[0]})` : kinds[0]}[]` : undefined;
    }
    if (ts.isObjectLiteralExpression(node)) {
      const fields: string[] = [];
      for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property) || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) return;
        const type = literalType(property.initializer);
        if (!type) return;
        fields.push(`${property.name.text}: ${type}`);
      }
      return `{ ${fields.join(', ')} }`;
    }
    return;
  };
  const describe = (name: string, node: ts.Node): ExportRecord => {
    if (ts.isFunctionDeclaration(node)) return functionRecord(path, node, file, name, allowUntyped, options.compiled);
    if (ts.isVariableDeclaration(node)) {
      const initializer = node.initializer;
      if (initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)))
        return functionRecord(path, initializer, file, name, allowUntyped, options.compiled);
      const type = node.type ? node.type.getText(file) : initializer ? literalType(initializer) : undefined;
      return { kind: 'value', ...(type ? { type } : {}) };
    }
    return { kind: 'value' };
  };
  const isExported = (node: ts.Node) => !!ts.getModifiers(node as ts.HasModifiers)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword);
  const isDefault = (node: ts.Node) => !!ts.getModifiers(node as ts.HasModifiers)?.some(modifier => modifier.kind === ts.SyntaxKind.DefaultKeyword);
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      const allNamedTypeOnly = !clause?.name && !!clause?.namedBindings && ts.isNamedImports(clause.namedBindings) &&
        clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every(element => element.isTypeOnly);
      const hasNamedTypeOnly = !!clause?.namedBindings && ts.isNamedImports(clause.namedBindings) &&
        clause.namedBindings.elements.some(element => element.isTypeOnly);
      if (clause?.isTypeOnly || allNamedTypeOnly) typeImports.push(statement.moduleSpecifier.text);
      else {
        imports.push(statement.moduleSpecifier.text);
        if (hasNamedTypeOnly) typeImports.push(statement.moduleSpecifier.text);
      }
    } else if (ts.isFunctionDeclaration(statement) && isExported(statement)) {
      const name = isDefault(statement) ? 'default' : statement.name?.text;
      if (!name) throw new NatlangSourceError(path, 'exported functions need names');
      exports[name] = describe(name, statement);
    } else if (ts.isVariableStatement(statement) && isExported(statement)) {
      for (const declaration of statement.declarationList.declarations)
        if (ts.isIdentifier(declaration.name)) exports[declaration.name.text] = describe(declaration.name.text, declaration);
    } else if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
      const target = ts.isIdentifier(statement.expression) ? locals.get(statement.expression.text) : undefined;
      exports.default = target ? describe('default', target) : { kind: 'value' };
    } else if (ts.isExportDeclaration(statement) && !statement.moduleSpecifier && statement.exportClause &&
        ts.isNamedExports(statement.exportClause) && !statement.isTypeOnly) {
      for (const element of statement.exportClause.elements) {
        if (element.isTypeOnly) continue;
        const local = locals.get((element.propertyName ?? element.name).text);
        exports[element.name.text] = local ? describe(element.name.text, local) : { kind: 'value' };
      }
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
      const allExportTypeOnly = statement.isTypeOnly || (!!statement.exportClause && ts.isNamedExports(statement.exportClause) &&
        statement.exportClause.elements.length > 0 && statement.exportClause.elements.every(element => element.isTypeOnly));
      if (allExportTypeOnly && ts.isStringLiteral(statement.moduleSpecifier)) {
        typeImports.push(statement.moduleSpecifier.text);
      } else if (!options.compiled) {
        throw new NatlangSourceError(path, 're-exports from other modules are not supported; import and export explicitly');
      }
    }
  }
  for (const name of Object.keys(exports)) if (!options.compiled && name !== 'default') checkName(path, name);
  const name = files.basename(path, files.extname(path));
  if (!options.compiled) checkName(path, name);
  const declared = declaredTypes(file);
  const types = { ...inherited, ...declared.types, ...readTypeAliases(text) };
  for (const record of Object.values(exports)) if (record.kind === 'function') {
    try { checkSignature(path, record.args, record.returns, types); }
    catch { /* TypeScript types outside the portable grammar are checked by the compiler, not here. */ }
  }
  const source = files.relative?.(path) ?? path;
  const moduleRecord: ModuleRecord = { kind: 'module', id: `ts:${source}`, name, source, revision: revisionOf(text), text, types, exports, imports, codebase: {},
    ...(Object.keys(declared.declarations).length ? { declarations: declared.declarations } : {}) };
  const externalTypeImports = [...new Set(typeImports.filter(specifier => !RUNTIME_OR_BUILTIN_IMPORT.test(specifier)))];
  if (externalTypeImports.length) TYPE_ONLY_IMPORTS.set(moduleRecord, externalTypeImports);
  return moduleRecord;
}

const isSource = (name: string) => (name.endsWith('.nl') || (name.endsWith('.ts') && !name.endsWith('.d.ts'))) &&
  name !== 'types.ts';

/** Load a callable folder into a record tree. `inherited` holds type aliases from enclosing folders. */
export function loadCallableFolder(dir: string, files: SourceFiles, inherited: Record<string, string> = {}): Record<string, ItemRecord> {
  return withSourceLoadSession(files,()=>withLoadScope(()=>loadCallableFolderInSession(dir,files,inherited)));
}
function loadCallableFolderInSession(dir: string, files: SourceFiles, inherited: Record<string, string>): Record<string, ItemRecord> {
  if (!files.isDirectory(dir)) return {};
  const loading = { dir: normalizePath(dir).replace(/\/+$/, ''), deferred: [] as DeferredUse[] };
  LOAD_DIRS.push(loading);
  try { return loadFolderItems(dir, files, inherited, loading); }
  finally { LOAD_DIRS.splice(LOAD_DIRS.lastIndexOf(loading), 1); }
}
function loadFolderItems(dir: string, files: SourceFiles, inherited: Record<string, string>, loading: { deferred: DeferredUse[] }): Record<string, ItemRecord> {
  const typesFile = files.join(dir, 'types.ts');
  const types = { ...inherited, ...(files.isFile(typesFile) ? readTypesFile(typesFile, files) : {}) };
  const entries = files.list(dir).filter(name => !name.startsWith('.')).sort();
  const items: Record<string, ItemRecord> = {};
  const add = (name: string, record: ItemRecord, path: string) => {
    if (Object.hasOwn(items, name)) throw new NatlangSourceError(path, `two items in ${dir} are named ${JSON.stringify(name)}`);
    items[name] = record;
    if (record.kind === 'natlang' && files !== PATH_ONLY) LOADING.set(normalizePath(path), record);
  };
  for (const entry of entries) {
    const path = files.join(dir, entry);
    if (!files.isFile(path) || !isSource(entry) || entry.endsWith('.d.ts') || entry.endsWith('.d.nl.ts')) continue;
    const text = files.read(path);
    const record = entry.endsWith('.nl') ? parseNatlang(path, text, types, files) : parseModule(path, text, types, files);
    add(record.name, record, path);
  }
  for (const entry of entries) {
    const path = files.join(dir, entry);
    if (!files.isDirectory(path) || entry === 'node_modules') continue;
    const children = loadCallableFolder(path, files, items[entry] && 'types' in items[entry]! ? { ...types, ...(items[entry] as NatlangRecord).types } : types);
    const owner = items[entry];
    if (owner && owner.kind !== 'namespace') {
      if (owner.kind === 'module') for (const child of Object.keys(children)) if (Object.hasOwn(owner.exports, child))
        throw new NatlangSourceError(path, `${JSON.stringify(child)} is both an export of ${entry}.ts and an item in ${entry}/`);
      owner.codebase = children;
      if (owner.kind === 'natlang') {
        const data = folderNzData(path, files, children);
        if (Object.keys(data).length) owner.contextData = data;
      }
    } else if (Object.keys(children).length)
      add(entry, { kind: 'namespace', name: entry, source: files.relative?.(path) ?? path, codebase: children }, path);
  }
  for (const [name, item] of Object.entries(items)) {
    if (item.kind === 'natlang' && (item.uses || item.usesMap)) attachUses(item, files.join(dir, `${name}.nl`), files);
    else if (item.kind === 'module') attachModuleImports(item, files.join(dir, `${name}.ts`), items, files);
  }
  for (const item of Object.values(items)) if (item.kind === 'natlang' && !PENDING_USES.has(item)) checkProtect(item, item.source);
  bindDeferredUses(loading.deferred, files);
  if (files !== PATH_ONLY) registerFileRecords(items);
  return items;
}

/**
 * The `.nz` files directly in a companion folder, as data entries named by file (S0 §7: a context's data entries).
 * A name that is also an item of the folder is an error. Blocks are registered for runtimes to adopt.
 */
function folderNzData(dir: string, files: SourceFiles, items: Record<string, ItemRecord>): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const entry of files.readBytes ? files.list(dir).filter(name => name.endsWith('.nz') && !name.startsWith('.')).sort() : []) {
    const path = files.join(dir, entry);
    if (!files.isFile(path)) continue;
    const name = entry.slice(0, -'.nz'.length);
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name))
      throw new NatlangSourceError(path, `a .nz file in a callable folder needs an identifier name to bind as ${JSON.stringify(name)}`);
    if (Object.hasOwn(items, name)) throw new NatlangSourceError(path, `${JSON.stringify(name)} is both an item and a .nz file in ${dir}`);
    const loaded = loadNzSync(files.readBytes!(path));
    registerImportedNativeArtifacts(loaded.nativeStates.values(), loaded.nativeTensors.values());
    data[name] = loaded.exports;
  }
  // The folder's own skills (S2 §2.3): `skills/**` files, bound by default as data entries under their paths.
  const skills = files.join(dir, 'skills');
  const walk = (folder: string, prefix: string) => {
    for (const entry of files.list(folder).filter(name => !name.startsWith('.')).sort()) {
      const path = files.join(folder, entry), key = `${prefix}/${entry}`;
      if (files.isDirectory(path)) walk(path, key);
      else if (files.isFile(path)) data[key] = files.read(path);
    }
  };
  if (files.isDirectory(skills)) walk(skills, 'skills');
  return data;
}

/** Load a named `.nl` function with its companion folder as its callable context. */
export function loadNamedFunction(path: string, files: SourceFiles): NatlangRecord {
  return sourceLoadMemo(files,'named:'+normalizePath(path),()=>withLoadScope(()=>loadNamedFunctionInSession(path,files)));
}
function loadNamedFunctionInSession(path: string, files: SourceFiles): NatlangRecord {
  if (!files.isFile(path) || files.extname(path) !== '.nl') throw new NatlangSourceError(path, 'expected a .nl file');
  // A function the running load has read is that record: reloading its owner (still mid-load) would build a second tree.
  const live = files === PATH_ONLY ? undefined : LOADING.get(normalizePath(path));
  if (live) return live;
  const dir = files.dirname(path);
  // A child loaded by its own path has the same lexical types as when reached through its owner.
  const names = [files.basename(path, '.nl')];
  let ancestor = dir;
  const lexicalRoot = packageRoot(dir, files);
  while (true) {
    if (ancestor === lexicalRoot) break;
    const parent = files.dirname(ancestor);
    if (parent === ancestor) break;
    const owner = files.join(parent, files.basename(ancestor) + '.nl');
    if (files.isFile(owner)) {
      let record: ItemRecord = loadNamedFunction(owner, files);
      for (const name of names) {
        const child: ItemRecord | undefined = record.codebase[name];
        if (!child) throw new NatlangSourceError(path, 'function is absent from its owning callable folder');
        record = child;
      }
      if (record.kind !== 'natlang') throw new NatlangSourceError(path, 'expected a natural-language function');
      return record;
    }
    names.unshift(files.basename(ancestor));
    ancestor = parent;
  }
  const record = parseNatlang(path, files.read(path), packageTypes(dir, files), files);
  const companion = files.join(dir, record.name);
  record.codebase = loadCallableFolder(companion, files, record.types);
  if (files.isDirectory(companion)) {
    const data = folderNzData(companion, files, record.codebase);
    if (Object.keys(data).length) record.contextData = data;
  }
  attachUses(record, path, files);
  if (!PENDING_USES.has(record)) checkProtect(record, path);
  registerFileRecords(record);
  return record;
}

/**
 * Type aliases for a named function outside any callable folder: the `types.ts` of its directory and of each
 * enclosing directory up to the package root (the nearest with `natlang.json` or `package.json`); nearer wins.
 */
function packageTypes(dir: string, files: SourceFiles): Record<string, string> {
  const layers: Record<string, string>[] = [];
  for (let current = dir; ; current = files.dirname(current)) {
    const typesFile = files.join(current, 'types.ts');
    if (files.isFile(typesFile)) layers.push(readTypesFile(typesFile, files));
    const root = files.isFile(files.join(current, 'natlang.json')) || files.isFile(files.join(current, 'package.json'));
    if (root || files.dirname(current) === current) break;
  }
  return Object.assign({}, ...layers.reverse());
}

/** Find the nearest ancestor directory (including `start`) that contains `natlang.d/`. */
export function findApplicationContext(start: string, files: SourceFiles): string | undefined {
  let dir = start;
  while (true) {
    const candidate = files.join(dir, 'natlang.d');
    if (files.isDirectory(candidate)) return candidate;
    const parent = files.dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

/** Path operations with no file access, for reparsing an edited source by its path. */
export const PATH_ONLY: SourceFiles = {
  join: (...parts) => parts.filter(Boolean).join('/').replace(/\/+/g, '/'),
  dirname: path => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) || '/' : '.',
  basename: (path, extension) => { const base = path.slice(path.lastIndexOf('/') + 1);
    return extension && base.endsWith(extension) ? base.slice(0, -extension.length) : base; },
  extname: path => { const base = path.slice(path.lastIndexOf('/') + 1); const at = base.lastIndexOf('.'); return at > 0 ? base.slice(at) : ''; },
  isFile: () => false, isDirectory: () => false,
  read: path => { throw new Error(`no file access for ${path}`); }, list: () => [],
  relative: path => path,
};
