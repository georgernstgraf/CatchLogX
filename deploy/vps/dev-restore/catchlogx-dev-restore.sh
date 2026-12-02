#!/usr/bin/env bash
# CatchLogX dev re-seed (#188): wipe the dev database `clx` and restore the
# newest production backup into it.
#
# Run on the dev VPS (`claw`) as the unprivileged user `catchlogx`:
#
#   ~/catchlogx-dev-restore.sh [--force] [<archiv>]
#
# No timer on purpose: this is a manual tool. It renames the live database to
# `clx_prev` first and drops it only after the app answers 200 again, so a
# failed run never leaves the dev instance without a database.
#
# The archives come from the production host over SSH (#192) and are plain
# tar.zst sets: db.dump, db.dump.list, rowcounts.txt, SHA256SUMS, env.age.
# `env.age` is ignored here - the dev instance keeps its own `.env`.

set -euo pipefail
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export PATH
umask 077
# Never inherit a caller's cwd (see the prune script).
cd /

BACKUP_DIR="${BACKUP_DIR:-$HOME/backups}"
STATE_DIR="${STATE_DIR:-$HOME/.local/state/catchlogx-dev-restore}"
STATE_FILE="$STATE_DIR/last-restored"
ENV_FILE="${ENV_FILE:-$HOME/repos/georgernstgraf/CatchLogX/.env}"
RELEASE_DIR="${RELEASE_DIR:-$HOME/current}"
PRISMA="${PRISMA:-$HOME/tools/prisma-cli/node_modules/.bin/prisma}"
DEV_ADMINS_FILE="${DEV_ADMINS_FILE:-$HOME/.config/catchlogx-dev-restore/dev-admins.tsv}"
DB="clx"
DB_PREV="clx_prev"
APP_URL="http://127.0.0.1:40873/"
PG_OWNER="clxadmin"

# systemctl --user needs the runtime dir when this runs from a plain
# `ssh claw '...'` (non-login shell).
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() { log "FEHLER: $*"; exit 1; }

force=0
want=""
for arg in "$@"; do
  case "$arg" in
    --force|-f) force=1 ;;
    --help|-h)  sed -n '2,15p' "$0"; exit 0 ;;
    -*)         die "unbekannte Option: $arg" ;;
    *)          want="$arg" ;;
  esac
done

tmp=""
app_stopped=0
app_healthy=0

cleanup() {
  local rc=$?
  if [ "$app_stopped" -eq 1 ] && [ "$app_healthy" -eq 0 ]; then
    log "App war gestoppt - starte sie wieder"
    systemctl --user start catchlogx.service || true
  fi
  [ -n "$tmp" ] && rm -rf -- "$tmp"
  exit "$rc"
}
trap cleanup EXIT

pg() {
  # $1 = database, rest = psql arguments. The OS user `catchlogx` maps to the
  # DB role `catchlogx` (SUPERUSER) via `local all catchlogx peer`; the objects
  # are created as clxadmin below. No sudo: the app user has no OS privileges
  # beyond its own home, only database superuser on this dev instance.
  local db="$1"; shift
  psql -X -q -v ON_ERROR_STOP=1 -w -d "$db" "$@"
}

# ---- preflight ---------------------------------------------------------------
# The role comes from pg_hba (`local all catchlogx peer`) and must be a
# superuser - DROP/CREATE DATABASE and `pg_restore --role=clxadmin` need it.
psql -w -d postgres -tAc 'select 1' >/dev/null 2>&1 \
  || die "keine Datenbankverbindung als $(id -un) - Rolle/peer-Regel in pg_hba.conf prüfen"
[ "$(psql -w -d postgres -tAc "select usesuper from pg_user where usename = current_user")" = "t" ] \
  || die "die DB-Rolle $(id -un) ist kein Superuser - Restore kann clx nicht ersetzen"

# ---- pick the archive -------------------------------------------------------
[ -d "$BACKUP_DIR" ] || die "$BACKUP_DIR fehlt"

