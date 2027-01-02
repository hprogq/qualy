#!/bin/sh
# Puts a demonstration deployment back to its baseline.
#
#   deploy/demo/restore.sh [--keep-sign-in] [baseline-dir]
#
# Runs from anywhere: it drives deploy/compose.yaml beside this script's
# directory, with that directory's .env. The baseline directory (default
# /opt/qualy/demo-baseline) holds qualy-demo.dump and storage.tar.gz, made by
# `pnpm demo:snapshot`. Also the first import: with only postgres up, it
# creates everything else.
#
# The order keeps the site up for as long as it can and never half-restored:
#
#   1. the dump goes into a scratch database while the server still serves
#   2. the server stops (the edge shows its maintenance page)
#   3. the scratch database takes the live one's name; the live one is kept
#      as <name>_previous until the next restore
#   4. the attachments are unpacked beside the old ones, then swapped in
#   5. the release's migrations bring the baseline up to the running image
#   6. the five accounts that sign in with a password - the administrator
#      and the four demonstration people - are given this deployment's own
#      passwords, from .env: a baseline carries the ones it was generated
#      with, and those are not this deployment's
#   7. the serving color starts again (the first import starts blue), and
#      the script waits for it
#
# Before the database swap, a failure restarts the previously serving color.
# After the swap begins, the failed step is reported for a retry.
#
# --keep-sign-in keeps the ways in this deployment was given after the
# baseline: its entrances (order, names, icons, audience, service settings),
# their sealed secrets and the stored images their icons name. The scratch
# database is migrated before the server stops. Once stopped, its sign-in
# configuration is copied from one database snapshot. Nothing done through those
# entrances carries over: identity bindings, sessions, sign-in records,
# users added since and email verification are the baseline's.
set -eu

here=$(cd "$(dirname "$0")/.." && pwd)
. "$here/lib.sh"
. "$here/demo/domain.sh"
baseline=/opt/qualy/demo-baseline
keep_sign_in=false
for argument in "$@"; do
  case "$argument" in
    --keep-sign-in) keep_sign_in=true ;;
    -*) refuse "unknown option $argument" ;;
    *) baseline=$argument ;;
  esac
done

# The database commands run inside the postgres container, which already
# knows the deployment's user and database: .env is compose's to read, and a
# value in it (a sender like `Name <addr>`) need not be valid shell.
in_postgres() {
  compose exec -T postgres sh -c "$1"
}

