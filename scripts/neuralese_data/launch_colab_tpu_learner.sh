#!/usr/bin/env bash
# Launch or resume a NatLang LFM3 trainer (disaggregated RL learner or Ambient SFT) on a Colab TPU v5e/v6e VM.
# Uses native TorchTPU (--device tpu) with static bucket padding and compact FP32 LoRA factor export (~130-500 MB).
#
# Usage:
#   # Disaggregated RL learner over HTTP (tunnelled to DGX/Pop GPU SGLang actors):
#   NATLANG_TPU_MODE=rl NATLANG_CHECKPOINT=/tmp/ckpt.pt NATLANG_BASE=/tmp/lfm3-base \
#     ./scripts/neuralese_data/launch_colab_tpu_learner.sh --listen 127.0.0.1:8780
#
#   # Offline Ambient SFT exporting compact FP32 LoRA factors:
#   NATLANG_TPU_MODE=sft NATLANG_CHECKPOINT=/tmp/ckpt.pt NATLANG_BASE=/tmp/lfm3-base \
#     NATLANG_CHAINS=/tmp/chains.pkl ./scripts/neuralese_data/launch_colab_tpu_learner.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export NATLANG_REPO="${REPO_ROOT}"
export PYTHONPATH="${REPO_ROOT}/training/neuralese:${REPO_ROOT}:${PYTHONPATH:-}"
export OMP_NUM_THREADS=1
export MKL_NUM_THREADS=1
export NATLANG_STATIC_BUCKETS="${NATLANG_STATIC_BUCKETS:-1}"

PYTHON_BIN="${NATLANG_PYTHON:-python3}"
MODE="${NATLANG_TPU_MODE:-rl}"
CHECKPOINT="${NATLANG_CHECKPOINT:?set NATLANG_CHECKPOINT to the base native checkpoint .pt}"
BASE_DIR="${NATLANG_BASE:?set NATLANG_BASE to the HF LFM3 base snapshot directory}"
WORK_DIR="${NATLANG_TPU_WORK:-/tmp/natlang-tpu-work}"

mkdir -p "${WORK_DIR}"

if [ "${MODE}" = "rl" ]; then
  EXCHANGE_DIR="${NATLANG_EXCHANGE_DIR:-${WORK_DIR}/rl-exchange}"
  STATE_DIR="${NATLANG_STATE_DIR:-${WORK_DIR}/learner-state}"
  mkdir -p "${EXCHANGE_DIR}" "${STATE_DIR}"
  RESUME_ARGS=()
  if [ -f "${STATE_DIR}/learner_manifest.json" ]; then
    RESUME_ARGS=(--resume)
  fi
  exec "${PYTHON_BIN}" -u "${REPO_ROOT}/scripts/neuralese_data/tpu_rl_learner.py" serve \
    --exchange-dir "${EXCHANGE_DIR}" \
    --state-dir "${STATE_DIR}" \
    --checkpoint "${CHECKPOINT}" \
    --base "${BASE_DIR}" \
    --device tpu \
    --compile \
    --static-buckets \
    --pack-tokens "${NATLANG_PACK_TOKENS:-4096}" \
    --activation-gb "${NATLANG_ACTIVATION_GB:-22}" \
    "${RESUME_ARGS[@]}" \
    "$@"
elif [ "${MODE}" = "sft" ]; then
  CHAINS="${NATLANG_CHAINS:?set NATLANG_CHAINS to the SFT chains.pkl}"
  OUT_DIR="${NATLANG_OUT_DIR:-${WORK_DIR}/sft-out}"
  FACTORS_DIR="${NATLANG_FACTORS_DIR:-${OUT_DIR}/exported-factors}"
  mkdir -p "${OUT_DIR}"
  RESUME_ARGS=()
  if [ -f "${OUT_DIR}/learner-state/learner_manifest.json" ]; then
    RESUME_ARGS=(--resume)
  fi
  exec "${PYTHON_BIN}" -u "${REPO_ROOT}/scripts/neuralese_data/exp0_sft.py" train \
    --chains "${CHAINS}" \
    --checkpoint "${CHECKPOINT}" \
    --base "${BASE_DIR}" \
    --out-dir "${OUT_DIR}" \
    --export-factors-dir "${FACTORS_DIR}" \
    --factors-only \
    --device tpu \
    --static-buckets \
    --prefix-tree-mode off \
    --pack-tokens "${NATLANG_PACK_TOKENS:-4096}" \
    --activation-gb "${NATLANG_ACTIVATION_GB:-22}" \
    "${RESUME_ARGS[@]}" \
    "$@"
else
  echo "Unsupported NATLANG_TPU_MODE=${MODE}; expected 'rl' or 'sft'" >&2
  exit 2
fi