archive="$want"
if [ -z "$archive" ]; then
  archive=$(find "$BACKUP_DIR" -maxdepth 1 -type f -name '*.tar.zst' -printf '%T@ %f\n' \
    | sort -rn | head -n1 | cut -d' ' -f2-)
fi
[ -n "$archive" ] || die "kein Klartext-Archiv in $BACKUP_DIR (noch keins angekommen?)"
[ -f "$BACKUP_DIR/$archive" ] || die "Archiv nicht gefunden: $BACKUP_DIR/$archive"

mkdir -p "$STATE_DIR"
exec 9>"$STATE_DIR/lock"
flock -n 9 || die "ein Restore läuft bereits"

if [ "$force" -eq 0 ] && [ -r "$STATE_FILE" ] && [ "$(cat "$STATE_FILE")" = "$archive" ]; then
  log "skip: $archive wurde bereits eingespielt (--force erzwingt einen Lauf)"
  exit 0
fi

log "Start: $archive"

# ---- verify + unpack --------------------------------------------------------
log "prüfe Prüfsumme"
( cd "$BACKUP_DIR" && sha256sum -c --quiet "$archive.sha256" ) \
  || die "Prüfsumme von $archive stimmt nicht - Transfer oder Platte prüfen"

tmp=$(mktemp -d /var/tmp/catchlogx-dev-restore.XXXXXX)
log "packe aus nach $tmp"
zstd -dc "$BACKUP_DIR/$archive" | tar -C "$tmp" -xf - || die "Archiv lässt sich nicht auspacken"
setdir=$(find "$tmp" -mindepth 1 -maxdepth 1 -type d | head -n1)
[ -n "$setdir" ] || die "Archiv enthält kein Satzverzeichnis"
[ -s "$setdir/db.dump" ] || die "kein db.dump im Archiv"
[ -s "$setdir/rowcounts.txt" ] || die "kein rowcounts.txt im Archiv"

# ---- swap the database ------------------------------------------------------
log "stoppe catchlogx.service"
systemctl --user stop catchlogx.service || die "App ließ sich nicht stoppen"
app_stopped=1

log "ersetze $DB (alt -> $DB_PREV)"
pg postgres -c "DROP DATABASE IF EXISTS \"$DB_PREV\" WITH (FORCE)"
pg postgres -c "ALTER DATABASE \"$DB\" RENAME TO \"$DB_PREV\""
pg postgres -c "CREATE DATABASE \"$DB\" OWNER $PG_OWNER TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C.UTF-8' LC_CTYPE 'C.UTF-8'"

log "spiele db.dump ein (Owner $PG_OWNER)"
# Read the dump through stdin: `postgres` cannot enter the 0700 temp directory
# of `catchlogx` (and the dump must not be world-readable in /var/tmp either).
pg_restore -w --exit-on-error --no-owner --no-privileges \
  --role="$PG_OWNER" -d "$DB" < "$setdir/db.dump" \
  || die "pg_restore fehlgeschlagen - $DB_PREV bleibt erhalten"

log "prüfe Zählwerte gegen rowcounts.txt"
while IFS= read -r line; do
  key="${line%%=*}"; expected="${line#*=}"
  if [ "$key" = "FileBlob.bytes" ]; then
    actual=$(pg "$DB" -tAc 'select coalesce(sum(length(data)),0) from "FileBlob"')
  else
    actual=$(pg "$DB" -tAc "select count(*) from \"$key\"")
  fi
  [ "$actual" = "$expected" ] \
    || die "Zählwert $key weicht ab: erwartet $expected, wiederhergestellt $actual"
done < "$setdir/rowcounts.txt"

