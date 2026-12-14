#!/usr/bin/env bash
# Build from committed, clean snapshots only. Run on a private builder.
set -euo pipefail
: "${NATLANG_IMAGE:?Set a private image destination}"
role="${NATLANG_BUILD_ROLE:-inference}"
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
rev=$(git -C "$root" rev-parse HEAD)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/natlang" "$tmp/dependency"
git -C "$root" archive "$rev" training/neuralese scripts/neuralese_data deploy/runpod | tar -xf - -C "$tmp/natlang"
sglang=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["commit"])' "$tmp/natlang/training/neuralese/sglang-fork.json")
hindsight=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["commit"])' "$tmp/natlang/deploy/runpod/hindsight-pin.json")
python3 -c 'import json,sys; print(json.dumps(dict(zip(("natlang","sglang","hindsight"),sys.argv[1:]))))' "$rev" "$sglang" "$hindsight" > "$tmp/natlang/deploy/runpod/image-source.json"
case "$role" in
    inference|vision|native)
        : "${NATLANG_CUDA_BASE:?Set a digest-pinned CUDA 13 development base}"
        : "${NATLANG_SGLANG_CHECKOUT:?Set the local private fork checkout path}"
        base="$NATLANG_CUDA_BASE"; fork="$NATLANG_SGLANG_CHECKOUT"; pin="$sglang"
        context=sglang; dockerfile=Dockerfile ;;
    compiler)
        : "${NATLANG_CPU_BASE:?Set a digest-pinned Ubuntu 24.04 CPU base}"
        : "${NATLANG_HINDSIGHT_CHECKOUT:?Set the local private Hindsight checkout path}"
        base="$NATLANG_CPU_BASE"; fork="$NATLANG_HINDSIGHT_CHECKOUT"; pin="$hindsight"
        context=hindsight; dockerfile=Dockerfile.compiler ;;
    *) echo "unknown build role" >&2; exit 2 ;;
esac
[[ "$base" =~ @sha256:[0-9a-f]{64}$ ]] || { echo "base must be digest-pinned" >&2; exit 1; }
fork=$(cd "$fork" && pwd)
# Fresh checkout carries provenance but no remote credentials or unrelated history.
git -C "$tmp/dependency" init -q
git -C "$tmp/dependency" fetch --no-tags --depth=1 "$fork" "$pin"
git -C "$tmp/dependency" checkout -q --detach FETCH_HEAD
[[ "$(git -C "$tmp/dependency" rev-parse HEAD)" == "$pin" ]]
output=(--load)
if [[ "${1:-}" == "--push" ]]; then
    output=(--push)
elif [[ "$#" != 0 ]]; then
    echo "usage: build.sh [--push]" >&2
    exit 2
fi
docker buildx build --platform linux/amd64 --build-context "$context=$tmp/dependency" \
    --build-arg "BASE_IMAGE=$base" \
    --label "org.opencontainers.image.revision=$rev" --label "natlang.sglang.revision=$sglang" \
    --label "natlang.hindsight.revision=$hindsight" \
    -f "$tmp/natlang/deploy/runpod/$dockerfile" -t "$NATLANG_IMAGE" \
    "${output[@]}" "$tmp/natlang"
