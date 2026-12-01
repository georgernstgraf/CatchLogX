import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Tests for the admin service (#112): user management permissions.
// The import side (write path, delete, download, list) lives in
// services/importService.test.ts since #202.
// Prisma and bcrypt are mocked — this file is the template for testing
// I/O-bound services without real infrastructure.
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    // The admin-reducing paths run in a transaction with an advisory lock;
    // the mock hands the same client to the callback.
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  },
}));
vi.mock("@/services/importService", () => ({
  listImports: vi.fn(),
}));
vi.mock("bcrypt", () => ({
  default: { hash: vi.fn(async (pw: string) => `hashed:${pw}`) },
}));

import { prisma } from "@/lib/prisma";
import { listImports } from "@/services/importService";
import {
  createUser,
  deleteUser,
  fetchAllData,
  updateUser,
} from "@/services/adminService";

type Role = "VIEWER" | "ADMIN";

const minAdminsReason = (n: number) =>
  `At least ${n} active admin${n === 1 ? "" : "s"} must remain.`;

function actor(role: Role, isActive = true, id = "actor") {
  return { user: { id, username: "actor", role, isActive } };
}

function target(role: Role, isActive = true, id = "target") {
  return { id, username: "target", role, isActive };
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const method of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
  vi.mocked(prisma.$transaction).mockImplementation((async (fn: any) =>
    fn(prisma)) as any);
  vi.mocked(prisma.user.update).mockImplementation((async ({ data }: any) => ({
    id: "target",
    username: "target",
    ...data,
  })) as any);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// --- aggregate for the admin panel ------------------------------------------

describe("fetchAllData", () => {
  it("returns users and the import list, never password hashes", async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValue([
      { id: "u1", username: "u1", email: "u1@x.at", name: null, role: "VIEWER", isActive: true, createdAt: new Date() },
    ] as any);
    vi.mocked(listImports).mockResolvedValue([
      { id: "imp-1", fileName: "a.xlsx" },
    ] as any);

    const result = await fetchAllData();

    expect(result.users).toHaveLength(1);
    expect(result.imports).toEqual([{ id: "imp-1", fileName: "a.xlsx" }]);
    expect(listImports).toHaveBeenCalledOnce();
    expect(result.minActiveAdmins).toBe(2);

    const select = vi.mocked(prisma.user.findMany).mock.calls[0][0]!.select!;
    expect(select).not.toHaveProperty("hashedPassword");
  });
});

// --- user management --------------------------------------------------------

