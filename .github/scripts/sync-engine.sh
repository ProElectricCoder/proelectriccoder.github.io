#!/usr/bin/env bash
# Usage: sync.sh SRC_REPO SRC_PATH DST_REPO DST_PATH   (both repos need full history)
# Copies SRC over DST only when DST holds an older version of SRC. Never overwrites independent edits.
set -euo pipefail
src=$1 sp=$2 dst=$3 dp=$4

had() { # had REPO PATH BLOB: did PATH ever have this content?
	local c
	for c in $(git -C "$1" log --format=%H -- "$2"); do
		[ "$(git -C "$1" rev-parse -q --verify "$c:$2" || true)" = "$3" ] && return 0
	done
	return 1
}

new=$(git -C "$src" rev-parse "HEAD:$sp")
old=$(git -C "$dst" rev-parse -q --verify "HEAD:$dp" || true)
if [ "$new" = "$old" ]; then echo "already in sync"; exit 0; fi
if [ -n "$old" ] && ! had "$src" "$sp" "$old"; then
	if had "$dst" "$dp" "$new"; then echo "destination is newer; nothing to do"; exit 0; fi
	echo "::error::$sp and $dp were both edited. Merge them by hand and commit the same file to both repos."
	exit 1
fi
cp "$src/$sp" "$dst/$dp"
git -C "$dst" add "$dp"
git -C "$dst" -c user.name='rtcengine-sync' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
	commit -m "Sync $dp ($(git -C "$src" rev-parse --short HEAD))"
git -C "$dst" push