# ---- bring the schema to the running release --------------------------------
# dev is usually ahead of production (the dump carries the production schema),
# so the migrations of the deployed release have to be applied - otherwise e.g.
# QueryLog is missing and the SQL page answers 500 (#121).
[ -x "$PRISMA" ] || die "Prisma-CLI fehlt: $PRISMA (npm i --prefix ~/tools/prisma-cli prisma@6.10.1)"
[ -r "$ENV_FILE" ] || die "$ENV_FILE fehlt"
[ -r "$RELEASE_DIR/prisma/schema.prisma" ] || die "$RELEASE_DIR/prisma/schema.prisma fehlt"
db_url=$(sed -n 's/^DATABASE_URL=//p' "$ENV_FILE" | head -n1)
# The env file quotes the value with double quotes; libpq/Prisma want it bare.
db_url="${db_url%$'\r'}"
db_url="${db_url%\"}"; db_url="${db_url#\"}"
db_url="${db_url%\'}"; db_url="${db_url#\'}"
[ -n "$db_url" ] || die "DATABASE_URL nicht in $ENV_FILE"

log "wende Migrationen des Releases $(basename "$(readlink -f "$RELEASE_DIR")") an"
# A release that is AHEAD of the restored schema can still be blocked by the
# restored DATA: `Sampling.importId NOT NULL` (#202) cannot be added while
# samplings exist. That is not a bug to paper over - the restored database is
# then a state the running release cannot serve, so the app must NOT be started
# (it would answer 500 on every page). Leave clx_prev alone and print the way
# out. See deploy/prod/cutover/README.md ("Phase 1c") for the wipe route.
if ! DATABASE_URL="$db_url" "$PRISMA" migrate deploy --schema "$RELEASE_DIR/prisma/schema.prisma"; then
  app_stopped=0
  log "FEHLER: prisma migrate deploy fehlgeschlagen - $DB_PREV bleibt erhalten, App bleibt gestoppt."
  log "Die wiederhergestellte DB passt nicht zum Release: Migrationen, die eine leere Tabelle"
  log "brauchen (Sampling.importId NOT NULL, #202), scheitern an den Produktionsdaten (23502/P3018)."
  log "Zwei Wege:"
  log "  (a) zurueckrollen:"
  log "      psql -d postgres -c 'DROP DATABASE IF EXISTS clx WITH (FORCE)' -c 'ALTER DATABASE clx_prev RENAME TO clx'"
  log "      systemctl --user start catchlogx.service"
  log "  (b) Fischdaten wipen und dann migrieren (deploy/prod/cutover/README.md, Abschnitt 1):"
  log "      TRUNCATE TABLE fish_catches, samplings, river_sites RESTART IDENTITY;"
  log "      Uploads loeschen, fish_species leeren + scripts/demo/insert-fish.ts, dann dieser Schritt erneut."
  die "prisma migrate deploy fehlgeschlagen"
fi

# ---- read-only role back into shape (#121) ----------------------------------
log "setze clx_readonly neu (Whitelist)"
pg "$DB" -c 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM clx_readonly'
pg "$DB" -c 'GRANT USAGE ON SCHEMA public TO clx_readonly'
pg "$DB" -c 'GRANT SELECT ON fish_catches, samplings, river_sites, fish_species TO clx_readonly'

# The dump carries `CREATE EXTENSION pg_stat_statements`, and the extension's own
# install script grants SELECT on its views to PUBLIC — a restore silently re-opens
# the query text of every role. `REVOKE … FROM clx_readonly` above does not touch a
# PUBLIC grant, so this has to be its own step (#187, observed after the 2026-11-10
# re-seed). Guarded because a dump without the extension must not abort the restore.
log "schliesse pg_stat_statements-Views fuer PUBLIC"
pg "$DB" -c "DO \$\$
BEGIN
  IF to_regclass('public.pg_stat_statements') IS NOT NULL THEN
    EXECUTE 'REVOKE SELECT ON pg_stat_statements FROM PUBLIC';
  END IF;
  IF to_regclass('public.pg_stat_statements_info') IS NOT NULL THEN
    EXECUTE 'REVOKE SELECT ON pg_stat_statements_info FROM PUBLIC';
  END IF;
END
\$\$;"

