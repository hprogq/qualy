#!/bin/sh
# One of the product's own commands, run on this deployment.
#
#   deploy/qualy.sh tenant list
#   deploy/qualy.sh tenant create law --name 'Law School' --admin-email dean@law.example.edu
#   deploy/qualy.sh list                         every command there is
#
# Run as the release that serves, over the deployment's own database and
# settings, in a container of its own that goes when the command ends: the
# serving color is not touched. Whoever is at this host is named to the
# command, which keeps a record of who did what to an institution.
#
# With another env file (a staging instance, a host that keeps it elsewhere):
#   QUALY_ENV_FILE=/opt/qualy/.env /opt/qualy/current/deploy/qualy.sh tenant list
set -eu

here=$(cd "$(dirname "$0")" && pwd)
. "$here/lib.sh"

[ -f "$env_file" ] || refuse "no $env_file"
[ $# -gt 0 ] || refuse "usage: deploy/qualy.sh <command> ..., such as: deploy/qualy.sh tenant list"

# a command that asks something back needs a terminal, and a pipe has none
terminal=-T
if [ -t 0 ] && [ -t 1 ]; then terminal=; fi
# the one who came in, where somebody became root first
operator="${SUDO_USER:-$(id -un)}@$(uname -n)"

# $terminal is an option or nothing at all
exec_compose() { compose run --rm --no-deps $terminal -e "QUALY_OPERATOR=$operator" tools "$@"; }
exec_compose node apps/cli/src/main.ts "$@"
