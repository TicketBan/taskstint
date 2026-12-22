#!/bin/sh
# Installs Taskstint for the current user.
#   ./install.sh                             install or update
#   ./install.sh --uninstall                 remove the app, keep tasks and time log
#   ./install.sh --uninstall --delete-data   remove the app and all its data
set -eu

here=$(cd "$(dirname "$0")" && pwd)
data_home=${XDG_DATA_HOME:-$HOME/.local/share}
app=$HOME/.local/opt/taskstint
bin=$HOME/.local/bin/taskstint
desktop=$data_home/applications/taskstint.desktop
icon=$data_home/icons/hicolor/scalable/apps/taskstint.svg
data=${XDG_CONFIG_HOME:-$HOME/.config}/Taskstint

uninstall=no
delete_data=no
for a in "$@"; do
  case $a in
    --uninstall) uninstall=yes ;;
    --delete-data) delete_data=yes ;;
    *) sed -n '2,5s/^# \{0,1\}//p' "$0"; [ "$a" = --help ] && exit 0; exit 2 ;;
  esac
done
if [ $delete_data = yes ] && [ $uninstall = no ]; then
  echo "--delete-data works only together with --uninstall." >&2
  exit 2
fi

if pgrep -u "$(id -u)" -x taskstint >/dev/null 2>&1; then
  echo "Taskstint is running. Close it and try again." >&2
  exit 1
fi

if [ $uninstall = yes ]; then
  rm -rf "$app"
  rm -f "$bin" "$desktop" "$icon"
  if [ $delete_data = yes ]; then
    rm -rf "$data"
    echo "Taskstint and its data have been removed."
  else
    echo "Taskstint has been removed. Your tasks and time log are still in $data"
  fi
  exit 0
fi

if [ "$(uname -m)" != x86_64 ]; then
  echo "This package is for 64-bit Intel and AMD computers (x86_64)." >&2
  exit 1
fi

as_root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }

missing=$(LD_LIBRARY_PATH="$here/app" ldd "$here/app/taskstint" 2>/dev/null | awk '/not found/ {print $1}' || true)
# GTK is loaded at run time, so ldd does not show it.
PATH=$PATH:/usr/sbin:/sbin ldconfig -p 2>/dev/null | grep -q 'libgtk-3\.so\.0' || missing="$missing libgtk-3.so.0"
if [ -n "$missing" ]; then
  echo "Some system libraries are missing:"
  echo "$missing"
  echo "They will be installed with the system package manager."
  if command -v apt-get >/dev/null; then
    as_root apt-get update
    as_root sh -c 'apt-get install -y libnss3 libgbm1 libxss1 xdg-utils libsecret-1-0 && { apt-get install -y libgtk-3-0t64 libasound2t64 || apt-get install -y libgtk-3-0 libasound2; }'
  elif command -v dnf >/dev/null; then
    as_root dnf install -y gtk3 nss alsa-lib mesa-libgbm libXScrnSaver xdg-utils libsecret
  elif command -v pacman >/dev/null; then
    as_root pacman -S --needed --noconfirm gtk3 nss alsa-lib mesa libxss xdg-utils libsecret
  elif command -v zypper >/dev/null; then
    as_root zypper --non-interactive install gtk3 mozilla-nss alsa-lib libgbm1 libXss1 xdg-utils libsecret-1-0
  else
    echo "Install GTK 3, NSS, ALSA and GBM with your package manager, then run this script again." >&2
    exit 1
  fi
fi

mkdir -p "$(dirname "$app")" "$(dirname "$bin")" "$(dirname "$desktop")" "$(dirname "$icon")"
rm -rf "$app.new"
cp -R "$here/app" "$app.new"

# Chromium needs a sandbox. If the system does not allow unprivileged namespaces, its helper must belong to root.
if ! unshare -Ur true 2>/dev/null; then
  echo "This system needs administrator rights once, to set up the application sandbox."
  as_root chown root:root "$app.new/chrome-sandbox"
  as_root chmod 4755 "$app.new/chrome-sandbox"
fi

rm -rf "$app"
mv "$app.new" "$app"
ln -sf "$app/taskstint" "$bin"
cp "$here/taskstint.svg" "$icon"
sed -e "s|^Exec=.*|Exec=\"$app/taskstint\"|" -e "s|^Icon=.*|Icon=$icon|" "$here/taskstint.desktop" > "$desktop"
command -v update-desktop-database >/dev/null && update-desktop-database "$(dirname "$desktop")" >/dev/null 2>&1 || true

echo "Taskstint is installed. Find it in the application menu, or run: $bin"
