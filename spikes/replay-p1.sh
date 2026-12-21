#!/bin/bash
set -euo pipefail
case ${1:-} in
  10) spike=10-observability ;;
  11) spike=11-effect-frontend ;;
  *) echo 'Usage: bash spikes/replay-p1.sh 10|11' >&2; exit 2 ;;
esac
root=$(git rev-parse --show-toplevel)
work=$(mktemp -d "${TMPDIR:-/tmp}/smartex-$spike.XXXXXXXX")
echo "Disposable checkout and results: $work"
git -C "$root" archive 08bef9bc17eaebe9479c977de407bd1939bd7dbf | tar -x -C "$work"
cd "$work"
git apply --unidiff-zero "$root/spikes/$spike/prototype.patch"
just setup
if [[ $1 == 10 ]]; then
  just research
else
  node scripts/p1-e2e.ts
  node scripts/p1-timing.ts
fi
just verify
