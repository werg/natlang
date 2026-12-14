#!/bin/bash
set -eu
cd "$(dirname "$0")"
"${NATLANG_PYTHON:-python3}" -m venv .save/speech
.save/speech/bin/pip install --no-deps kittenml==0.9.9
.save/speech/bin/pip install onnxruntime numpy soundfile huggingface_hub phonemizer espeakng-loader misaki==0.9.4 num2words
mkdir -p .save/voices
while read -r hash file; do
  curl -fLsS --retry 3 "https://huggingface.co/KittenML/kitten-tts-2-mini/resolve/8e89ae2a718ee4bb893c67d67657e520e6112faf/${file##*/}" -o "$file"
done < voices.sha256
sha256sum -c voices.sha256
