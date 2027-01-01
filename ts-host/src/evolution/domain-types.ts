/**
 * Shared domain-evolution task specification types.
 *
 * `DomainTaskSpec` is re-exported by `./loop.js`, `./index.js`, and `../index.js` so all
 * evolution callers share one canonical type definition.
 */
import type { EnvironmentVerifierResult, SecurityPolicy } from '../environments/index.js';
import type { RubricSpec } from '../rubric/index.js';
import type { EvolutionSplit } from './exporter.js';
import type {
  AuditLogEntry,
  SimulatedServiceKind,
  SimulatedServiceSpec,
  SimulatedServicesConfig,
  SimulatedServicesInput,
} from './simulated-tools.js';

export type {
  AuditLogEntry,
  SimulatedServiceKind,
  SimulatedServiceSpec,
  SimulatedServicesConfig,
  SimulatedServicesInput,
};

export type DomainTaskSpec = {
  id: string;
  domain: string;
  taskFamily?: string;
  sourceGroup?: string;
  /** Explicit split (`train`, `sanity`, `holdout`). Missing/unknown fails closed (no learning or export). */
  split?: EvolutionSplit;
  prompt: string;
  sourceDir: string;
  packages?: string[];
  tags?: string[];
  capabilities?: string[];
  sandbox?: 'git' | 'docker';
  dockerImage?: string;
  containerWorkdir?: string;
  verifierCommand?: string | readonly string[];
  verifierDir?: string;
  verifierFn?: (workspaceRoot: string) => Promise<EnvironmentVerifierResult> | EnvironmentVerifierResult;
  rubric?: RubricSpec<unknown>;
  security?: Partial<SecurityPolicy>;
  /**
   * Optional stateful simulated enterprise services (CRM / ERP / ticketing / invoicing / policy portal)
   * mounted into the Executor's `services` scope with privileged hidden state isolated outside `workspaceRoot`.
   */
  simulatedServices?: SimulatedServicesInput;
  /** Optional asynchronous settlement horizon in milliseconds (e.g., multi-horizon trading tasks). */
  horizonMs?: number;
  /** Optional counterfactual shadow-portfolio group size (`G >= 2`) evaluated on identical future tape. */
  shadowGroupSize?: number;
  /** Optional market or environment regime tag for regime-aware KB curation and cluster diagnosis. */
  regimeTag?: string;
  /** Optional hard point-in-time cutoff timestamp (epoch ms) forbidding any look-ahead data access. */
  pointInTimeCutoffMs?: number;
};
