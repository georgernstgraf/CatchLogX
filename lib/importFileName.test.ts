import { describe, expect, it } from "vitest";
import { validateImportFileName } from "@/lib/importFileName";

// The delivery date in the file name (#219), shared by the upload page and the
// upload service.

describe("validateImportFileName", () => {
  it.each([
    "2026-11-30_Donau.xlsx",
    "Donau 2026-02-28.xlsx",
    "Lieferung_2024-02-29_Drau_v2.xlsx",
  ])("accepts %o", (name) => {
    expect(validateImportFileName(name)).toBeNull();
  });

  it.each([
    "2026_A_valid_final.xlsx",
    "20261130_Donau.xlsx",
    "2026-02-30_Donau.xlsx",
    "2026-13-01_Donau.xlsx",
    "2025-02-29_Donau.xlsx",
  ])("rejects %o and says what is missing", (name) => {
    expect(validateImportFileName(name)).toBe(
      `File name "${name}" must contain the delivery date as YYYY-MM-DD, e.g. "2026-11-30_Donau.xlsx".`,
    );
  });
});
