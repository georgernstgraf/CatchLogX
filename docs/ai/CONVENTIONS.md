---
type: Conventions
title: Conventions
description: Coding-Muster, Namensregeln und Stilvereinbarungen.
tags: [catchlogx, conventions]
generated: { by: opencode/knowledge-persistence, at: 2026-12-11T22:34:18Z }
status: stable
---

# Conventions

Coding patterns, naming rules, and style agreements for this project.
Follow these without question. Do not deviate unless explicitly told.

## Language
- UI text: English
- Code comments and variable names: English

## Terminology: Import vs. Upload (#223)
- **Import** is the domain term: the `Imports` row and the finished action of
  committing a file's data to the database. UI: "All Imports", "My Imports",
  "New Import", "Imported by", "Imported at", "Import report", "Import Excel
  files", "Importing…".
- **Upload** is only the byte transport: file picker/dropzone, the HTTP routes
  (`/api/upload/*`), the validation pipeline (`services/uploadService.ts`,
  `lib/upload-client.ts`, `lib/uploadReport.ts`) and the transfer limits
  (file count, MiB).
- A **template file (Vorlage)** is *uploaded*, not imported — an admin uploads
  it, users download and fill it in. `TemplateFiles.uploadedByUserId` keeps its
  name for that reason.
- Code identifiers follow the same rule: the import list payload carries
  `importedByUsername` / `importedByName`; template files carry
  `uploadedByUserId`.
- URLs are deliberately unchanged (`/upload`, `/my-uploads`, `/api/upload/*`):
  renaming them would break bookmarks and doc links. The page at `/upload` is
  the **import** page.

## File Types
- New components: `.tsx` (TypeScript + JSX)
- Legacy files: some `.jsx` files exist (LoginForm, ForgotPasswordForm)
- Migrate `.jsx` to `.tsx` when touching those files

## Architecture Pattern
- API routes are thin — delegate to `services/*.ts` for all business logic
- `lib/` contains shared utilities (prisma, session, fileBlobs, mailer, middleware helpers)
- `components/` are all client-side React components

## Auth Pattern
- Wrap protected pages in `<ProtectedRoute>`
- Use `useAuth()` hook from `@/components/AuthProvider` for client-side user state
- Protect API routes by wrapping the handler: `export const GET = withAuth(async (request, sessionData, context) => …)` from `@/lib/auth-middleware` (#98)
- Admin-only routes use `withAdminAuth()` from `@/lib/admin-middleware` the same way. Do not hand-roll `requireX()` + `instanceof NextResponse` in route handlers (#98)
- `middleware.ts` provides an additional cookie-check layer at the edge for `/api/admin/*`
- Two roles only, `ADMIN` and `VIEWER` (#227): check `role === "ADMIN"`. The minimum-admins rule lives in `lib/admin-policy.ts` and is shared by service and GUI

## Styling
- Tailwind CSS v4 utility classes
- Brand color `#357174` (teal/green) — hardcoded in components, not a CSS variable
- Dark mode via `ThemeProvider` + Tailwind `dark:` classes
- `globals.css` contains `@import "tailwindcss";` and dark mode CSS variables
- Page layout with sidebar (#230): outer `flex min-h-screen flex-col md:flex-row`, then `<Sidebar />`, then the content column `flex-1 min-w-0` (`p-4 md:p-8`). `Sidebar` renders a top bar + drawer below `md` and the `w-48` column from `md` up; navigation links come from `lib/navigation.ts` (`visibleNavLinks(role)`), never a second list
- Wide tables sit in an `overflow-x-auto` wrapper; check new pages at 375 px width (`document.documentElement.scrollWidth` must equal the viewport)
- Effects never set state synchronously (`react-hooks/set-state-in-effect` is an error since #173): derive initial state at render (lazy `useState` initializer), read external stores with `useSyncExternalStore`, set fetched data in a promise callback

## Imports
- `@/*` alias resolves to project root (configured in tsconfig.json)
- Prisma client: import from `"../app/generated/prisma"` (relative path, NOT `@prisma/client`)

## Client/Server Boundaries
- Any file using React hooks, browser APIs, or event handlers needs `"use client"` directive
- `services/` files are server-side only (they all talk to the database)
- `lib/` holds three kinds of modules (#97, decided with the supervisor 2026-11-22: keep one folder, state the rule):
  - **server-only** — anything importing `@/lib/prisma`/`queryPrisma`, `next/server`, Node built-ins (`node:*`, `fs`) or reading secrets from `process.env` (e.g. `prisma`, `session`, `mailer`, `fileBlobs`, `errorArchive`, the auth/admin middlewares)
  - **pure helpers** — no I/O, no secrets; safe on both sides (e.g. `csv`, `format`, `uploadReport`, `importFileName`, `admin-policy`, `sqlPresets`, `theme`, `navigation`, `releaseInfo`, which only reads build-time `NEXT_PUBLIC_*` values)
  - **browser helpers** — `fetch`/`window`/`document` wrappers for client components (`upload-client`, `template-files`, `fish-species-client`)
- A `"use client"` file may import pure and browser helpers from `lib/`, **never** a server-only module — everything a client component imports ships to the browser bundle. When adding to `lib/`, check the imports above before using the module from a client component.
- `middleware.ts` runs in Edge Runtime — do NOT import Prisma there

## Database
- Prisma singleton pattern in `lib/prisma.ts` (globalThis caching)
- PostgreSQL 16 via Docker (`docker compose up -d db`)
- Schema changes: `npm run prisma:migrate -- --name <name>` (creates + applies a migration; needs `SHADOW_DATABASE_URL`); deploy with `npm run prisma:deploy`. **Never `prisma db push`** (#129)
- Run `npm run prisma:generate` after any schema change, before `next dev` or `next build` (also runs automatically via the `postinstall` script, #151)

## Scripts
- `scripts/` is split by **risk class**, not by host (#198):
  - `demo/` — seed and wipe scripts. Guarded by `lib/seedGuard.ts`: they refuse on any database that already holds catches; `wipe-*` additionally needs `ALLOW_DESTRUCTIVE_SEED=<hostname>/<current_database()>`.
  - `data/` — data maintenance that needs no database (e.g. the species-list generator, `--write`/`--check`).
  - `prod/` — one-off runbooks for the production machine.
  - `ops/` — harmless operational helpers (create-user, readonly-role, release, hooks, icons).
- A new script that writes base data belongs in `demo/` and imports the guard; the test in `lib/seedGuard.test.ts` fails otherwise.

## Local Entry Point
- New database: `docker compose up -d db db-shadow-init`, then `npm run db:init` (migrate deploy + demo seed), then `npm run dev`.
- The `app` service in `docker-compose.yml` is **not** the entry point and no longer seeds anything.
- `npm run db:init` is one-shot per database: the seed guard refuses as soon as a catch exists. For a fresh demo dataset wipe first (`scripts/demo/wipe-and-seed.ts`).

## Environment Variables
Required: `DATABASE_URL` (PostgreSQL connection string).
`MIN_ACTIVE_ADMINS` (optional, default 2, #227): how many active admins must remain. A value
that is not a positive integer is a configuration error (the user actions answer 500), not a
fallback to 2.
Mailer vars: `NODEMAILER_HOST` (required), `NODEMAILER_PORT` (default 587), `NODEMAILER_SECURE`,
`NODEMAILER_FROM` (sender address; falls back to `NODEMAILER_USER`), `NODEMAILER_USER` +
`NODEMAILER_PASSWORD` (optional, but only **together** — both unset = auth-less relay, as on
production via the loopback postfix, #160).
