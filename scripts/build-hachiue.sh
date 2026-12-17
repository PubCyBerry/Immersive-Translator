#!/bin/sh
# Run from the repository root before loading the experimental extension.
set -eu
work=$(mktemp -d)
git clone https://github.com/toyoshim-i/hachiue.git "$work"
git -C "$work" checkout --detach 8b9ab261e90cc4f98aa801acdecaab4152a41d84
(cd "$work" && npm ci --ignore-scripts && ./node_modules/.bin/tsc)
mkdir -p extension/hachiue
cp "$work"/dist/*.js "$work"/LICENSE extension/hachiue/
