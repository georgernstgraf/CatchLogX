#!/usr/bin/env bash
# CatchLogX dev re-seed (#188): wipe the dev database `clx` and restore the
# newest COMPLETE production backup into it.
#
# Run on the dev VPS (`claw`) as the unprivileged user `catchlogx`:
#
#   ~/catchlogx-dev-restore.sh [--force] [<archive>]    # by hand
#   ~/catchlogx-dev-restore.sh --auto                   # unattended (#248)
#
# `--auto` is what `catchlogx-dev-restore.timer` runs. It is the same restore
# with a different failure policy: no complete archive yet, the lock held by a
# dev deploy, or a leftover error marker end the run with exit 0 and do
# nothing. EVERY other failure writes the marker
# `~/.local/state/catchlogx-dev-restore/error`, sends exactly one mail, and
# never starts the app on a database it has not verified. The marker blocks
# all further automatic runs until a manual run succeeds or it is deleted;
# meanwhile the dev deploy refuses to restart the app as well.
#
# A run renames the live database to `clx_prev` first and drops it only after
# the app answers 200 again, so a failed run keeps the previous database. The
# way back is in `deploy/vps/dev-restore/README.md`.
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
ERROR_FILE="$STATE_DIR/error"
LOCK_FILE="$STATE_DIR/lock"
ENV_FILE="${ENV_FILE:-$HOME/repos/georgernstgraf/CatchLogX/.env}"
RELEASE_DIR="${RELEASE_DIR:-$HOME/current}"
PRISMA="${PRISMA:-$HOME/tools/prisma-cli/node_modules/.bin/prisma}"
DEV_ADMINS_FILE="${DEV_ADMINS_FILE:-$HOME/.config/catchlogx-dev-restore/dev-admins.tsv}"
MAIL_TO="${MAIL_TO-georg@graf.priv.at}"
MAIL_FROM="${MAIL_FROM:-noreply@catchlogx.graf.priv.at}"
SENDMAIL="${SENDMAIL:-/usr/sbin/sendmail}"
# Lock wait in seconds. Deliberately below TimeoutStartSec=1h of the service
# unit, so a contended lock ends in a skip instead of a systemd kill. The dev
# deploy publishes and restarts under the same lock file (deploy-dev.yml).
LOCK_TIMEOUT="${LOCK_TIMEOUT:-1800}"
DB="clx"
DB_PREV="clx_prev"
APP_URL="http://127.0.0.1:40873/"
PG_OWNER="clxadmin"

# systemctl --user needs the runtime dir when this runs from a plain
# `ssh claw '...'` (non-login shell).
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
die() { log "FEHLER: $*"; exit 1; }

usage() {
  sed -n '2,29p' "$0"
}

pg() {
  # $1 = database, rest = psql arguments. The OS user `catchlogx` maps to the
  # DB role `catchlogx` (SUPERUSER) via `local all catchlogx peer`; the objects
  # are created as clxadmin below. No sudo: the app user has no OS privileges
  # beyond its own home, only database superuser on this dev instance.
  local db="$1"; shift
  psql -X -q -v ON_ERROR_STOP=1 -w -d "$db" "$@"
}

# Read-only probe used by the exit trap; must never fail the trap.
db_exists() {
  local n
  n=$(psql -X -q -w -d postgres -tAc "select count(*) from pg_database where datname = '$1'" 2>/dev/null) || return 1
  [ "${n:-0}" -gt 0 ]
}

# 0 = checksum verified, 1 = no .sha256, 2 = mismatch. A partially transferred
# upload appears under its final name (`rsync -c --partial`, backup.sh) and can
# be the newest file in the directory, so the caller must treat 1 and 2 as
# "still in transit" instead of "this is the archive to restore".
sha_state() {
  local a="$1"
  [ -f "$BACKUP_DIR/$a.sha256" ] || return 1
  ( cd "$BACKUP_DIR" && sha256sum -c --quiet "$a.sha256" ) >/dev/null 2>&1 || return 2
  return 0
}

# Atomic (tmp + mv), so a reader never sees a half-written marker.
write_marker() {
  local reason="$1" f
  mkdir -p "$STATE_DIR" 2>/dev/null || { log "WARNUNG: $STATE_DIR fehlt - kein Fehler-Marker"; return 0; }
  f="$ERROR_FILE.tmp.$$"
  if { printf 'archive=%s\n' "${archive:-unknown}"
    printf 'time=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    printf 'reason=%s\n' "$reason"
    printf 'previous_db=%s\n' "$DB_PREV"
    printf 'note=%s\n' "auto runs stay blocked until a manual run succeeds or this file is deleted"
    printf 'back_out=%s\n' "deploy/vps/dev-restore/README.md, section 'Way back'"
  } > "$f"; then
    mv -f -- "$f" "$ERROR_FILE" || { rm -f -- "$f"; log "WARNUNG: Fehler-Marker ließ sich nicht schreiben"; }
  else
    rm -f -- "$f"
    log "WARNUNG: Fehler-Marker ließ sich nicht schreiben"
  fi
}

