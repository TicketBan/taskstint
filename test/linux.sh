#!/bin/bash
# Checks a Linux package on a disposable system: test/linux.sh deb|tar <file>
# Run as root or as a user with password-less sudo. Needs Node.js and node_modules next to the sources.
set -euo pipefail
kind=$1 file=$(realpath "$2") root=$(cd "$(dirname "$0")/.." && pwd)
root_do() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }
ok() { echo "ok  $*"; }
no() { echo "FAIL: $*"; exit 1; }

if command -v apt-get >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  root_do apt-get update -qq
  root_do apt-get install -y -qq xvfb xauth sudo procps >/dev/null
else
  root_do dnf install -y -q xorg-x11-server-Xvfb xorg-x11-xauth sudo procps-ng util-linux >/dev/null
fi

# The app must never run as root, so everything happens under a new account.
user=tester
id $user >/dev/null 2>&1 || root_do useradd -m -s /bin/bash $user
echo "$user ALL=(ALL) NOPASSWD:ALL" | root_do tee /etc/sudoers.d/$user >/dev/null
home=/home/$user data=$home/.config/Taskstint
as() { sudo -u $user -H env -u XDG_CONFIG_HOME -u XDG_DATA_HOME "$@"; } # CI runners set these for their own account
work=$(mktemp -d); chmod 755 "$work"
cp "$file" "$work/"; pkg=$work/$(basename "$file"); chmod 644 "$pkg"

run_app() { # full scenario against the installed copy
  as env TASKSTINT_EXE="$1" TASKSTINT_SHOTS=/tmp/shots timeout 110 xvfb-run -a -s '-screen 0 1400x900x24' "$(command -v node)" "$root/test/e2e/app.js"
}
seed() { as mkdir -p "$data"; echo '{"keep":1}' | as tee "$data/data.json" >/dev/null; }
kept() { [ "$(as cat "$data/data.json")" = '{"keep":1}' ] || no "$1"; ok "$1"; }

if [ "$kind" = deb ]; then
  root_do apt-get install -y -qq "$pkg" >/dev/null
  ok "package installed"
  run_app /usr/bin/taskstint
  [ -f /usr/share/applications/taskstint.desktop ] || no "menu entry"
  seed
  root_do apt-get install -y -qq --reinstall "$pkg" >/dev/null; kept "data is kept by an update"
  root_do apt-get purge -y -qq taskstint >/dev/null
  [ ! -e /opt/taskstint ] && [ ! -e /usr/bin/taskstint ] || no "files removed"
  kept "data is kept after removal"
else
  as mkdir "$home/unpacked"
  as tar -xzf "$pkg" -C "$home/unpacked"
  dir=$(as bash -c "ls -d $home/unpacked/*")
  as "$dir/install.sh"
  as test -L "$home/.local/bin/taskstint" || no "command"
  as test -f "$home/.local/share/applications/taskstint.desktop" || no "menu entry"
  run_app "$home/.local/bin/taskstint"
  seed
  as "$dir/install.sh"; kept "data is kept by an update"
  if as "$dir/install.sh" --delete-data; then no "--delete-data alone must be refused"; fi
  as "$dir/install.sh" --uninstall
  as test ! -e "$home/.local/opt/taskstint" || no "files removed"
  kept "data is kept after removal"
  as "$dir/install.sh" --uninstall --delete-data
  as test ! -e "$data" || no "data deleted on request"; ok "data deleted only on request"
fi
echo "ALL OK"
