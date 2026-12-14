# syntax=docker/dockerfile:1.7
# Pass a trusted, digest-pinned CUDA 13 development base with Ubuntu 24.04.
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-venv python3-dev git build-essential curl pkg-config zstd ca-certificates \
    && rm -rf /var/lib/apt/lists/*
# The fork's Rust workspace requires edition 2024 and pins Rust 1.92.
ENV RUSTUP_HOME=/opt/rustup CARGO_HOME=/opt/cargo
RUN curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain 1.92
ENV PATH=/opt/cargo/bin:$PATH
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir uv
ENV PATH=/opt/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONPATH=/opt/natlang/training/neuralese
WORKDIR /opt/natlang
COPY training/neuralese/sglang-fork.json training/neuralese/sglang-fork.json
COPY training/neuralese/docker/requirements.txt /tmp/natlang-requirements.txt
# Separate, private checkout provided by --build-context sglang=...
COPY --from=sglang / /opt/sglang/
COPY --from=hindsight / /opt/hindsight-kb/
COPY deploy/runpod/hindsight-pin.json /tmp/hindsight-pin.json
RUN python -c "import json,subprocess; assert subprocess.check_output(['git','-C','/opt/hindsight-kb','rev-parse','HEAD'],text=True).strip()==json.load(open('/tmp/hindsight-pin.json'))['commit']"
RUN python -c "import json,subprocess; p=json.load(open('training/neuralese/sglang-fork.json')); assert subprocess.check_output(['git','-C','/opt/sglang','rev-parse','HEAD'],text=True).strip()==p['commit']; open('/tmp/pins.txt','w').write(''.join(f'{k}=={v}\\n' for k,v in p['dependency_pins'].items() if k != 'changed_2026_10_31'))" \
 && uv pip install --python /opt/venv/bin/python --extra-index-url https://download.pytorch.org/whl/cu130 --index-strategy unsafe-best-match -c /tmp/pins.txt -r /tmp/natlang-requirements.txt -e /opt/sglang/python -e '/opt/hindsight-kb[remote]' \
 && uv pip check --python /opt/venv/bin/python \
 && /opt/venv/bin/pip freeze > /opt/dependencies.txt \
 && python -c "import torch, sglang, boto3, aiohttp, hindsight_kb, apsw; assert torch.version.cuda.startswith('13.')"
COPY training/neuralese/ training/neuralese/
COPY scripts/neuralese_data/ scripts/neuralese_data/
COPY deploy/runpod/ deploy/runpod/
ENV NATLANG_HINDSIGHT_KB=/opt/hindsight-kb PORT=8000 PORT_HEALTH=8000 NATLANG_SGLANG_PYTHONPATH=/opt/sglang/python
EXPOSE 8000
ENTRYPOINT ["python","/opt/natlang/deploy/runpod/service.py"]