describe("updateUser", () => {
  function givenTarget(user: ReturnType<typeof target> | null) {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as any);
  }

  it("forbids inactive actors without touching the DB", async () => {
    expect(await updateUser("target", {}, actor("ADMIN", false))).toEqual(
      { forbidden: true, reason: "Inactive users cannot manage accounts" },
    );
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("returns notFound for an unknown user", async () => {
    givenTarget(null);
    expect(await updateUser("x", {}, actor("ADMIN"))).toEqual({
      notFound: true,
    });
  });

  it.each<[string, Role, ReturnType<typeof target>, object, string]>([
    ["a viewer", "VIEWER", target("VIEWER"), {}, "Admin access required"],
    [
      "a viewer promoting themselves",
      "VIEWER",
      target("VIEWER", true, "actor"),
      { role: "ADMIN" },
      "Admin access required",
    ],
  ])("forbids %s", async (_label, role, existing, body, reason) => {
    givenTarget(existing);
    expect(await updateUser("target", body, actor(role))).toEqual({
      forbidden: true,
      reason,
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it.each<[string, ReturnType<typeof target>, object]>([
    ["edit another admin", target("ADMIN"), { name: "New" }],
    ["appoint an admin", target("VIEWER"), { role: "ADMIN" }],
    ["demote another admin", target("ADMIN"), { role: "VIEWER" }],
    ["deactivate another admin", target("ADMIN"), { isActive: false }],
    ["deactivate a viewer", target("VIEWER"), { isActive: false }],
    ["reactivate an admin", target("ADMIN", false), { isActive: true }],
  ])("lets an admin %s with three active admins (#227)", async (_label, existing, body) => {
    givenTarget(existing);
    vi.mocked(prisma.user.count).mockResolvedValue(3);

    expect(await updateUser("target", body, actor("ADMIN"))).toHaveProperty(
      "updatedUser",
    );
    expect(vi.mocked(prisma.user.update).mock.calls[0][0].data).toEqual(body);
  });

  it("lets an admin edit a viewer", async () => {
    givenTarget(target("VIEWER"));
    const result = await updateUser(
      "target",
      { name: "New", role: "VIEWER", isActive: true },
      actor("ADMIN"),
    );
    expect(result).toHaveProperty("updatedUser");
    expect(vi.mocked(prisma.user.update).mock.calls[0][0].data).toEqual({
      name: "New",
      isActive: true,
    });
  });

  it("lets an admin edit their own account", async () => {
    givenTarget(target("ADMIN", true, "actor"));
    const result = await updateUser("actor", { name: "Me" }, actor("ADMIN"));
    expect(result).toHaveProperty("updatedUser");
  });

  it("reports a username/e-mail conflict", async () => {
    givenTarget(target("VIEWER"));
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: "other" } as any);

    expect(
      await updateUser("target", { username: "taken" }, actor("ADMIN")),
    ).toEqual({ conflict: true });
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { AND: [{ id: { not: "target" } }, { OR: [{ username: "taken" }] }] },
    });
  });

  it("skips the conflict check when neither username nor e-mail change", async () => {
    givenTarget(target("VIEWER"));
    await updateUser("target", { name: "x" }, actor("ADMIN"));
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it.each<[string, string, object]>([
    ["demote another admin", "target", { role: "VIEWER" }],
    ["deactivate another admin", "target", { isActive: false }],
    ["demote themselves", "actor", { role: "VIEWER" }],
    ["deactivate themselves", "actor", { isActive: false }],
  ])("refuses to %s when only two admins are active (#227)", async (_label, id, body) => {
    givenTarget(target("ADMIN", true, id));
    vi.mocked(prisma.user.count).mockResolvedValue(2);

    expect(await updateUser(id, body, actor("ADMIN"))).toEqual({
      forbidden: true,
      reason: minAdminsReason(2),
    });
    expect(prisma.user.count).toHaveBeenCalledWith({
      where: { role: "ADMIN", isActive: true },
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("checks under a lock and re-reads the account inside the transaction (#227)", async () => {
    givenTarget(target("ADMIN"));
    vi.mocked(prisma.user.count).mockResolvedValue(3);

    await updateUser("target", { role: "VIEWER" }, actor("ADMIN"));

    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(prisma.$executeRaw).toHaveBeenCalledOnce();
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(2);
  });

  it("keeps blocking reductions while already below N, but allows promotions (#227)", async () => {
    vi.stubEnv("MIN_ACTIVE_ADMINS", "3");
    vi.mocked(prisma.user.count).mockResolvedValue(2);

    givenTarget(target("ADMIN"));
    expect(await updateUser("target", { isActive: false }, actor("ADMIN"))).toEqual({
      forbidden: true,
      reason: minAdminsReason(3),
    });

    givenTarget(target("VIEWER"));
    expect(
      await updateUser("target", { role: "ADMIN" }, actor("ADMIN")),
    ).toHaveProperty("updatedUser");
  });

  it("protects only the last admin with MIN_ACTIVE_ADMINS=1 (#227)", async () => {
    vi.stubEnv("MIN_ACTIVE_ADMINS", "1");
    givenTarget(target("ADMIN"));

    vi.mocked(prisma.user.count).mockResolvedValue(2);
    expect(
      await updateUser("target", { role: "VIEWER" }, actor("ADMIN")),
    ).toHaveProperty("updatedUser");

    vi.mocked(prisma.user.count).mockResolvedValue(1);
    expect(await updateUser("target", { role: "VIEWER" }, actor("ADMIN"))).toEqual({
      forbidden: true,
      reason: minAdminsReason(1),
    });
  });

  it("fails loudly on an invalid MIN_ACTIVE_ADMINS (#227)", async () => {
    vi.stubEnv("MIN_ACTIVE_ADMINS", "0");
    givenTarget(target("ADMIN"));

    await expect(
      updateUser("target", { role: "VIEWER" }, actor("ADMIN")),
    ).rejects.toThrow("MIN_ACTIVE_ADMINS must be a positive integer");
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("does not count when an inactive admin is set inactive again (#227)", async () => {
    givenTarget(target("ADMIN", false));
    vi.mocked(prisma.user.count).mockResolvedValue(1);

    expect(
      await updateUser("target", { isActive: false }, actor("ADMIN")),
    ).toHaveProperty("updatedUser");
  });

  it("lets the only admin edit their details: the GUI sends role and status unchanged (#227)", async () => {
    givenTarget(target("ADMIN", true, "actor"));
    vi.mocked(prisma.user.count).mockResolvedValue(1);

    const result = await updateUser(
      "actor",
      { name: "Me", role: "ADMIN", isActive: true },
      actor("ADMIN"),
    );
    expect(result).toHaveProperty("updatedUser");
  });

  it("hashes a new password and forces a password change", async () => {
    givenTarget(target("VIEWER"));
    await updateUser("target", { password: "pw" }, actor("ADMIN"));
    expect(vi.mocked(prisma.user.update).mock.calls[0][0].data).toEqual({
      hashedPassword: "hashed:pw",
      isFirstLogin: true,
    });
  });

  it("allows clearing the display name", async () => {
    givenTarget(target("VIEWER"));
    await updateUser("target", { name: "" }, actor("ADMIN"));
    expect(vi.mocked(prisma.user.update).mock.calls[0][0].data).toEqual({
      name: "",
    });
  });
});

describe("createUser", () => {
  const body = {
    username: "bob",
    email: "bob@x.at",
    name: "Bob",
    password: "pw",
  };

  it("reports a conflict for an existing username or e-mail", async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: "u1" } as any);
    expect(await createUser(body, "admin")).toEqual({ conflict: true });
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it("creates an active viewer that must change the password", async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.user.create).mockResolvedValue({ id: "u2" } as any);

    expect(await createUser(body, "admin")).toEqual({ newUser: { id: "u2" } });
    expect(vi.mocked(prisma.user.create).mock.calls[0][0].data).toEqual({
      username: "bob",
      email: "bob@x.at",
      name: "Bob",
      hashedPassword: "hashed:pw",
      role: "VIEWER",
      isActive: true,
      isFirstLogin: true,
    });
  });
});

describe("deleteUser", () => {
  function givenTarget(user: ReturnType<typeof target> | null) {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as any);
  }

  it("forbids inactive actors", async () => {
    expect(await deleteUser("target", actor("ADMIN", false))).toEqual({
      forbidden: true,
      reason: "Inactive users cannot delete accounts",
    });
  });

  it("returns notFound for an unknown user", async () => {
    givenTarget(null);
    expect(await deleteUser("x", actor("ADMIN"))).toEqual({ notFound: true });
  });

  it.each([target("VIEWER"), target("ADMIN", false)])(
    "forbids viewers deleting anyone (%o) (#117)",
    async (existing) => {
      givenTarget(existing);
      expect(await deleteUser("target", actor("VIEWER"))).toEqual({
        forbidden: true,
        reason: "Admin access required",
      });
      expect(prisma.user.delete).not.toHaveBeenCalled();
    },
  );

  it("lets an admin delete another active admin with three active admins (#227)", async () => {
    givenTarget(target("ADMIN"));
    vi.mocked(prisma.user.count).mockResolvedValue(3);
    expect(await deleteUser("target", actor("ADMIN"))).toEqual({
      success: true,
    });
  });

  it("lets admins delete inactive accounts of any role", async () => {
    givenTarget(target("ADMIN", false));
    expect(await deleteUser("target", actor("ADMIN"))).toEqual({
      success: true,
    });
    expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: "target" } });
  });

  it.each([
    ["another admin", "target"],
    ["themselves", "actor"],
  ])("refuses to delete %s when only two admins are active (#227)", async (_label, id) => {
    givenTarget(target("ADMIN", true, id));
    vi.mocked(prisma.user.count).mockResolvedValue(2);

    expect(await deleteUser(id, actor("ADMIN"))).toEqual({
      forbidden: true,
      reason: minAdminsReason(2),
    });
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it("refuses when the account was reactivated after the first read (#227)", async () => {
    vi.mocked(prisma.user.findUnique)
      .mockResolvedValueOnce(target("ADMIN", false) as any) // outside: inactive
      .mockResolvedValueOnce(target("ADMIN", true) as any); // inside: active
    vi.mocked(prisma.user.count).mockResolvedValue(2);

    expect(await deleteUser("target", actor("ADMIN"))).toMatchObject({
      forbidden: true,
    });
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it("deletes when the account was deactivated after the first read (#227)", async () => {
    vi.mocked(prisma.user.findUnique)
      .mockResolvedValueOnce(target("ADMIN", true) as any) // outside: active
      .mockResolvedValueOnce(target("ADMIN", false) as any); // inside: inactive
    vi.mocked(prisma.user.count).mockResolvedValue(2);

    expect(await deleteUser("target", actor("ADMIN"))).toEqual({
      success: true,
    });
    expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: "target" } });
  });

  it("deletes inactive admins without counting (#227)", async () => {
    givenTarget(target("ADMIN", false));
    vi.mocked(prisma.user.count).mockResolvedValue(1);
    expect(await deleteUser("target", actor("ADMIN"))).toEqual({
      success: true,
    });
    expect(prisma.user.count).not.toHaveBeenCalled();
  });

  it("lets an admin delete a viewer", async () => {
    givenTarget(target("VIEWER"));
    expect(await deleteUser("target", actor("ADMIN"))).toEqual({
      success: true,
    });
  });
});

