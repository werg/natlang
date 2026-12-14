#!/usr/bin/env bash
# Build from committed, clean snapshots only. Run on a private builder.
set -euo pipefail
: "${NATLANG_IMAGE:?Set a private image destination}"
role="${NATLANG_BUILD_ROLE:-inference}"
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
rev=$(git -C "$root" rev-parse HEAD)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/natlang" "$tmp/sglang" "$tmp/hindsight"
git -C "$root" archive "$rev" training/neuralese scripts/neuralese_data deploy/runpod | tar -xf - -C "$tmp/natlang"
sglang=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["commit"])' "$tmp/natlang/training/neuralese/sglang-fork.json")
hindsight=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["commit"])' "$tmp/natlang/deploy/runpod/hindsight-pin.json")
python3 -c 'import json,sys; print(json.dumps(dict(zip(("natlang","sglang","hindsight"),sys.argv[1:]))))' "$rev" "$sglang" "$hindsight" > "$tmp/natlang/deploy/runpod/image-source.json"
checkout_pin() {
    local source="$1" pin="$2" target="$3"
    source=$(cd "$source" && pwd)
    git -C "$target" init -q
    git -C "$target" fetch --no-tags --depth=1 "$source" "$pin"
    git -C "$target" checkout -q --detach FETCH_HEAD
    [[ "$(git -C "$target" rev-parse HEAD)" == "$pin" ]]
}
: "${NATLANG_HINDSIGHT_CHECKOUT:?Set the local private Hindsight checkout path}"
checkout_pin "$NATLANG_HINDSIGHT_CHECKOUT" "$hindsight" "$tmp/hindsight"
contexts=(--build-context "hindsight=$tmp/hindsight")
case "$role" in
    inference|vision|native)
        : "${NATLANG_CUDA_BASE:?Set a digest-pinned CUDA 13 development base}"
        : "${NATLANG_SGLANG_CHECKOUT:?Set the local private fork checkout path}"
        base="$NATLANG_CUDA_BASE"; dockerfile=Dockerfile
        checkout_pin "$NATLANG_SGLANG_CHECKOUT" "$sglang" "$tmp/sglang"
        contexts+=(--build-context "sglang=$tmp/sglang") ;;
    compiler)
        : "${NATLANG_CPU_BASE:?Set a digest-pinned Ubuntu 24.04 CPU base}"
        base="$NATLANG_CPU_BASE"; dockerfile=Dockerfile.compiler ;;
    *) echo "unknown build role" >&2; exit 2 ;;
esac
[[ "$base" =~ @sha256:[0-9a-f]{64}$ ]] || { echo "base must be digest-pinned" >&2; exit 1; }
output=(--load)
if [[ "${1:-}" == "--push" ]]; then
    output=(--push)
elif [[ "$#" != 0 ]]; then
    echo "usage: build.sh [--push]" >&2
    exit 2
fi
docker buildx build --platform linux/amd64 "${contexts[@]}" \
    --build-arg "BASE_IMAGE=$base" \
    --label "org.opencontainers.image.revision=$rev" --label "natlang.sglang.revision=$sglang" \
    --label "natlang.hindsight.revision=$hindsight" \
    -f "$tmp/natlang/deploy/runpod/$dockerfile" -t "$NATLANG_IMAGE" \
    "${output[@]}" "$tmp/natlang"
