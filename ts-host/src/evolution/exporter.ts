/**
 * Unified Four-Channel Training Stream Exporter.
 *
 * Writes schema-typed JSONL records from every living-domain evolution run:
 *  1. `architect_trajectories.jsonl`
 *  2. `executor_trajectories.jsonl`
 *  3. `adaptation_episodes.jsonl`
 *  4. `kb_curation_episodes.jsonl`
 *
 * Refuses to export any record whose `taskId` or `sourceGroup` is in `excludedIds` or marked
 * `split === 'holdout'` so clean untouched holdout data never leaks into training streams.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { MilestoneEvent } from '../runtime/milestones.js';

export type EvolutionSplit = 'train' | 'sanity' | 'holdout';

export type ArchitectTrajectoryRecord = {
  schema: 'natlang.train.architect/v1';
  timestamp: string;
  domain: string;
  taskId: string;
  sourceGroup?: string;
  split: EvolutionSplit;
  actionKind: 'local_repair' | 'shared_package_edit' | 'refactor' | 'compile' | 'retire';
  mountedPackages: string[];
  changedFiles: string[];
  admitted: boolean;
  reason: string;
  beforeScore: number;
  afterScore: number;
  criticalFailure: boolean;
};

export type ExecutorTrajectoryRecord = {
  schema: 'natlang.train.executor/v1';
  timestamp: string;
  domain: string;
  taskId: string;
  taskFamily?: string;
  sourceGroup?: string;
  split: EvolutionSplit;
  modelId?: string;
  mountedPackages: string[];
  capabilities: string[];
  passed: boolean;
  reward: number;
  criticalFailure: boolean;
  frontierAssisted: boolean;
  compiledHit: boolean;
  turns: number;
  tokens: number;
  milestones: MilestoneEvent[];
  verifierSummary: string;
  traceSummary?: string;
};

export type AdaptationEpisodeRecord = {
  schema: 'natlang.train.adaptation/v1';
  timestamp: string;
  domain: string;
  taskId: string;
  sourceGroup?: string;
  split: EvolutionSplit;
  method: 'kb' | 'prompt_refactor' | 'decision_calibration' | 'crisp_fast_path' | 'latent_ttt' | 'weight_adapter';
  targetComponent: string;
  beforePassed: boolean;
  afterPassed: boolean;
  beforeCostTokens?: number;
  afterCostTokens?: number;
  admitted: boolean;
};

export type KbCurationEpisodeRecord = {
  schema: 'natlang.train.kb-curation/v1';
  timestamp: string;
  domain: string;
  taskId?: string;
  sourceGroup?: string;
  split?: EvolutionSplit;
  action: 'SKIP' | 'ADD' | 'MERGE' | 'REPLACE' | 'GRADUATE' | 'RETIRE';
  scope: string;
  recordId: string;
  observedLift?: number;
  reason?: string;
};

export type FourChannelExporterOptions = {
  outDir: string;
  /** Task IDs or source groups forbidden from training export (clean holdout hygiene). */
  excludedIds?: ReadonlySet<string> | readonly string[];
};

export class FourChannelExporter {
  readonly outDir: string;
  private readonly excluded: Set<string>;
  readonly counts = {
    architect: 0,
    executor: 0,
    adaptation: 0,
    kbCuration: 0,
    skippedHoldout: 0,
  };

  constructor(options: FourChannelExporterOptions) {
    this.outDir = resolve(options.outDir);
    this.excluded = new Set(options.excludedIds ?? []);
    mkdirSync(this.outDir, { recursive: true });
  }

  private isBlocked(meta: { split?: EvolutionSplit; taskId?: string; sourceGroup?: string }): boolean {
    if (meta.split === 'holdout') return true;
    if (meta.taskId && this.excluded.has(meta.taskId)) return true;
    if (meta.sourceGroup && this.excluded.has(meta.sourceGroup)) return true;
    return false;
  }

  private write(fileName: string, record: object): void {
    appendFileSync(join(this.outDir, fileName), `${JSON.stringify(record)}\n`, 'utf8');
  }

  recordArchitect(record: Omit<ArchitectTrajectoryRecord, 'schema' | 'timestamp'>): boolean {
    if (this.isBlocked(record)) {
      this.counts.skippedHoldout++;
      return false;
    }
    this.write('architect_trajectories.jsonl', {
      schema: 'natlang.train.architect/v1',
      timestamp: new Date().toISOString(),
      ...record,
    });
    this.counts.architect++;
    return true;
  }

  recordExecutor(record: Omit<ExecutorTrajectoryRecord, 'schema' | 'timestamp'>): boolean {
    if (this.isBlocked(record)) {
      this.counts.skippedHoldout++;
      return false;
    }
    this.write('executor_trajectories.jsonl', {
      schema: 'natlang.train.executor/v1',
      timestamp: new Date().toISOString(),
      ...record,
    });
    this.counts.executor++;
    return true;
  }

  recordAdaptation(record: Omit<AdaptationEpisodeRecord, 'schema' | 'timestamp'>): boolean {
    if (this.isBlocked(record)) {
      this.counts.skippedHoldout++;
      return false;
    }
    this.write('adaptation_episodes.jsonl', {
      schema: 'natlang.train.adaptation/v1',
      timestamp: new Date().toISOString(),
      ...record,
    });
    this.counts.adaptation++;
    return true;
  }

  recordKbCuration(record: Omit<KbCurationEpisodeRecord, 'schema' | 'timestamp'>): boolean {
    if (this.isBlocked(record)) {
      this.counts.skippedHoldout++;
      return false;
    }
    this.write('kb_curation_episodes.jsonl', {
      schema: 'natlang.train.kb-curation/v1',
      timestamp: new Date().toISOString(),
      ...record,
    });
    this.counts.kbCuration++;
    return true;
  }
}
