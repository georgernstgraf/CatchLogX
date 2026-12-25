-- Two roles are left: ADMIN and VIEWER (#227). PostgreSQL cannot drop an enum
-- value, so the type is replaced; existing SUPER_ADMIN rows become ADMIN in the
-- same statement, no account loses access.
CREATE TYPE "UserRoles_new" AS ENUM ('ADMIN', 'VIEWER');
ALTER TABLE "User" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "User" ALTER COLUMN "role" TYPE "UserRoles_new" USING (
  CASE "role"::text WHEN 'SUPER_ADMIN' THEN 'ADMIN' ELSE "role"::text END::"UserRoles_new"
);
ALTER TYPE "UserRoles" RENAME TO "UserRoles_old";
ALTER TYPE "UserRoles_new" RENAME TO "UserRoles";
DROP TYPE "UserRoles_old";
ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'VIEWER';
