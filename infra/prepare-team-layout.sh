#!/usr/bin/env bash
# Run as root on the ReluvoAI Team host. Creates the product layout, without starting services.
set -euo pipefail

if (( EUID != 0 )); then
  echo 'Bitte als root ausführen.' >&2
  exit 1
fi

if ! id -u reluvo-team >/dev/null 2>&1; then
  useradd --system --user-group --no-create-home --home-dir /var/lib/reluvoai/team --shell /sbin/nologin reluvo-team
fi

# Releases are deployed by root. The application cannot replace its own code.
install -d -o root -g root -m 0755 /srv/reluvoai/team/releases
install -d -o root -g reluvo-team -m 0750 /etc/reluvoai/team
install -d -o reluvo-team -g reluvo-team -m 0750 /var/lib/reluvoai/team/uploads
chown root:reluvo-team /var/lib/reluvoai/team
chmod 0750 /var/lib/reluvoai/team
