/**
 * Deterministic query-verification workflow.
 *
 * Wraps the crisp helpers in sqlHelper.ts into a single verification
 * sequence: probe the real schema, verify join cardinality, scan the
 * candidate query for traps, and emit the exact write-then-run-back steps.
 */

import {
  buildSchemaProbeSql,
  buildCardinalityProbeSql,
  detectSqlTraps,
  type SqlTrapWarning,
} from './sqlHelper.js';

export interface QueryVerification {
  schemaProbeSql: string;
  cardinalityProbeSql: string | null;
  trapWarnings: SqlTrapWarning[];
  hasTraps: boolean;
  steps: string[];
}

/**
 * Build the deterministic verification steps for a candidate read-only query.
 *
 * @param candidateSql - The candidate read-only SELECT/WITH query to verify.
 * @param joinTable - Optional table to verify join cardinality against.
 * @param joinKey - Optional key column on the joined table.
 * @returns The schema probe, optional cardinality probe, trap warnings, and ordered verification steps.
 */
export function verifyQuery(
  candidateSql: string,
  joinTable?: string,
  joinKey?: string,
): QueryVerification {
  const trapWarnings = detectSqlTraps(candidateSql);
  const schemaProbeSql = buildSchemaProbeSql();
  const cardinalityProbeSql =
    joinTable && joinKey ? buildCardinalityProbeSql(joinTable, joinKey) : null;
  const steps: string[] = [
    "Run the schema probe (SELECT name, sql FROM sqlite_master WHERE type = 'table') and confirm the real table names before writing query.sql.",
  ];
  if (cardinalityProbeSql) {
    steps.push('Run the cardinality probe (COUNT(*) vs COUNT(DISTINCT key)) to confirm the join key is unique on the joined side.');
  }
  if (trapWarnings.length > 0) {
    steps.push('Resolve the flagged SQL traps (' + trapWarnings.map((w) => w.code).join(', ') + ') before writing query.sql.');
  }
  steps.push('Write the single read-only SELECT into query.sql as the last step, then run it against database.sqlite and confirm non-empty, exact-column output.');
  return {
    schemaProbeSql,
    cardinalityProbeSql,
    trapWarnings,
    hasTraps: trapWarnings.length > 0,
    steps,
  };
}

export { buildSchemaProbeSql, buildCardinalityProbeSql, detectSqlTraps };
