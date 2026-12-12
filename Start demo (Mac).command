#!/bin/bash
# Double-click in Finder. If macOS refuses: open Terminal, type "bash ", drag this file in, press Enter.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS version from https://nodejs.org and run this again."
  read -n 1 -s -r -p "Press any key to close."; exit 1
fi
node scripts/demo-setup.mjs "$@"
