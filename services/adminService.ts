import { prisma } from "@/lib/prisma";
import bcrypt from "bcrypt";
import { Prisma, UserRoles } from "@/app/generated/prisma";
import {
  isAdminReductionLocked,
  minActiveAdminsReason,
  parseMinActiveAdmins,
} from "@/lib/admin-policy";
import { listImports } from "@/services/importService";

/** N from MIN_ACTIVE_ADMINS (default 2); throws on an invalid value (#227). */
function getMinActiveAdmins(): number {
  return parseMinActiveAdmins(process.env.MIN_ACTIVE_ADMINS);
}

const userSelect = {
  id: true,
  username: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  createdAt: true,
} as const;

/**
 * Runs a change that can remove an active admin (#227). Under one advisory
 * lock it re-reads the account and counts the active admins, so two requests
 * demoting two different admins at the same time cannot both pass the check.
 */
async function withAdminMinimum<T>(
  id: string,
  write: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T | { notFound: true } | { forbidden: true; reason: string }> {
  const min = getMinActiveAdmins();

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('catchlogx:active-admins'))`;

    const current = await tx.user.findUnique({
      where: { id },
      select: { role: true, isActive: true },
    });
    if (!current) return { notFound: true as const };

    if (current.role === "ADMIN" && current.isActive) {
      const activeAdminCount = await tx.user.count({
        where: { role: "ADMIN", isActive: true },
      });
      if (isAdminReductionLocked(current, activeAdminCount, min)) {
        return { forbidden: true as const, reason: minActiveAdminsReason(min) };
      }
    }

    return write(tx);
  });
}

/**
 * Everything the admin panel needs in one call: users plus the import list.
 *
 * The import itself (write path, delete, download) lives in
 * services/importService.ts since #202 — the admin review step is gone, an
 * upload imports directly.
 */
export async function fetchAllData() {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      username: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      createdAt: true,
    },
  });

  const imports = await listImports();

  // The GUI shows the minimum-admins lock before a change is submitted (#227).
  return { imports, users, minActiveAdmins: getMinActiveAdmins() };
}

type UpdateUserResult = {
  updatedUser?: Prisma.UserGetPayload<{ select: typeof userSelect }>;
  notFound?: boolean;
  forbidden?: boolean;
  reason?: string;
  conflict?: boolean;
};

export async function updateUser(
  id: string,
  body: {
    username?: string;
    email?: string;
    name?: string;
    role?: UserRoles;
    isActive?: boolean;
    password?: string;
  },
  sessionData: {
    user: { id: string; username: string; role: UserRoles; isActive: boolean };
  },
): Promise<UpdateUserResult> {
  if (!sessionData.user.isActive) {
    return { forbidden: true, reason: "Inactive users cannot manage accounts" };
  }

  const existingUser = await prisma.user.findUnique({
    where: { id },
    select: { id: true, username: true, role: true, isActive: true },
  });

  if (!existingUser) {
    return { notFound: true };
  }

  if (sessionData.user.role !== "ADMIN") {
    return { forbidden: true, reason: "Admin access required" };
  }

  const { username, email, name, role, isActive, password } = body;

  if (username || email) {
    const conflictUser = await prisma.user.findFirst({
      where: {
        AND: [
          { id: { not: id } },
          {
            OR: [
              ...(username ? [{ username }] : []),
              ...(email ? [{ email }] : []),
            ],
          },
        ],
      },
    });

    if (conflictUser) {
      return { conflict: true };
    }
  }

  const updateData: any = {};
  if (username) updateData.username = username;
  if (email) updateData.email = email;
  if (name !== undefined) updateData.name = name;

  if (role && role !== existingUser.role) {
    updateData.role = role;
  }
  if (typeof isActive === "boolean") {
    updateData.isActive = isActive;
  }
  if (password) {
    updateData.hashedPassword = await bcrypt.hash(password, 10);
    updateData.isFirstLogin = true;
  }

  const update = (client: Prisma.TransactionClient | typeof prisma) =>
    client.user.update({ where: { id }, data: updateData, select: userSelect });

  // Demoting or deactivating can take an active admin away (#227).
  const removesAdmin = (role && role !== "ADMIN") || isActive === false;
  if (removesAdmin) {
    const result = await withAdminMinimum(id, async (tx) => ({
      updatedUser: await update(tx),
    }));
    if (!("updatedUser" in result)) return result;
    console.log(
      `[ADMIN] User updated by ${sessionData.user.username}:`,
      result.updatedUser.username,
    );
    return result;
  }

  const updatedUser = await update(prisma);

  console.log(
    `[ADMIN] User updated by ${sessionData.user.username}:`,
    updatedUser.username,
  );

  return { updatedUser };
}

export async function createUser(
  body: {
    username: string;
    email: string;
    name?: string;
    password: string;
  },
  adminUsername: string,
) {
  const { username, email, name, password } = body;

  const existingUser = await prisma.user.findFirst({
    where: {
      OR: [{ username: username }, { email: email }],
    },
  });

  if (existingUser) {
    return { conflict: true };
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const newUser = await prisma.user.create({
    data: {
      username,
      email,
      name,
      hashedPassword,
      role: "VIEWER",
      isActive: true,
      isFirstLogin: true,
    },
    select: {
      id: true,
      username: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      createdAt: true,
    },
  });

  console.log(`[ADMIN] User created by ${adminUsername}:`, newUser.username);

  return { newUser };
}

export async function deleteUser(
  id: string,
  sessionData: {
    user: { id: string; username: string; role: UserRoles; isActive: boolean };
  },
) {
  if (!sessionData.user.isActive) {
    return { forbidden: true, reason: "Inactive users cannot delete accounts" };
  }

  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, username: true, role: true, isActive: true },
  });

  if (!user) {
    return { notFound: true };
  }

  // Checked here too, not only by withAdminAuth (#117).
  if (sessionData.user.role !== "ADMIN") {
    return { forbidden: true, reason: "Admin access required" };
  }

  // Deleting an active admin is checked under the minimum-admins rule (#227).
  if (user.role === "ADMIN" && user.isActive) {
    const result = await withAdminMinimum(id, async (tx) => {
      await tx.user.delete({ where: { id } });
      return { success: true as const };
    });
    if (!("success" in result)) return result;
  } else {
    await prisma.user.delete({
      where: { id },
    });
  }

  console.log(
    `[ADMIN] User deleted by ${sessionData.user.username}:`,
    user.username,
  );

  return { success: true };
}
