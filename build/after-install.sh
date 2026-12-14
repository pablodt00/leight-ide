#!/bin/bash
# Ubuntu 24.04 blocks the user-namespace sandbox for unprofiled apps, so the SUID helper is
# always used. Leight never runs with --no-sandbox.
ln -sf '/opt/Leight/leight-ide' '/usr/bin/leight-ide'
chmod 4755 '/opt/Leight/chrome-sandbox' || true
if command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database -q /usr/share/applications || true; fi