# Best effort on purpose (#248, F2): the marker, the stopped app and the journal
# are the primary signals. A broken mail path must not turn a failure into a
# different failure, and exactly one mail goes out per failed archive.
notify_failure() {
  local rc="$1"
  [ "$mode" = "auto" ] || return 0
  [ "$mail_sent" -eq 0 ] || return 0
  mail_sent=1
  if [ -z "$MAIL_TO" ]; then
    log "kein MAIL_TO gesetzt - keine Fehlmail"
    return 0
  fi
  if [ ! -x "$SENDMAIL" ]; then
    log "WARNUNG: $SENDMAIL fehlt - keine Fehlmail"
    return 0
  fi
  {
    printf 'To: %s\n' "$MAIL_TO"
    printf 'From: %s\n' "$MAIL_FROM"
    printf 'Subject: [CatchLogX dev] naechtlicher Restore fehlgeschlagen\n'
    printf 'Content-Type: text/plain; charset=utf-8\n'
    printf '\n'
    printf 'Der automatische Dev-Restore auf %s ist gescheitert.\n\n' "$(hostname)"
    printf 'Archiv:   %s\n' "${archive:-unbekannt}"
    printf 'Zeit:     %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    printf 'Exit:     %s\n' "$rc"
    printf 'Marker:   %s\n' "$ERROR_FILE"
    printf 'Vorherige DB: %s\n\n' "$DB_PREV"
    printf 'Weitere Auto-Laeufe sind gesperrt, bis der Marker weg ist. Ist die App\n'
    printf 'gestoppt und %s vorhanden, beschreibt\n' "$DB_PREV"
    printf 'deploy/vps/dev-restore/README.md (Abschnitt "Way back") den Rueckweg.\n\n'
    printf 'Journal: journalctl --user -u catchlogx-dev-restore.service\n'
  } | "$SENDMAIL" -t \
    || log "WARNUNG: Fehlmail an $MAIL_TO ließ sich nicht einliefern (Status bleibt)"
  return 0
}

mode="manual"   # manual | auto
force=0
want=""
archive=""
tmp=""
app_stopped=0
app_healthy=0
swapped=0       # 1 = clx was renamed to clx_prev, i.e. `clx` is not the old DB anymore
mail_sent=0

cleanup() {
  local rc=$?
  trap - EXIT
  [ -n "$tmp" ] && rm -rf -- "$tmp"

  # The assignment below the RENAME can be missed (failure between the two
  # statements), so the catalog is a second source of truth for "swapped".
  if [ "$swapped" -eq 0 ] && [ "$app_stopped" -eq 1 ] && db_exists "$DB_PREV"; then
    swapped=1
  fi

  if [ "$mode" = "auto" ] && [ "$swapped" -eq 1 ] && [ "$rc" -ne 0 ]; then
    # Fail-safe (#248): a database that failed verification must not serve,
    # not even when the script had already started the app for the health
    # check. `stop` is idempotent.
    log "Lauf gescheitert nach dem DB-Tausch - App bleibt gestoppt, $DB_PREV bleibt erhalten"
    systemctl --user stop catchlogx.service || true
  elif [ "$app_stopped" -eq 1 ] && [ "$app_healthy" -eq 0 ]; then
    log "App war gestoppt - starte sie wieder"
    systemctl --user start catchlogx.service || true
  fi

  if [ "$mode" = "auto" ] && [ "$rc" -ne 0 ]; then
    write_marker "exit=$rc"
    notify_failure "$rc"
  fi
  exit "$rc"
}
trap cleanup EXIT
# `trap … EXIT` alone does not cover a signal that terminates the shell
# (systemd sends SIGTERM on `stop`, #248 probe 2). Route them through exit so
# the cleanup - marker, mail, app state - runs with a non-zero status.
trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP

for arg in "$@"; do
  case "$arg" in
    --auto)     mode=auto ;;
    --force|-f) force=1 ;;
    --help|-h)  usage; exit 0 ;;
    -*)         die "unbekannte Option: $arg" ;;
    *)          [ -z "$want" ] || die "mehr als ein Archiv angegeben: $want $arg"; want="$arg" ;;
  esac
done

# An unattended run has no caller to sort out the combination, and --force over
# an archive nobody chose is exactly the "restore the half-transferred file"
# case the mode is meant to prevent.
if [ "$mode" = "auto" ] && { [ "$force" -eq 1 ] || [ -n "$want" ]; }; then
  die "--auto ist mit --force und mit einem expliziten Archiv unverträglich"
fi

# The marker check runs before anything else in auto mode: one failed archive
# must not be retried (and mailed) by every following tick, and a later tick
# must never touch `clx_prev` that a failed run left behind. A manual run
# ignores the marker on purpose - it is the way out.
mkdir -p "$STATE_DIR"
if [ "$mode" = "auto" ] && [ -e "$ERROR_FILE" ]; then
  log "gesperrt: $ERROR_FILE existiert - kein Auto-Lauf bis zur manuellen Klärung"
  log "  $(tr '\n' ' ' < "$ERROR_FILE")"
  exit 0
fi