# ---- dev admin accounts for the diploma team (#239) -------------------------
# The restored `User` table holds production users only, so the students would
# have no login on dev. Their accounts come from a file OUTSIDE the repo (no
# hashes in this public repo), one account per line, tab-separated:
#
#   username<TAB>email<TAB>name<TAB>bcrypt-hash
#
# All four columns are required (consecutive tabs collapse under IFS), lines
# starting with `#` are comments.
# Upsert on `username`: role ADMIN, active, and `isFirstLogin = true`, so the
# first login after every re-seed forces a new password. A missing file skips
# the step; a malformed one aborts the run (clx_prev stays, see cleanup).
if [ ! -e "$DEV_ADMINS_FILE" ]; then
  log "keine $DEV_ADMINS_FILE - lege keine Dev-Admin-Accounts an"
else
  [ -f "$DEV_ADMINS_FILE" ] && [ -r "$DEV_ADMINS_FILE" ] \
    || die "$DEV_ADMINS_FILE ist keine lesbare Datei"
  case "$(stat -c %a "$DEV_ADMINS_FILE")" in
    600|400) ;;
    *) die "$DEV_ADMINS_FILE muss Modus 600 haben (enthält Passwort-Hashes)" ;;
  esac
  n=0
  while IFS=$'\t' read -r a_user a_email a_name a_hash a_extra || [ -n "$a_user" ]; do
    a_user="${a_user%$'\r'}"
    case "$a_user" in ''|'#'*) continue ;; esac
    a_hash="${a_hash%$'\r'}"
    [ -z "${a_extra:-}" ] || die "$DEV_ADMINS_FILE: zu viele Spalten bei $a_user"
    [ -n "$a_name" ] || die "$DEV_ADMINS_FILE: Name fehlt bei $a_user"
    [[ "$a_user" =~ ^[A-Za-z0-9._-]+$ ]] || die "$DEV_ADMINS_FILE: ungültiger Username '$a_user'"
    [[ "$a_email" =~ ^[^@[:space:]]+@[^@[:space:]]+$ ]] || die "$DEV_ADMINS_FILE: ungültige E-Mail bei $a_user"
    [[ "$a_hash" =~ ^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$ ]] || die "$DEV_ADMINS_FILE: kein bcrypt-Hash bei $a_user"
    # Values travel as psql variables (:'x' quotes them) - never spliced into SQL.
    # updatedAt/id have no DB default (Prisma sets them), so they are set here.
    pg "$DB" -v u="$a_user" -v e="$a_email" -v nm="$a_name" -v h="$a_hash" <<'SQL' \
      || die "Dev-Admin $a_user ließ sich nicht anlegen (E-Mail schon von einem anderen User belegt?)"
INSERT INTO "User" (id, username, "hashedPassword", name, email, role, "isActive", "isFirstLogin", "createdAt", "updatedAt")
VALUES ('devadmin-' || gen_random_uuid(), :'u', :'h', :'nm', :'e', 'ADMIN', true, true, now(), now())
ON CONFLICT (username) DO UPDATE SET
  "hashedPassword" = EXCLUDED."hashedPassword",
  name             = EXCLUDED.name,
  email            = EXCLUDED.email,
  role             = 'ADMIN',
  "isActive"       = true,
  "isFirstLogin"   = true,
  "updatedAt"      = now();
SQL
    n=$((n + 1))
  done < "$DEV_ADMINS_FILE"
  log "Dev-Admin-Accounts angelegt/aktualisiert: $n"
fi

# ---- start, check, drop the old copy ---------------------------------------
log "starte catchlogx.service"
systemctl --user start catchlogx.service
ok=0
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null --max-time 5 "$APP_URL"; then ok=1; break; fi
  sleep 1
done
[ "$ok" -eq 1 ] || die "Health-Check auf $APP_URL fehlgeschlagen - $DB_PREV bleibt erhalten"
app_healthy=1

pg postgres -c "DROP DATABASE IF EXISTS \"$DB_PREV\" WITH (FORCE)"
printf '%s\n' "$archive" > "$STATE_FILE"

log "fertig: $archive eingespielt ($(pg "$DB" -tAc 'select count(*) from fish_catches') Fänge, $(pg "$DB" -tAc 'select count(*) from "FileBlob"') Blobs, $(pg "$DB" -tAc 'select count(*) from _prisma_migrations') Migrationen)"
