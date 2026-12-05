/**
 * The platform-bound entry points of a platform entry (`@natlang/node`, `@natlang/browser`): the kernel functions that
 * need a platform, with the entry's own as the default. A caller passes `platform` to run on another.
 */
import { createNatlangRuntime, type NatlangRuntime, type NatlangRuntimeOptions } from '../runtime/runtime.js';
import type { Platform } from '../runtime/platform.js';
import { compileVirtualProject, loadVirtualCallables, loadVirtualNatlang, type CompiledProject, type VirtualProject,
  type VirtualProjectOptions } from '../runtime/virtual-project.js';
import { projectEntry } from '../app/playground.js';
import type { NatlangCallable } from '../runtime/callable.js';
import * as lowered from '../runtime/lowered.js';
// Every platform entry serves the standard library to the programs it runs: callable-folder modules import
// `@natlang/<platform>/std` as this runtime's own instance (its tasks, frames and traces), whichever module loaded the
// platform (the package entry, the collector, a test). Without it the import fell through to the package loader and
// ran a second copy of the runtime with no active task.
import '../std/index.js';
import type { NatlangRecord } from '../runtime/loader.js';

export function platformDefaults(defaultPlatform: () => Platform) {
  return {
    // Compiled imports need the same module home as virtual/file loaders.
    // This supplies an evaluator for crisp helpers, never an implicit task.
    __natlang: Object.freeze({ ...lowered,
      named: (name: string, record: NatlangRecord) => lowered.named(name, record, defaultPlatform()) }),
    /** A runtime on the entry's platform unless `platform` says otherwise. */
    createNatlangRuntime: (options: NatlangRuntimeOptions = {}): NatlangRuntime => createNatlangRuntime({ platform: defaultPlatform(), ...options }),
    /** Compile an in-memory project whose modules run on the entry's platform unless `platform` says otherwise. */
    compileVirtualProject: (project: VirtualProject, runtime: Record<string, unknown>,
        options: Omit<VirtualProjectOptions, 'platform'> & { platform?: Platform } = {}): CompiledProject =>
      compileVirtualProject(project, runtime, { platform: defaultPlatform(), ...options }),
    /** The callable entry of a playground project file; TypeScript entries run on the entry's platform unless `platform` says otherwise. */
    projectEntry: (files: Record<string, string>, path: string, runtimeNamespace?: Record<string, unknown>,
        platform: Platform = defaultPlatform()) => projectEntry(files, path, runtimeNamespace, platform),
    loadVirtualNatlang: (files: Record<string, string>, path: string, root = '/project', platform: Platform = defaultPlatform(), sourceTypes?:import('../runtime/source-type-context.js').SourceTypeContext): NatlangCallable =>
      loadVirtualNatlang(files, path, root, platform,sourceTypes),
    loadVirtualCallables: (files: Record<string, string>, dir = '', root = '/project', platform: Platform = defaultPlatform(), sourceTypes?:import('../runtime/source-type-context.js').SourceTypeContext): Record<string, unknown> =>
      loadVirtualCallables(files, dir, root, platform,sourceTypes),
  };
}
