import { describe, expect, it } from "vitest";
import {
  isAdminReductionLocked,
  minActiveAdminsReason,
  parseMinActiveAdmins,
} from "@/lib/admin-policy";

// Tests for the minimum-admins rule shared by service and GUI (#227).

describe("parseMinActiveAdmins", () => {
  it.each([
    [undefined, 2],
    ["", 2],
    ["  ", 2],
    ["1", 1],
    [" 3 ", 3],
  ])("reads %o as %i", (raw, expected) => {
    expect(parseMinActiveAdmins(raw)).toBe(expected);
  });

  it.each(["0", "-1", "abc", "2.5", "1e2"])(
    "rejects %o instead of falling back to the default",
    (raw) => {
      expect(() => parseMinActiveAdmins(raw)).toThrow(
        `MIN_ACTIVE_ADMINS must be a positive integer, got "${raw}"`,
      );
    },
  );
});

describe("minActiveAdminsReason", () => {
  it("names N", () => {
    expect(minActiveAdminsReason(2)).toBe("At least 2 active admins must remain.");
    expect(minActiveAdminsReason(1)).toBe("At least 1 active admin must remain.");
  });
});

describe("isAdminReductionLocked", () => {
  const admin = { role: "ADMIN" as const, isActive: true };

  it.each([
    [1, 2, true],
    [2, 2, true],
    [3, 2, false],
    [1, 1, true],
    [2, 1, false],
    [2, 3, true],
  ])("with %i active admins and N=%i locks: %s", (count, min, locked) => {
    expect(isAdminReductionLocked(admin, count, min)).toBe(locked);
  });

  it.each([
    { role: "VIEWER" as const, isActive: true },
    { role: "ADMIN" as const, isActive: false },
  ])("never locks an account that is not an active admin (%o)", (user) => {
    expect(isAdminReductionLocked(user, 1, 2)).toBe(false);
  });
});