# Only the two account-check scalars use this dotenv subset. Other deployment
# settings keep lib.sh semantics. No shell evaluation or multiline values.
baseline_scalar() {
  env_get "$1" | env LC_ALL=C awk '
  {
    if (NR != 1) exit 1
    sub(/^[ \t\r]+/, "")
    quote = substr($0, 1, 1)
    if (quote == "\"" || quote == sprintf("%c", 39)) {
      value = substr($0, 2)
      closing = index(value, quote)
      if (closing == 0 || substr(value, closing + 1) !~ /^[ \t\r]*(#.*)?$/) exit 1
      $0 = substr(value, 1, closing - 1)
    } else {
      sub(/#.*/, "")
      sub(/[ \t\r]+$/, "")
    }
    print
  }
  '
}

[ -f "$env_file" ] || refuse "no $env_file"
[ -f "$baseline/qualy-demo.dump" ] || refuse "no $baseline/qualy-demo.dump"
[ -f "$baseline/storage.tar.gz" ] || refuse "no $baseline/storage.tar.gz"
# Match tools/demo/accounts.ts without depending on source files in the
# release image. The domain names accounts already in the dump; it never
# renames them and is independent of QUALY_PUBLIC_URL and QUALY_MAIL_FROM.
demo_email_domain=$(baseline_scalar QUALY_DEMO_EMAIL_DOMAIN) ||
  refuse "QUALY_DEMO_EMAIL_DOMAIN must be a single-line dotenv scalar"
demo_email_domain=$(printf '%s' "$demo_email_domain" | email_domain) || refuse "QUALY_DEMO_EMAIL_DOMAIN must be a valid ASCII email domain (at most 238 characters)"
[ -n "$demo_email_domain" ] || refuse "set QUALY_DEMO_EMAIL_DOMAIN in $env_file to the baseline's email domain"
# the tenant the baseline is of, by the slug it has in the dump
demo_tenant=$(baseline_scalar QUALY_DEMO_TENANT) ||
  refuse "QUALY_DEMO_TENANT must be a single-line dotenv scalar"
[ -n "$demo_tenant" ] ||
  refuse "set QUALY_DEMO_TENANT in $env_file to the slug of the baseline's tenant (dlufl; default in a baseline from before tenants had addresses)"
printf '%s' "$demo_tenant" | grep -Eqx '[a-z0-9]+(-[a-z0-9]+)*' ||
  refuse "QUALY_DEMO_TENANT must be a slug: lowercase letters, digits and hyphens"
# Who signs in with a password in the baseline, and which variable keeps
# the password this deployment gives them.
ACCOUNTS="admin@$demo_email_domain QUALY_BASELINE_PASSWORD_ADMIN
student@$demo_email_domain QUALY_BASELINE_PASSWORD_STUDENT
class-lead@$demo_email_domain QUALY_BASELINE_PASSWORD_CLASS_LEAD
counsellor@$demo_email_domain QUALY_BASELINE_PASSWORD_COUNSELLOR
lead@$demo_email_domain QUALY_BASELINE_PASSWORD_LEAD"
# Two more a baseline may hold, which take a password of these: the teacher
# whose account was closed, and the administrator of the company beside the
# school. A baseline from before there were any has neither.
OTHERS="$demo_tenant retired@$demo_email_domain QUALY_BASELINE_PASSWORD_COUNSELLOR
example-works admin@$demo_email_domain QUALY_BASELINE_PASSWORD_ADMIN"
# every password is there before the site goes down, not found missing after
unset_passwords=$(printf '%s\n' "$ACCOUNTS" | while read -r email variable; do
  [ -n "$(env_get "$variable")" ] || printf '%s ' "$variable"
done)
[ -z "$unset_passwords" ] || refuse "set these in $env_file first: $unset_passwords"
# One deployment step at a time - two restores would drop each other's
# scratch database, and an upgrade beside one would move the edge under it -
# and the record of what serves checked against the edge first (lib.sh), a
# stopped color included: a reset that stopped halfway is finished by
# running it again.
take_lock
step="starting"
active=
restart_on_failure=false
swap_started=false
finish() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "restore failed while $step" >&2
    if [ "$restart_on_failure" = true ] && [ "$swap_started" = false ]; then
      if compose up -d $(color_services "$active") &&
        wait_ready "$(color_address "$active")" "$(setting QUALY_READY_TIMEOUT 180)"; then
        echo "the original database is serving again" >&2
      else
        echo "the original database is intact, but $active did not return to service" >&2
      fi
    elif [ "$swap_started" = true ]; then
      echo "run the restore again to finish" >&2
    fi
  fi
  release_lock
}
trap finish EXIT
reconcile --stopped-ok
# Reconcile can repair both the serving color and the release under the lock.
# All subsequent jobs must use that same observed release.
release=$(env_get QUALY_RELEASE)
[ -n "$release" ] || refuse "no QUALY_RELEASE in $env_file: which release runs the baseline?"
active=$(env_get QUALY_ACTIVE_COLOR)

step="starting the database"
compose up -d --wait postgres

step="restoring the dump into a scratch database"
echo "$step"
in_postgres 'dropdb -U "$POSTGRES_USER" --if-exists --force "${POSTGRES_DB}_restore" &&
  createdb -U "$POSTGRES_USER" "${POSTGRES_DB}_restore"'
compose exec -T postgres sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "${POSTGRES_DB}_restore" --no-owner --no-acl --exit-on-error' \
  < "$baseline/qualy-demo.dump"

step="checking the baseline's account domain"
baseline_account_count=$(compose exec -T postgres sh -c '
  psql -U "$POSTGRES_USER" -d "${POSTGRES_DB}_restore" -XAt -v ON_ERROR_STOP=1 \
    -v email_domain="$1" -v tenant_slug="$2"' sh "$demo_email_domain" "$demo_tenant" <<'SQL'
select count(*) as baseline_account_count
from users u join tenants t on t.id = u.tenant_id
where t.slug = :'tenant_slug' and u.deleted_at is null
  and u.email in (
    'admin@' || :'email_domain', 'student@' || :'email_domain',
    'class-lead@' || :'email_domain', 'counsellor@' || :'email_domain',
    'lead@' || :'email_domain'
  );
SQL
) || refuse "could not verify the baseline's accounts; the serving color has not been stopped"
[ "$baseline_account_count" = 5 ] ||
  refuse "baseline accounts do not match QUALY_DEMO_EMAIL_DOMAIN and QUALY_DEMO_TENANT; the serving color has not been stopped"

stop_serving() {
  step="stopping the serving color"
  echo "$step"
  if [ -n "$active" ]; then
    if running_release "$active" > /dev/null; then restart_on_failure=true; fi
    compose stop -t 40 $(color_services "$active")
  fi
}

keep_local_keys=
if [ "$keep_sign_in" = true ]; then
  step="migrating the scratch database to $release"
  echo "$step"
  # the deploy job, pointed at the scratch database: the copy below needs
  # the live schema on both sides, and a migration that fails here fails
  # while the site still serves
  QUALY_RELEASE=$release compose run --rm --no-deps -T --entrypoint sh migrate -c '
    DATABASE_URL=$(node -e "
      const url = new URL(process.env.DATABASE_URL)
      url.pathname = \"/\" + process.env.POSTGRES_DB + \"_restore\"
      process.stdout.write(url.href)
    ")
    export DATABASE_URL
    exec node apps/cli/src/main.ts deploy'

  stop_serving
  step="carrying this deployment's sign-in configuration over"
  echo "$step"
  compose exec -T postgres sh -s < "$here/demo/copy-sign-in.sh"
  compose exec -T postgres sh -c \
    'psql -U "$POSTGRES_USER" -d "${POSTGRES_DB}_restore" -Xq -v ON_ERROR_STOP=1' \
    < "$here/demo/keep-sign-in.sql"
  # an image kept on the local backend lives in the storage volume, which
  # the baseline's is about to replace: its file goes along
  keep_local_keys=$(in_postgres 'psql -U "$POSTGRES_USER" -d "${POSTGRES_DB}_restore" -XAtq \
    -v ON_ERROR_STOP=1 -c "select a.storage_key from storage_attachments a
      where a.backend = '\''local'\'' and a.id::text in (
        select jsonb_path_query(icon, '\''lax \$.*.attachmentId'\'') #>> '\''{}'\''
          from auth_providers where deleted_at is null)"')
  for key in $keep_local_keys; do
    printf '%s' "$key" |
      grep -Eqx 'attachments/[0-9a-f-]{36}/[0-9a-f-]{36}' ||
      refuse "a kept icon is stored under an unexpected key"
  done
  step="saving and checking the kept local icons"
  echo "$step"
  compose run --rm --no-deps -T --user 0:0 --entrypoint sh \
    -e QUALY_KEEP_KEYS="$keep_local_keys" tools -s prepare /var/lib/qualy/storage \
    < "$here/demo/restore-storage.sh"
else
  step="checking for an unfinished kept-icon restore"
  compose run --rm --no-deps -T --user 0:0 --entrypoint sh tools \
    -s check /var/lib/qualy/storage < "$here/demo/restore-storage.sh"
  stop_serving
fi

swap_started=true
step="swapping the restored database in"
echo "$step"
compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 \
  -v live="$POSTGRES_DB" -v previous="${POSTGRES_DB}_previous" -v restored="${POSTGRES_DB}_restore"' <<'SQL'
select pg_terminate_backend(pid) from pg_stat_activity
 where datname in (:'live', :'previous') and pid <> pg_backend_pid();
drop database if exists :"previous";
select exists (select 1 from pg_database where datname = :'live') as has_live \gset
\if :has_live
alter database :"live" rename to :"previous";
\endif
alter database :"restored" rename to :"live";
SQL

step="restoring the attachments"
echo "$step"
# The server image, as root, on the storage volume: the volume is found by
# its role in compose.yaml rather than by a project-prefixed name.
compose run --rm --no-deps -T --user 0:0 --entrypoint sh \
  -e QUALY_KEEP_KEYS="$keep_local_keys" -v "$baseline:/in:ro" tools \
  -s swap /var/lib/qualy/storage /in/storage.tar.gz < "$here/demo/restore-storage.sh"
compose run --rm --no-deps -T --user 0:0 --entrypoint sh tools -c \
  'chown -R 1000:1000 /var/lib/qualy/storage'

step="applying the release's migrations"
echo "$step"
deploy_job "$release"

# the baseline is a dump of a database that never had the statement
# statistics; a deployment that counts them goes on counting
step="installing the statement statistics where they are loaded"
echo "$step"
"$here/query-stats.sh" install

step="giving the imported accounts this deployment's passwords"
echo "$step"
# the password never leaves the container's own environment: the command is
# told which variable holds it
printf '%s\n' "$ACCOUNTS" | while read -r email variable; do
  compose run --rm --no-deps -T tools \
    node apps/cli/src/main.ts auth set-password --tenant "$demo_tenant" \
    --email "$email" --from-env "$variable" < /dev/null
done
printf '%s\n' "$OTHERS" | while read -r tenant email variable; do
  there=$(compose exec -T postgres sh -c '
    psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -XAt -v ON_ERROR_STOP=1 \
      -v email="$1" -v tenant="$2"' sh "$email" "$tenant" <<'SQL'
select count(*) from users u join tenants t on t.id = u.tenant_id
 where t.slug = :'tenant' and u.email = :'email' and u.deleted_at is null;
SQL
  )
  [ "$there" = 1 ] || continue
  compose run --rm --no-deps -T tools \
    node apps/cli/src/main.ts auth set-password --tenant "$tenant" \
    --email "$email" --from-env "$variable" < /dev/null
done

if [ -n "$active" ]; then
  step="starting $active again"
  echo "$step"
  compose up -d $(color_services "$active")
  wait_ready "$(color_address "$active")" "$(setting QUALY_READY_TIMEOUT 180)" ||
    refuse "$active did not become ready"
else
  step="starting blue, the first color"
  echo "$step"
  take_over blue "$release" '' || refuse "blue did not start"
fi

if [ "$keep_sign_in" = true ]; then
  step="removing the saved local icons"
  compose run --rm --no-deps -T --user 0:0 --entrypoint sh tools \
    -s finish /var/lib/qualy/storage < "$here/demo/restore-storage.sh"
fi

step="done"
echo "restored from $baseline"
