// The delivery date in an import's file name (#219). Shared by the upload page
// (pre-check) and services/uploadService.ts (the rule) — no server imports.

const DATE_IN_NAME = /(\d{4})-(\d{2})-(\d{2})/g;

/** True for a real calendar date (rejects 2026-02-30, 2025-02-29, month 13). */
function isCalendarDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Checks that the file name carries the delivery date as `YYYY-MM-DD` — the
 * date of the delivery, not of a sampling (a file spans many dates). Returns
 * `null` when the name is fine, otherwise the message to show.
 */
export function validateImportFileName(fileName: string): string | null {
  for (const match of fileName.matchAll(DATE_IN_NAME)) {
    if (isCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) {
      return null;
    }
  }

  return `File name "${fileName}" must contain the delivery date as YYYY-MM-DD, e.g. "2026-11-30_Donau.xlsx".`;
}
