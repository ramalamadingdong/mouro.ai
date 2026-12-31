#!/usr/bin/env bash
# Nightly backup of everything on the VPS that isn't in git: both databases and
# the secrets. Run as root by mouro-backup.timer; writes one archive a day to
# /var/backups/mouro. backup-pull.sh copies them to another computer.
#
# Install: install -m 755 infra/backup.sh /usr/local/sbin/mouro-backup
#          install -m 644 infra/mouro-backup.{service,timer} /etc/systemd/system/
#          systemctl daemon-reload && systemctl enable --now mouro-backup.timer
# Restore: tar xzf <archive>, stop the service, put realtime.sqlite back (remove
#          the old -wal and -shm), `pg_restore --clean -d umami umami.dump`.
set -euo pipefail
umask 077
DEST="${DEST:-/var/backups/mouro}"
KEEP_DAYS=14
RT=/var/lib/mouro-realtime

install -d -m 700 "$DEST"
work=$(mktemp -d "$DEST/.work.XXXXXX")
trap 'rm -rf "$work"' EXIT
out="$work/mouro-$(date -u +%F)"
mkdir "$out"

# .backup is safe while the games server is writing.
sqlite3 -cmd '.timeout 15000' "$RT/realtime.sqlite" ".backup '$out/realtime.sqlite'"
[ "$(sqlite3 "$out/realtime.sqlite" 'pragma integrity_check')" = ok ]
(cd / && runuser -u postgres -- pg_dump -Fc umami) > "$out/umami.dump"
pg_restore --list "$out/umami.dump" >/dev/null

cp -a "$RT/auth-secret" "$out/"
for f in "$RT/rentcast-key" "$RT/homes" /etc/mouro-umami/env /root/umami-admin.txt /etc/caddy; do
  [ ! -e "$f" ] || cp -a --parents "$f" "$out/"
done

tar -C "$work" -czf "$work/a.tar.gz" "$(basename "$out")"
gzip -t "$work/a.tar.gz"
mv "$work/a.tar.gz" "$DEST/$(basename "$out").tar.gz"
find "$DEST" -maxdepth 1 -name 'mouro-*.tar.gz' -mtime "+$KEEP_DAYS" -delete
echo "backup written: $(basename "$out").tar.gz ($(stat -c %s "$DEST/$(basename "$out").tar.gz") bytes)"
