import type { ParseResult } from '../parser';
import type {
  AnalysisOptions,
  AnalysisReport,
  CollisionOptions,
  CollisionReport,
  PackedToolpath,
  SupportOptions,
  SupportReport,
} from '../analysis';

/** Message shapes exchanged between the main thread and the parser worker. */
export type WorkerResponse =
  | { type: 'done'; result: ParseResult }
  | { type: 'error'; message: string };

/**
 * The analysis jobs the analysis worker runs. `checks` (build volume) runs
 * on every load, `support` whenever the material or bead width changes, and
 * `collisions` only when asked for.
 */
export interface AnalysisJobs {
  checks: { options: AnalysisOptions; report: AnalysisReport };
  support: { options: SupportOptions; report: SupportReport };
  collisions: { options: CollisionOptions; report: CollisionReport };
}
export type AnalysisJobKind = keyof AnalysisJobs;

/** Request the analysis worker expects: which job, a packed toolpath and the job's options. */
export type AnalysisRequest = {
  [K in AnalysisJobKind]: { kind: K; packed: PackedToolpath; options: AnalysisJobs[K]['options'] };
}[AnalysisJobKind];

export type AnalysisResponse =
  | { type: 'done'; report: AnalysisJobs[AnalysisJobKind]['report'] }
  | { type: 'error'; message: string };
