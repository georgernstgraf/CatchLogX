# Dev re-seed on `claw` (#188, nightly since #248)

`catchlogx-dev-restore.sh` wipes the dev database `clx` and restores the newest
**complete** production backup into it. A user timer under `catchlogx` runs it
nightly in the window 04:00–06:00 UTC (`--auto`); a manual run outside the
window works exactly as before. The dev instance works on real production data
after a run — a run **replaces the dev data and resets the dev admin accounts**
(#239), student experiments from before the run are gone. That is the point of
the tool.

| Path | Owner | Purpose |
|---|---|---|
| `/home/catchlogx/catchlogx-dev-restore.sh` | `catchlogx`, mode 755 | the script (`install -m 755`) |
| `/home/catchlogx/backups/` | `catchlogx` | the archives it reads (`*.tar.zst` + `.sha256`) |
| `~/.local/state/catchlogx-dev-restore/last-restored` | `catchlogx` | which archive was applied last |
| `~/.local/state/catchlogx-dev-restore/error` | `catchlogx` | error marker: blocks all automatic runs until cleared |
| `~/.local/state/catchlogx-dev-restore/lock` | `catchlogx` | `flock` file, shared with the dev deploy (`deploy-dev.yml`) |
| `~/tools/prisma-cli/` | `catchlogx` | pinned Prisma CLI for the migration step |
| `~/.config/catchlogx-dev-restore/dev-admins.tsv` | `catchlogx`, mode 600 | admin accounts for the diploma team (#239), optional |
| `~/.config/catchlogx-dev-restore/env` | `catchlogx` | optional `MAIL_TO`/`MAIL_FROM` override for the failure mail |

## Usage

```sh
# as catchlogx on claw
~/catchlogx-dev-restore.sh                 # newest complete archive, skip if already applied
~/catchlogx-dev-restore.sh --force         # apply the newest archive again
~/catchlogx-dev-restore.sh 20261110T023150Z.tar.zst   # a specific archive
~/catchlogx-dev-restore.sh --auto          # unattended policy (what the timer runs)
```

The run takes roughly a minute: unpack, dump import (~30 s), migration, app
restart, health check. Output goes to stderr, one line per step. `--auto`
refuses `--force` and an explicit archive: nobody is there to sort that out,
and `--force` on a half-transferred file is the case the mode exists to
prevent.

## What it does

1. Picks an archive: newest first by mtime, but only one whose `.sha256` exists
   **and** matches. A partially transferred upload (`rsync --partial`, see
   `PITFALLS.md`) appears under its final name and can be the newest file, so
   the newest file is not automatically a complete set; without a complete
   archive nothing happens. `--force`/an explicit archive override the
   `last-restored` skip.
2. Takes the `flock` shared with the dev deploy (with a timeout instead of
   `-n`: an automatic run **skips**, a manual run aborts with an error rather
   than looking like success).
3. Verifies the archive against its `.sha256` **before** touching the database
   (again — the selection already checked it).
4. Unpacks into `/var/tmp` (removed on exit); `env.age` is ignored, dev keeps
   its own `.env`.
5. Stops `catchlogx.service` (user unit).
6. Renames `clx` → `clx_prev`, creates a fresh `clx` (owner `clxadmin`,
   `UTF8`/`C.UTF-8`, matching the previous cluster settings) and runs
   `pg_restore --no-owner --no-privileges --role=clxadmin` as `postgres`.
7. Compares every count in `rowcounts.txt` (including the `FileBlob` byte sum)
   with the restored database.
8. Applies the migrations of the **running release**
   (`~current/prisma/schema.prisma`): dev is usually ahead of production, so
   the production schema alone would be missing e.g. `QueryLog` and the SQL
   page would answer 500 (#121).
9. Restores the `clx_readonly` whitelist (`USAGE` on `public`, `SELECT` on
   `fish_catches`, `samplings`, `river_sites`, `fish_species`).
10. Creates or updates the **dev admin accounts** of the diploma team from
    `dev-admins.tsv` (#239, see below); skipped when the file is missing.
11. Starts the app, polls `127.0.0.1:40873` for 30 s, and only then drops
    `clx_prev`, writes `last-restored` and removes a leftover error marker.

Any failure before step 11 leaves `clx_prev` in place (the exit trap), and a
manual run starts the app again. An **automatic** run does not: after the swap
it keeps the app stopped and stops it again if the health check had already
started it, because a database that failed verification must not serve. The
way back is in "Way back" below.

## Automatic nightly restore (#248)

Two user units in this directory, installed as `catchlogx`:

```sh
install -m 755 deploy/vps/dev-restore/catchlogx-dev-restore.sh ~/catchlogx-dev-restore.sh
install -m 644 deploy/vps/dev-restore/catchlogx-dev-restore.{service,timer} \
  ~/.config/systemd/user/
systemctl --user daemon-reload
# first run by hand, supervised, in a quiet window - then the timer
systemctl --user start catchlogx-dev-restore.service
journalctl --user -u catchlogx-dev-restore.service -n 40
systemctl --user enable --now catchlogx-dev-restore.timer
systemctl --user list-timers catchlogx-dev-restore.timer
```

The script has to be `755`: the git mode is `644`, and the units call it
directly.

- **Window:** five ticks in 04:00, 04:30, 05:00, 05:30 and 06:00 UTC. No
  `Persistent=`, no `RandomizedDelaySec` — a missed tick is not replayed hours
  later, and repeat ticks inside the window are cheap skips. The window sits
  after the off-site prune (03:30 UTC, `deploy/vps/offsite-backup/`), so
  rotation never deletes an archive a run is reading.
- **Two exit classes.** Skips (exit 0, no marker, no mail): no complete archive
  yet, lock held by the dev deploy, archive already applied, error marker
  present. Everything else (exit ≠ 0, a `die`, an abort by signal) writes the
  marker `~/.local/state/catchlogx-dev-restore/error` and sends **exactly one**
  mail per failed archive — from the exit trap, so failures before the swap and
  signals are covered too. Success is silent.
- **Mail** goes out as `noreply@catchlogx.graf.priv.at` to
  `georg@graf.priv.at`; override with `MAIL_TO`/`MAIL_FROM` in
  `~/.config/catchlogx-dev-restore/env` (read by the unit). It is best effort:
  a failing mail path is logged and changes nothing about the run's status —
  the marker, the stopped app and the journal are the primary signals. Delivery
  from `claw` is verified (`DECISIONS.md`, 2026-11-10); what was never proven
  is the local `sendmail` binary path out of a user unit.
- **Marker:** one failed archive must not be retried (and mailed) by every
  following tick, and a later tick must never drop the `clx_prev` that the
  failed run left. The marker therefore blocks **all** automatic runs until a
  manual run succeeds or the file is deleted; the dev deploy refuses to restart
  the app while it exists. `--force` alone does not remove it.
- **Lock:** the restore and the migrations/publish/restart/health part of the
  dev deploy take the same `flock` file. A restore that cannot get it within
  1800 s skips; the deploy fails loudly instead (it must not silently not
  deploy). **Until `deploy-dev.yml` is on `master`, the serialisation is
  one-sided** — the deploy does not take the lock yet, so only the restore
  waits (`PITFALLS.md`, `workflow_run` entry).

## Dev admin accounts (#239)

The restored `User` table holds production users only, so without this step the
students have no login on dev. The accounts live in a file **outside the repo**
(the repo is public, the file holds password hashes):

```
~/.config/catchlogx-dev-restore/dev-admins.tsv   # owner catchlogx, chmod 600
```

One account per line, **four tab-separated columns, all required**; lines
starting with `#` are comments:

```
# username	email	name	bcrypt-hash
jakob	jakob@example.org	Jakob Cezawa	$2b$10$...
```

- Upsert on `username`: role `ADMIN`, `isActive = true`, `isFirstLogin = true`.
  The first login after **every** re-seed therefore asks for a new password; the
  hash in the file is the initial password.
- A production user with the same username is overwritten on dev (only on dev).
- A production user with the same **e-mail** aborts the run (unique key) —
  `clx_prev` stays, a manual run restarts the app on the old database, an
  automatic run keeps it stopped and writes the marker (#248). Use a different
  address in the file.
- Use real addresses: the dev mail path works, so the password reset is usable.
- Mode other than 600/400, a malformed line or a hash that is not bcrypt
  aborts the run before the app is started.
- Override the path with `DEV_ADMINS_FILE=...` (e.g. for a dry test).

Create a hash (in a repo checkout, password read without echo and not left in
the shell history):

```sh
read -rs pw && node -e 'require("bcrypt").hash(process.argv[1],10).then(console.log)' "$pw"; unset pw
```

Each student sends only username, e-mail, name and the **hash**, never the
password. After changing the file, the accounts appear with the next restore
run (`--force` to apply the current archive again).

## Way back

A failed run leaves the app stopped on purpose; `clx_prev` is the database the
app served before. To go back to it:

```sh
psql -d postgres \
  -c 'DROP DATABASE IF EXISTS clx WITH (FORCE)' \
  -c 'ALTER DATABASE clx_prev RENAME TO clx'
systemctl --user start catchlogx.service
```

The error marker stays in place on purpose (it names the archive and the reason).
Delete it only after the state is understood — the next automatic run is a
retry of the same archive:

```sh
cat ~/.local/state/catchlogx-dev-restore/error
rm ~/.local/state/catchlogx-dev-restore/error
```

A successful run — manual or automatic — removes the marker itself.

## Prerequisites

- Plaintext archives from #192 (`catchlogx-backup` on the BOKU host). Before
  that change the archives were `*.tar.zst.age` and cannot be used here.
- The OS user `catchlogx` authenticates to PostgreSQL as the **DB role
  `catchlogx`**, created once as a superuser:

  ```sh
  sudo -u postgres psql -d postgres -c 'CREATE ROLE catchlogx LOGIN SUPERUSER'
  ```

  and mapped by `local all catchlogx peer` in `/etc/postgresql/16/main/pg_hba.conf`
  (the default `local all all scram-sha-256` would ask for a password). After
  the change: `systemctl reload postgresql@16-main`.
- **No OS sudo for `catchlogx` — this is the intended state, not a
  prerequisite to create.** `/etc/sudoers.d/catchlogx` and `-nginx-logs` are
  removed since 2026-11-10 (`PITFALLS.md`, `DECISIONS.md`); the app user has
  database superuser on the dev instance and no root rights. Counter-probes on
  the host:

  ```sh
  sudo -n true                                  # must fail: "a password is required"/not allowed
  sudo -l -U catchlogx                          # not allowed to run sudo
  loginctl show-user catchlogx -p Linger        # Linger=yes, so user timers survive reboot
  ```

  The script needs neither: it only uses `psql`/`pg_restore` as itself and
  `systemctl --user`.
- The Prisma CLI is not part of the standalone release. Install it once, pinned
  to the version in `package-lock.json`:
  ```sh
  npm i --prefix ~/tools/prisma-cli prisma@6.10.1
  ```
  Bump it when the repo bumps the major.

## Known limits

- **The dev deploy shares the lock but does not yet wait for it.** The block in
  `.github/workflows/deploy-dev.yml` that takes the `flock` only takes effect
  once that file is on `master` (`workflow_run` resolves the workflow from the
  default branch, `PITFALLS.md`). Until then a deploy inside 04:00–06:00 UTC can
  still run next to a restore; the restore side already waits and then skips.
- **A reboot restarts `catchlogx.service` even with an error marker present**
  (if the unit is enabled, which is not provable from this repo). The marker
  stops the nightly restore and the dev deploy, not systemd. After a failed
  nightly run, do the "Way back" step before rebooting `claw`.
- The restore brings production **data**, not the production schema: step 8
  migrates forward to whatever `dev` is deployed. A release with a migration
  that cannot run against the production data will fail here (`clx_prev` intact,
  the app **left stopped**, not restarted against a database it cannot serve).
- **The `Sampling.importId NOT NULL` block is history (2026-11-15, #210), not
  the current state.** Runs through again since the post-cutover data set;
  HANDOFF has the last documented green run. The rule it established stays: a
  release whose migration the restored data blocks leaves the app stopped and
  `clx_prev` in place. A re-seed then needs the **wipe route** in
  `deploy/prod/cutover/README.md` (§1 + "Phase 1c"): restore, then
  `TRUNCATE TABLE fish_catches, samplings, river_sites RESTART IDENTITY`, drop
  the `Uploads` rows/blobs, reload `fish_species` from `assets/species.json`,
  then migrate.
- A partially transferred upload can look like the newest archive. The
  candidate check (`.sha256` present and matching) makes the restore independent
  of the transfer's file name, but it cannot make an upload complete: while a
  set is in transit the tick skips. Worse, the `rrsync -no-overwrite` retry
  never repairs a leftover fragment (see `PITFALLS.md`) — that side is a
  follow-up outside #248.
- The failure mail is best effort (see "Automatic nightly restore"): a broken
  mail path leaves the marker and the stopped app, nothing else.

# Dev copy for your own machine (#235)

`export-dev-copy.sh` turns a production backup into a **sanitised dump** that
developers restore locally — no SSH to `claw`, no production credentials. It is
published as a release asset `dev-copy-<stamp>` in the **private data repo**
`georgernstgraf/CatchLogX-Data` (not in its Git tree: ~19 MB per copy, and the
data repo deliberately has no Git LFS).

## What is in the copy

| Table | Content |
|---|---|
| `fish_catches`, `samplings`, `river_sites`, `fish_species`, `Imports`, `FileBlob` (Excel originals), `TemplateFiles`, `UserQueries`, `QueryLog`, `_prisma_migrations` | complete |
| `User` | all rows (names, roles, e-mails, `isFirstLogin`), but **every `hashedPassword` is the dev password** |
| `Session`, `PasswordResets` | **structure only, no rows** — live tokens never leave production |

- **Dev password for every user: `catchlogx-dev`.** It is documented on
  purpose and protects nothing; it only lets you log in as any role. The bcrypt
  hash lives in `export-dev-copy.sh` (`DEV_PASSWORD_HASH`) — change both together.
- The `pg_stat_statements` extension (production monitoring) is dropped from the
  copy. Ownership and grants are stripped (`--no-owner --no-privileges`).
- `<stamp>` is the stamp of the production backup the copy was made from.
  `dev-copy-<stamp>.rowcounts.txt` holds the expected row counts of the copy.

## Restore (on your machine)

```sh
gh release download dev-copy-<stamp> -R georgernstgraf/CatchLogX-Data
sha256sum -c dev-copy-<stamp>.dump.zst.sha256 && zstd -d dev-copy-<stamp>.dump.zst
createdb clx && pg_restore -d clx --no-owner --no-privileges dev-copy-<stamp>.dump
```

These commands assume Linux, macOS, Git Bash or WSL. On plain Windows use the
Docker variant below, check the checksum in PowerShell with
`Get-FileHash -Algorithm SHA256 dev-copy-<stamp>.dump.zst` (compare with the
`.sha256` file) and unpack with `zstd.exe` (`winget install Facebook.zstd`).
Only this restore needs to run on developer machines — `export-dev-copy.sh`
itself runs on `claw` (Linux) only.

With the Docker Compose database (no local `psql` tools needed):

```sh
docker exec clx-postgres createdb -U clxadmin clx_copy
docker exec -i clx-postgres pg_restore -U clxadmin -d clx_copy --no-owner --no-privileges < dev-copy-<stamp>.dump
```

Then bring the schema to your checkout and start the app:

```sh
npx prisma migrate deploy   # with DATABASE_URL pointing at the restored DB
npm run dev                 # log in with any username + `catchlogx-dev`
```

Do **not** run `npm run db:init` / `seed:demo` on the copy — it already holds
data (the seed guard refuses anyway).

**Secrets are not in the dump — set them yourself** in `.env`:

- `DATABASE_URL` (and `SHADOW_DATABASE_URL` for `prisma migrate dev`)
- `NEXTAUTH_SECRET` — your own random value
- `READONLY_DB_PASSWORD` / `QUERY_DATABASE_URL` only for the SQL page
  (`npm run db:readonly-role` creates `clx_readonly` locally)
- `NODEMAILER_*` only if you need mails (password reset)

## Producing a copy (on `claw`, as `catchlogx`)

```sh
~/export-dev-copy.sh                  # newest ~/backups/*.tar.zst -> ~/dev-copy/
~/export-dev-copy.sh --release        # ... and publish it (needs `gh auth login`)
~/export-dev-copy.sh --force <archiv> # rebuild a specific archive
```

1. Verifies the archive against its `.sha256`, unpacks it into `/var/tmp`.
2. Restores `db.dump` into the **scratch database `clx_devcopy`** — the live dev
   database `clx` and `catchlogx.service` are never touched.
3. Compares every count in `rowcounts.txt` (incl. the `FileBlob` byte sum).
4. Sanitises in one transaction (empties `Session`/`PasswordResets`, sets every
   password hash, drops `pg_stat_statements`) and checks the result.
5. `pg_dump -Fc`, `zstd -19`, writes `dev-copy-<stamp>.dump.zst`,
   `.rowcounts.txt` and a `.sha256` over both into `~/dev-copy/`; drops the
   scratch database (also on failure, via the exit trap).
6. With `--release`: `gh release create dev-copy-<stamp>` in the data repo,
   skipped when the release already exists.

Idempotent: a second run for the same archive skips the build as long as the
existing files still match their checksum. If `gh` is not available on `claw`,
run without `--release`, copy the three files off the host and create the
release from a machine with `gh` (the script prints the command).

**Refresh:** manually, once a month after the backup probe. After the end of the
project (diploma thesis, ~June) no new copies are made; the last release
stays as reference.

Requirements are the same as for the re-seed above (DB role `catchlogx` with
`CREATEDB` or superuser via peer auth), plus `zstd` and the PostgreSQL 16 client
tools.
