export {
  DEFAULT_SECURITY_POLICY,
  mergeSecurityPolicy,
} from './types.js';
export type {
  EffectClass,
  EnvironmentNatlangService,
  EnvironmentObservation,
  EnvironmentVerifierResult,
  ExecOptions,
  ResettableEnvironment,
  SecurityPolicy,
} from './types.js';
export {
  EnvironmentSecurityError,
  assertEffectAllowed,
  assertWritablePath,
  checkCommandPolicy,
  resolveWorkspacePath,
} from './security.js';
export type { CommandPolicyOptions } from './security.js';
export {
  createTrustedPythonVerifierBootstrap,
  GitWorktreeEnvironment,
  HARDENED_GIT_FLAGS,
  sanitizeGitConfigContent,
  sanitizeGitConfigForHost,
  scrubGitHooks,
  scrubUntrustedPythonStartupFiles,
} from './git-worktree.js';
export type { GitWorktreeEnvironmentOptions } from './git-worktree.js';
export {
  collectExternalSymlinkReadOnlyMounts,
  DockerSandboxEnvironment,
} from './docker-sandbox.js';
export type { DockerSandboxEnvironmentOptions } from './docker-sandbox.js';
