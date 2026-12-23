#!/bin/sh
# Bundles one TypeScript file and runs it in Node: scripts/run-ts.sh file.ts [args]
f=$1; shift; o=$(mktemp -d)/run.mjs
"$(dirname "$0")/../node_modules/.bin/esbuild" "$f" --bundle --platform=node --format=esm --packages=external --outfile="$o" --log-level=error || exit 1
d="$(cd "$(dirname "$0")/.." && pwd)"; mkdir -p "$d/out"; t="$d/out/run-$$.mjs"; cp "$o" "$t"; node "$t" "$@"; r=$?; rm -f "$t"; exit $r
