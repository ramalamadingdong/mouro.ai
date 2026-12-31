#!/usr/bin/env bash
# Runs on the computer that keeps the off-server copies (WSL on Windows).
#
#   bash backup-pull.sh            copy any new backups to ~/mouro-backups now
#   bash backup-pull.sh install    also do it daily; a missed day runs once the PC is back on
#
# Needs key-based ssh to the VPS. The archives hold secrets: keep the folder private.
set -euo pipefail
HOST="${MOURO_HOST:-root@mouro.ai}"
DEST="$HOME/mouro-backups"

if [ "${1:-}" = install ]; then
  install -D -m 700 "$0" "$HOME/.local/bin/mouro-backup-pull"
  "$HOME/.local/bin/mouro-backup-pull"
  powershell.exe -NoProfile -Command "
    \$a = New-ScheduledTaskAction -Execute 'wsl.exe' -Argument '-d $WSL_DISTRO_NAME -u $USER -- $HOME/.local/bin/mouro-backup-pull'
    \$t = New-ScheduledTaskTrigger -Daily -At 9am
    \$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName 'mouro.ai backup copy' -Action \$a -Trigger \$t -Settings \$s -Force | Out-Null"
  echo "daily copy scheduled in Windows Task Scheduler as 'mouro.ai backup copy'"
  exit 0
fi

mkdir -p "$DEST" && chmod 700 "$DEST"
rsync -t --chmod=F600 -e 'ssh -o BatchMode=yes -o ConnectTimeout=20' "$HOST:/var/backups/mouro/mouro-*.tar.gz" "$DEST/"
newest=$(ls "$DEST"/mouro-*.tar.gz | tail -1)
gzip -t "$newest"
find "$DEST" -maxdepth 1 -name 'mouro-*.tar.gz' -mtime +90 -delete
echo "newest copy: $newest"
