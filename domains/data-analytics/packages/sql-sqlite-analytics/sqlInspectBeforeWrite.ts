/**
 * Inspect-before-write SQL workflow.
 *
 * Wraps the crisp helpers in sqlHelper.ts into a single deterministic
 * workflow: probe the real schema, verify join cardinality, and scan the
 * candidate query for common traps before it is written to query.sql.
 */

import {
  buildSchemaProbeSql,
  buildCardinalityProbeSql,
  detectSqlTraps,
  type SqlTrapWarning,
} from './sqlHelper.js';

export interface SqlInspection {
  schemaProbeSql: string;
  cardinalityProbeSql: string | null;
  trapWarnings: SqlTrapWarning[];
  hasTraps: boolean;
}

/**
 * Build the full inspect-before-write SQL workflow.
 *
 * @param candidateSql - The candidate read-only SELECT/WITH query to validate.
 * @param joinTable - Optional table to verify join cardinality against.
 * @param joinKey - Optional key column on the joined table.
 * @returns The schema probe SQL, optional cardinality probe SQL, and trap warnings.
 */
export function inspectSqlBeforeWrite(
  candidateSql: string,
  joinTable?: string,
  joinKey?: string,
): SqlInspection {
  const trapWarnings = detectSqlTraps(candidateSql);
  return {
    schemaProbeSql: buildSchemaProbeSql(),
    cardinalityProbeSql: joinTable && joinKey ? buildCardinalityProbeSql(joinTable, joinKey) : null,
    trapWarnings,
    hasTraps: trapWarnings.length > 0,
  };
}

export { buildSchemaProbeSql, buildCardinalityProbeSql, detectSqlTraps };
