#!/bin/sh
mode=${1:-git}
input=$(cat)
mentions_target() {
  if [ "$mode" = files ]; then
    printf '%s' "$input" | grep -Eq '\.githooks|scripts/(lint|hooks)|\.claude/settings\.json|\.codex/hooks\.json|\.github/workflows|\.git/'
  else
    printf '%s' "$input" | grep -Eq '(^|[^A-Za-z0-9_-])(git|gh)([^A-Za-z0-9_-]|$)'
  fi
}
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>=24||(a===23&&b>=6)||(a===22&&b>=18)?0:1)' 2>/dev/null; then
  if mentions_target; then
    echo "supernova: Node.js >= 22.18 is required to check this command; install it first." >&2
    exit 2
  fi
  exit 0
fi
if [ "$mode" = files ]; then script=guard-files.ts; else script=guard-git.ts; fi
printf '%s' "$input" | node "$(dirname "$0")/$script"
status=$?
if [ "$status" -ne 0 ] && [ "$status" -ne 2 ] && mentions_target; then
  echo "supernova: the guard failed with status $status; blocking to stay safe." >&2
  exit 2
fi
exit "$status"
