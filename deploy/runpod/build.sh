#!/usr/bin/env bash
# Build from committed, clean snapshots only. Run on a private builder.
set -euo pipefail
: "${NATLANG_CUDA_BASE:?Set a digest-pinned CUDA 13 development image (Ubuntu 24.04)}"
: "${NATLANG_SGLANG_CHECKOUT:?Set the local private fork checkout path}"
: "${NATLANG_IMAGE:?Set a private image destination}"
[[ "$NATLANG_CUDA_BASE" =~ @sha256:[0-9a-f]{64}$ ]] || { echo "CUDA base must be digest-pinned" >&2; exit 1; }
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
fork=$(cd "$NATLANG_SGLANG_CHECKOUT" && pwd)
rev=$(git -C "$root" rev-parse HEAD)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/natlang" "$tmp/sglang"
git -C "$root" archive "$rev" training/neuralese scripts/neuralese_data deploy/runpod | tar -xf - -C "$tmp/natlang"
pin=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["commit"])' "$tmp/natlang/training/neuralese/sglang-fork.json")
# A fresh shallow checkout carries provenance but no remote credentials,
# local machine config, untracked files, or unrelated private history.
git -C "$tmp/sglang" init -q
git -C "$tmp/sglang" fetch --no-tags --depth=1 "$fork" "$pin"
git -C "$tmp/sglang" checkout -q --detach FETCH_HEAD
[[ "$(git -C "$tmp/sglang" rev-parse HEAD)" == "$pin" ]]
output=(--load)
if [[ "${1:-}" == "--push" ]]; then
    output=(--push)
elif [[ "$#" != 0 ]]; then
    echo "usage: build.sh [--push]" >&2
    exit 2
fi
docker buildx build --platform linux/amd64 --build-context "sglang=$tmp/sglang" \
    --build-arg "BASE_IMAGE=$NATLANG_CUDA_BASE" \
    --label "org.opencontainers.image.revision=$rev" --label "natlang.sglang.revision=$pin" \
    -f "$tmp/natlang/deploy/runpod/Dockerfile" -t "$NATLANG_IMAGE" \
    "${output[@]}" "$tmp/natlang"
