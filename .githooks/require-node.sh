if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>=24||(a===23&&b>=6)||(a===22&&b>=18)?0:1)' 2>/dev/null; then
  echo "supernova: Node.js >= 22.18 is required for the git hooks (found: $(node -v 2>/dev/null || echo none))." >&2
  exit 1
fi
