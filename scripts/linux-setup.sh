#!/bin/sh
# Bob on Ubuntu (26.04, GNOME on Wayland; 24.04 and later work too): the system pieces his hands use, once.
#   sh scripts/linux-setup.sh
# Then: npm install && npm run dev   (or install the .deb / AppImage from npm run package:linux)
set -e

echo "Installing what Bob's hands need (asks for your password)…"
# python3-gi + gir: the hands helper (portals over D-Bus, AT-SPI for buttons and fields, GStreamer for the screen)
# gstreamer1.0-pipewire: the screen, from GNOME's screen cast portal
# wl-clipboard: copy and paste on Wayland; tesseract-ocr: reading text on screen; curl: the Claude Code hooks
sudo apt-get update
sudo apt-get install -y python3 python3-gi gir1.2-glib-2.0 gir1.2-atspi-2.0 gir1.2-gstreamer-1.0 gir1.2-gdkpixbuf-2.0 \
  gstreamer1.0-pipewire gstreamer1.0-plugins-base gstreamer1.0-plugins-good \
  wl-clipboard tesseract-ocr tesseract-ocr-eng curl libglib2.0-bin wireplumber

# Apps tell assistive tools (and so Bob) what's on screen only when GNOME's accessibility bus is on.
gsettings set org.gnome.desktop.interface toolkit-accessibility true || true

# Node 22.18 or later runs Bob's server as is (TypeScript without a build).
if command -v node >/dev/null 2>&1; then
  major=$(node -p 'process.versions.node.split(".")[0]')
  minor=$(node -p 'process.versions.node.split(".")[1]')
  if [ "$major" -lt 22 ] || { [ "$major" -eq 22 ] && [ "$minor" -lt 18 ]; }; then
    echo "Your Node is $(node -v); Bob needs 22.18 or later: https://nodejs.org (or nvm install --lts)"
  fi
else
  echo "Node isn't installed: sudo apt install nodejs npm (22.18 or later), or nvm install --lts"
fi

# His brain: your Claude subscription, through Claude Code (no API key).
if ! command -v claude >/dev/null 2>&1 && [ ! -x "$HOME/.local/bin/claude" ]; then
  echo "Claude Code isn't installed. For his brain on your subscription: curl -fsSL https://claude.ai/install.sh | bash, then run claude once to sign in."
fi

echo
echo "Done. The first time Bob looks at or uses your screen, GNOME asks \"Allow remote interaction?\" and which screen:"
echo "allow it once and he remembers. His shortcuts (Ctrl+Super+Space dictate, Ctrl+Shift+Space talk, Ctrl+Super+Esc stop)"
echo "are listed in Settings > Keyboard > Keyboard Shortcuts, where you can change them."
