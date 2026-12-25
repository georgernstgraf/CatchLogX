// Minimum number of active admins (#227), shared by services/adminService.ts
// and the admin GUI — keep it free of server imports. The server enforces the
// rule; the GUI only uses it to disable controls before they are submitted.

/** N when MIN_ACTIVE_ADMINS is not set. */
export const DEFAULT_MIN_ACTIVE_ADMINS = 2;

/**
 * Reads MIN_ACTIVE_ADMINS: unset or blank means the default, anything but a
 * positive integer is a configuration error, never a silent fallback.
 */
export function parseMinActiveAdmins(raw: string | undefined): number {
  const value = raw?.trim() ?? "";
  if (value === "") return DEFAULT_MIN_ACTIVE_ADMINS;

  if (!/^[0-9]+$/.test(value) || Number(value) < 1) {
    throw new Error(`MIN_ACTIVE_ADMINS must be a positive integer, got "${raw}"`);
  }
  return Number(value);
}

export function minActiveAdminsReason(min: number): string {
  return `At least ${min} active admin${min === 1 ? "" : "s"} must remain.`;
}

/**
 * True when demoting, deactivating or deleting this account would leave fewer
 * than `min` active admins — whoever the actor is. Accounts that are not an
 * active admin never reduce the count.
 */
export function isAdminReductionLocked(
  user: { role: "ADMIN" | "VIEWER"; isActive: boolean },
  activeAdminCount: number,
  min: number,
): boolean {
  return user.role === "ADMIN" && user.isActive && activeAdminCount - 1 < min;
}
