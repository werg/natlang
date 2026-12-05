import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import type { SourceFiles } from './loader.js';

/** Node source access; display paths are relative to `root`. */
export function nodeSourceFiles(root = process.cwd()): SourceFiles {
  const base = resolve(root);
  return { join, dirname, basename, extname,
    isFile: path => existsSync(path) && statSync(path).isFile(),
    isDirectory: path => existsSync(path) && statSync(path).isDirectory(),
    read: path => readFileSync(path, 'utf8'), list: readdirSync, readBytes: path => new Uint8Array(readFileSync(path)),
    relative: path => relative(base, resolve(path)).split('\\').join('/'), root: base };
}

