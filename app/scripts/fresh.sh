#!/bin/sh
# npm run fresh: stop whatever is left of a previous run, then start the app clean.
# Only this repo's app (Telos's dev build is also called target/debug/app), the dev server on 1421
# and the backend on 8765, so a new backend with the latest code starts with the app.
cd "$(dirname "$0")/.." || exit 1
# the window's process line is just "target/debug/app": pick ours by its working directory
for pid in $(pgrep -f "target/debug/app"); do
  cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | grep '^n' | cut -c2-)
  [ "$cwd" = "$(pwd)/src-tauri" ] && kill "$pid" 2>/dev/null
done
for port in 1421 8765; do
  for pid in $(lsof -ti "tcp:$port" -sTCP:LISTEN 2>/dev/null); do kill "$pid" 2>/dev/null; done
done
sleep 1
exec npm run app
