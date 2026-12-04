#!/usr/bin/env bash
# Writes ENGINE_VERSION from engine.js into the pages that display it.
set -euo pipefail
v=$(sed -n "s/^export const ENGINE_VERSION = '\([0-9.]*\)';.*/\1/p" Projects/Chat/engine.js)
[ -n "$v" ]
n='[0-9]+\.[0-9]+\.[0-9]+'
sed -i -E "s/(engine\.js · v)$n/\1$v/" Projects/og/engine.html
sed -i -E "s/(engine\.js<\/span> v)$n/\1$v/; s/(>engine\.js v)$n(<)/\1$v\2/; s/(The engine\.js version, for example <code>')$n/\1$v/" Projects/Chat/index.html