# ---- preflight ---------------------------------------------------------------
# The role comes from pg_hba (`local all catchlogx peer`) and must be a
# superuser - DROP/CREATE DATABASE and `pg_restore --role=clxadmin` need it.
psql -w -d postgres -tAc 'select 1' >/dev/null 2>&1 \
  || die "keine Datenbankverbindung als $(id -un) - Rolle/peer-Regel in pg_hba.conf prüfen"
[ "$(psql -w -d postgres -tAc "select usesuper from pg_user where usename = current_user")" = "t" ] \
  || die "die DB-Rolle $(id -un) ist kein Superuser - Restore kann clx nicht ersetzen"

# A leftover `clx_prev` without a marker means a manual run stopped halfway (or
# was reverted by hand). Auto mode must not overwrite that anchor - the state
# needs a human look first.
if [ "$mode" = "auto" ] && db_exists "$DB_PREV"; then
  log "skip: $DB_PREV existiert und kein Fehler-Marker - halbfertiger Zustand eines Handlaufs, Handlauf nötig"
  exit 0
fi

# ---- pick the archive -------------------------------------------------------
[ -d "$BACKUP_DIR" ] || die "$BACKUP_DIR fehlt"

if [ -n "$want" ]; then
  archive="$want"
else
  # Newest first, but only an archive whose `.sha256` exists AND matches is
  # complete; a `rsync --partial` fragment is newer than the last good set.
  while IFS= read -r cand; do
    [ -n "$cand" ] || continue
    st=0; sha_state "$cand" || st=$?
    case "$st" in
      0) archive="$cand"; break ;;
      1) log "überspringe $cand: keine .sha256 (Transfer läuft noch?)" ;;
      *) log "überspringe $cand: Prüfsumme weicht ab (Transfer läuft noch?)" ;;
    esac
  done < <(find "$BACKUP_DIR" -maxdepth 1 -type f -name '*.tar.zst' -printf '%T@ %f\n' \
    | sort -rn | cut -d' ' -f2-)
fi

if [ -z "$archive" ]; then
  if [ "$mode" = "auto" ]; then
    log "skip: kein vollständiges Archiv in $BACKUP_DIR - nächster Tick versucht es erneut"
    exit 0
  fi
  die "kein Klartext-Archiv in $BACKUP_DIR (noch keins angekommen?)"
fi
[ -f "$BACKUP_DIR/$archive" ] || die "Archiv nicht gefunden: $BACKUP_DIR/$archive"

mkdir -p "$STATE_DIR"
exec 9>"$LOCK_FILE"
if [ "$mode" = "auto" ]; then
  # The dev deploy holds the same lock (#248). Contention is a skip, never a
  # failure: the deploy wins and the next tick takes its turn.
  if ! flock -w "$LOCK_TIMEOUT" 9; then
    log "skip: $LOCK_FILE seit ${LOCK_TIMEOUT}s belegt (Dev-Deploy läuft) - nächster Tick"
    exit 0
  fi
else
  # Interactive runs must not look like success when they did not restore.
  log "warte auf $LOCK_FILE (Dev-Deploy oder zweiter Restore)"
  flock -w "$LOCK_TIMEOUT" 9 \
    || die "$LOCK_FILE seit ${LOCK_TIMEOUT}s belegt - Dev-Deploy oder zweiter Restore läuft"
fi

if [ "$force" -eq 0 ] && [ -r "$STATE_FILE" ] && [ "$(cat "$STATE_FILE")" = "$archive" ]; then
  log "skip: $archive wurde bereits eingespielt (--force erzwingt einen Lauf)"
  exit 0
fi

log "Start: $archive ($mode)"

# ---- verify + unpack --------------------------------------------------------
log "prüfe Prüfsumme"
st=0; sha_state "$archive" || st=$?
case "$st" in
  0) ;;
  1)
    if [ "$mode" = "auto" ]; then
      log "skip: $archive hat keine .sha256 - Transfer läuft noch"
      exit 0
    fi
    die "$archive hat keine .sha256 - Transfer unvollständig"
    ;;
  *)
    if [ "$mode" = "auto" ]; then
      log "skip: Prüfsumme von $archive stimmt nicht - Transfer läuft noch"
      exit 0
    fi
    die "Prüfsumme von $archive stimmt nicht - Transfer oder Platte prüfen"
    ;;
esac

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
# Directly after the RENAME: from here on `clx` is not the database the app was
# serving, and a failure before CREATE DATABASE means there is no `clx` at all -
# which is precisely the state the trap must not try to serve.
swapped=1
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
# Only a successful run clears the marker - neither `--force` alone, a skip, nor
# the manual `clx_prev` rename in the README (#248, F6).
if [ -e "$ERROR_FILE" ]; then
  rm -f -- "$ERROR_FILE"
  log "Fehler-Marker entfernt (erfolgreicher Lauf)"
fi

log "fertig: $archive eingespielt ($(pg "$DB" -tAc 'select count(*) from fish_catches') Fänge, $(pg "$DB" -tAc 'select count(*) from "FileBlob"') Blobs, $(pg "$DB" -tAc 'select count(*) from _prisma_migrations') Migrationen)"
