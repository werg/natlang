/**
 * Financial CSV reconciliation workflow.
 *
 * Wraps the crisp helpers in financeMath.ts into a single deterministic
 * workflow: parse accounting-formatted amounts, deduplicate by key, drop
 * voided/cancelled rows, and sum the surviving amounts.
 */

import {
  parseAccountingNumber,
  deduplicateByKey,
  roundHalfUp,
} from './financeMath.js';

export interface ReconciliationResult<T> {
  uniqueRows: T[];
  duplicateCount: number;
  voidedCount: number;
  totalAmount: number;
}

/**
 * Reconcile a set of financial rows.
 *
 * @param rows - Raw rows (e.g. parsed CSV records).
 * @param keyFn - Extracts the deduplication key (e.g. transaction id).
 * @param amountFn - Extracts the raw amount string/number from a row.
 * @param isVoided - Predicate identifying voided/cancelled rows to exclude.
 * @returns Unique rows, duplicate count, voided count, and summed amount.
 */
export function reconcileFinancialRows<T>(
  rows: readonly T[],
  keyFn: (row: T) => string,
  amountFn: (row: T) => string | number | null | undefined,
  isVoided: (row: T) => boolean,
): ReconciliationResult<T> {
  const { unique, duplicateCount } = deduplicateByKey(rows, keyFn);
  const kept = unique.filter((row) => !isVoided(row));
  const voidedCount = unique.length - kept.length;
  const totalAmount = roundHalfUp(
    kept.reduce((sum, row) => {
      const amount = parseAccountingNumber(amountFn(row));
      return sum + (amount ?? 0);
    }, 0),
    2,
  );
  return { uniqueRows: kept, duplicateCount, voidedCount, totalAmount };
}

export { parseAccountingNumber, deduplicateByKey, roundHalfUp };
