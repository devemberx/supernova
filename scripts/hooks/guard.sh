#!/bin/sh
input=$(cat)
mentions_git() {
  printf '%s' "$input" | grep -Eq '(^|[^A-Za-z0-9_-])(git|gh)([^A-Za-z0-9_-]|$)'
}
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)' 2>/dev/null; then
  if mentions_git; then
    echo "supernova: Node.js >= 22.18 is required to check git and gh commands; install it first." >&2
    exit 2
  fi
  exit 0
fi
printf '%s' "$input" | node "$(dirname "$0")/guard-git.ts"
status=$?
if [ "$status" -ne 0 ] && [ "$status" -ne 2 ] && mentions_git; then
  echo "supernova: the git/gh guard failed with status $status; blocking to stay safe." >&2
  exit 2
fi
exit "$status"
