#!/usr/bin/env bash
set -euo pipefail

sha="$1"
digest="$2"
bundle="$3"
[[ "$sha" =~ ^[0-9a-f]{40}$ && "$digest" =~ ^[0-9a-f]{64}$ ]]
exec 9>/run/lock/reluvo-team-deploy.lock
flock -n 9

unit=reluvo-brand.service
base=/srv/reluvoai/brand
release="$base/releases/$sha"
nginx=/etc/nginx/conf.d/reluvo-brand.conf
service=/etc/systemd/system/reluvo-brand.service
work=$(mktemp -d /root/reluvo-brand-release-XXXXXXXX)
test ! -e "$release"
printf '%s  %s\n' "$digest" "$bundle" | sha256sum --check
tar --warning=no-unknown-keyword -xzf "$bundle" -C "$work"
app="$work/apps/brand-web"
test -s "$app/index.html"
test -s "$app/node_modules/nodemailer/package.json"
test -s /etc/reluvoai/brand/mail.env
test -s /etc/reluvoai/brand/smtp-password

prior=$(readlink "$base/current" || true)
prior_running=0
prior_enabled=0
if systemctl is-active --quiet "$unit"; then prior_running=1; fi
if systemctl is-enabled --quiet "$unit"; then prior_enabled=1; fi
if [[ -f "$nginx" ]]; then cp -a "$nginx" "$work/nginx.before.conf"; fi
if [[ -f "$service" ]]; then cp -a "$service" "$work/service.before"; fi
changed=0
rollback() {
    local status="$1"
    if [[ "$status" == 0 || "$changed" == 0 ]]; then return; fi
    set +e
    if [[ -f "$work/nginx.before.conf" ]]; then
        cp -a "$work/nginx.before.conf" "$nginx"
    elif [[ -e "$nginx" ]]; then
        mv -- "$nginx" "$work/nginx.failed.conf"
    fi
    nginx -t && systemctl reload nginx
    if [[ -f "$work/service.before" && -n "$prior" ]]; then
        cp -a "$work/service.before" "$service"
        ln -sfn -- "$prior" "$base/current"
        systemctl daemon-reload
    fi
    if [[ "$prior_running" == 1 ]]; then
        systemctl restart "$unit"
    else
        systemctl stop "$unit"
    fi
    if [[ "$prior_enabled" == 0 ]]; then systemctl disable "$unit"; fi
}
trap 'rollback "$?"' EXIT

install -d -m 755 "$release/apps" /var/www/reluvoai-brand-acme
cp -a "$app" "$release/apps/brand-web"
chmod -R a+rX "$release"
restorecon -R "$release" /var/www/reluvoai-brand-acme
changed=1
if [[ ! -s /etc/letsencrypt/live/reluvo-brand/fullchain.pem ]]; then
    awk '/^server \{/ { ++blocks } blocks == 1' "$app/deploy/reluvo-brand.conf" > "$nginx"
    nginx -t
    systemctl reload nginx
    certbot certonly --non-interactive --agree-tos --keep-until-expiring \
        --email info@reluvoai.com --webroot -w /var/www/reluvoai-brand-acme \
        --cert-name reluvo-brand -d reluvoai.com -d www.reluvoai.com
fi

install -m 644 "$app/deploy/reluvo-brand.service" "$service"
ln -sfn -- "$release" "$base/current"
systemctl daemon-reload
systemctl enable "$unit"
systemctl restart "$unit"
for attempt in {1..20}; do
    if curl -fs --max-time 3 http://127.0.0.1:3010/ > "$work/local.html" &&
       cmp -s "$app/index.html" "$work/local.html"; then break; fi
    sleep 1
done
cmp -s "$app/index.html" "$work/local.html"
install -m 644 "$app/deploy/reluvo-brand.conf" "$nginx"
nginx -t
systemctl reload nginx
for attempt in {1..15}; do
    if curl -fs --max-time 4 --resolve reluvoai.com:443:127.0.0.1 https://reluvoai.com/ > "$work/public.html" &&
       cmp -s "$app/index.html" "$work/public.html"; then break; fi
    sleep 1
done
if ! cmp -s "$app/index.html" "$work/public.html"; then
    curl -fsS --max-time 8 --resolve reluvoai.com:443:127.0.0.1 https://reluvoai.com/ > "$work/public.html"
    cmp -s "$app/index.html" "$work/public.html"
fi
for host in team.reluvoai.com admin.team.reluvoai.com; do
    curl -fsS --max-time 8 --resolve "$host:443:127.0.0.1" "https://$host/" > /dev/null
done
curl -fsS --max-time 8 https://api.team.reluvoai.com/v1/health | grep -q '"status":"ok"'
install -m 755 "$app/deploy/reload-after-renewal.sh" /etc/letsencrypt/renewal-hooks/deploy/50-reluvo-brand-reload
changed=0
printf 'Hauptseite aktiv: %s\n' "$sha"
