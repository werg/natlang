# NatLang Neuralese on Runpod (experimental)

One immutable Linux/amd64 CUDA image runs the pinned NatLang SGLang fork, Hindsight KB, semantic compiler and its
native protocol front on a dedicated Pod or load-balanced Serverless endpoint. The integrated worker is the default.
This is inference infrastructure, not an instruction to alter any research run.
Do not deploy a stock LFM checkpoint as a Neuralese-trained model.

## Parallel architecture

The model stays loaded once per GPU. SGLang batches concurrent requests, while
Runpod can distribute requests across arbitrary replicas. Each replica uses its
own disposable local file cache. The authoritative immutable native states and
tensor artifacts live in a private Cloudflare R2 prefix. Native content IDs
are checked by NatLang's existing validators. A successful response names a
state only after its conditional R2 upload commits. Concurrent writes of the
same ID are deduplicated and checked for byte identity; transfers of different
IDs are independent. Remote reads do not hold a global store lock.

The distributed store has no SQLite database. The usual local TensorStore
remains unchanged for local training/serving except for the reusable validated
archive publication hook. Owner holds and pins are stored as per-owner JSON
objects with ETag-based compare-and-swap. Distinct owners and artifacts can
progress independently; concurrent changes to the same owner retry on a
conditional conflict.

**Lifecycle limitation:** collection releases distributed holds and preserves
pins, but it does not physically delete objects. A future mark/sweep must
coordinate with live admissions and traverse the native dependency graph.
Do not configure blind bucket expiration while references can still be live.
The local disk cache also grows over a replica's lifetime; rotate instances
or size disk appropriately until a lease-aware eviction policy is implemented.
This avoids deleting a file during SGLang import. The initial storage backend
accepts native artifacts up to 5 GB each; larger ones need conditional
multipart publication. There is no need for sticky sessions.

## Full serving release (v2)

Build the integrated GPU image from the same committed NatLang revision and the pinned private SGLang and Hindsight checkouts. Both resolve against the SGLang Torch version; Hindsight's widened compatibility constraint is a candidate, not qualified until its tests pass. A separate CPU image remains optional for scaling. On a private build machine, after setting the normal image variables:

```bash
export NATLANG_CPU_BASE='YOUR_UBUNTU_IMAGE@sha256:YOUR_DIGEST'
export NATLANG_HINDSIGHT_CHECKOUT=/path/to/hindsight-kb
NATLANG_BUILD_ROLE=compiler NATLANG_IMAGE="$COMPILER_TAG" bash deploy/runpod/build.sh --push
```

Publish the approved learned components, not substitutes initialized from stock
weights. A full text-serving release must include all components below.

```bash
python deploy/runpod/publish_release.py --require-full \
  --checkpoint "$CHECKPOINT" --base "$BASE_SNAPSHOT" --prefix releases/lfm3 \
  --component compiler="$T3_CHECKPOINT" \
  --component scoped_kb="$SCOPED_KB_SNAPSHOT" \
  --component admission="$HELD_ADMISSION_JSONL" \
  --component seed_kb="$SEED_KB_SNAPSHOT" \
  --component query_projector="$PROJECTOR" \
  --component shared_basis="$SHARED_BASIS" \
  --component decision_head="$DECISION_RELEASE" \
  --component prompt_states="$LEARNED_PROMPTS"
# Add --apply to publish after reviewing the plan.
```

Optional components: `writer_snapshot` (required if the learned writer needs
a PPLX HF snapshot, directory named by exact commit), `programs`,
`adapter_release`, and the paired `vision_bridge`/`vision_base`. No
executable flags are taken from the manifest. Use the same manifest key, SHA,
and R2 state prefix for cooperating services. By default SQLite snapshots are published with SHA-256 inventories of 256 KiB ranges. Workers stage the small verified descriptor and the existing SQLite/IVF engine reads only required ranges from R2 using APSW, with bounded local RAM caching. Use `--kb-storage local` to materialize the complete snapshot instead. The held-admission audit and unindexed scans may still fetch substantial portions of a database; benchmark cold and warm queries.

Before starting a client in published-only mode, use a compatible NatLang
environment to validate and publish its native archives:

```bash
PYTHONPATH="$PWD/training/neuralese" python deploy/runpod/seed_artifacts.py --cache "$CACHE" --apply
```

Deploy inference as described below; it automatically cohosts the compiler when the release includes one. The shared SGLang front provides contextual header-state and ordinary query-state captures; the learned compiler head and query projector execute on GPU. The fixed shared basis is published once at startup. Native-reference-only operations can still load the exact reference model, so memory and numerical parity require qualification. To explicitly split the compiler, set `NATLANG_COLOCATE_COMPILER=0` for inference and deploy the optional CPU pool using the pinned CPU image:

```bash
python deploy/runpod/deploy.py serverless --role compiler \
  --image "$COMPILER_IMAGE" --registry "$REGISTRY" \
  --cpu-flavor "$CPU_FLAVOR" --vcpus 8 --disk 200 --name natlang-compiler \
  --min-workers 1 --max-workers 4 --requests-per-worker 1
# Add --apply to create paid resources.
```

For a large, warm knowledge base, a dedicated NVMe CPU machine (optionally using a full local snapshot) can instead
run `compose.compiler.yml` and scale the compiler service to multiple
processes. They use independent immutable SQLite connections and the same
verified disk cache; the gateway balances requests. This is parallelism
across queries, not sharding one IVF index across machines. Budget memory
for each compiler process and measure real query latencies.

The native and vision roles use the native GPU engine rather than assuming
SGLang implements every native operation. Deploy them as separate endpoints
when needed. Vision requires the exact trained bridge and vision base.

Configure the client with `client.py`:

```bash
python deploy/runpod/client.py --endpoint "$INFERENCE_URL" \
  --serverless --cache "$CLIENT_CACHE" \
  --config-dir "$CLIENT_CONFIG"
```

Use the printed exports in the client shell. For split deployments pass `--compiler "$COMPILER_URL"` and set inference and compiler credentials independently (compiler: `NATLANG_COMPILE_SITE_TOKEN` and, for
Runpod, `NATLANG_COMPILE_SITE_API_KEY`). The client checks release identity
and refuses unpublished prompt states or explicit program weights. Select
a published program with `--program-weights` when configuring the client.

Knowledge authoring is separate from serving: create coherent SQLite backups
with `kb_snapshot.py SOURCE DESTINATION`, or use `author_kb.py` in the
compatible compiler environment to apply reviewed support records to a
separate writable DB and produce a new snapshot. Publish the new snapshot
as a new manifest, qualify new replicas, and switch traffic. Live serving
does not mutate published knowledge files.

Live acceptance (after the endpoint is ready; pass `--compiler "$COMPILER_URL"` for split deployments):

```bash
python deploy/runpod/qualify.py --inference "$INFERENCE_URL"
```

This checks matching releases and checkpoint, required learned capabilities,
and an actual compiler-produced adapter and native state consumed by the GPU.
It is a smoke test, not a quality benchmark. Also run `smoke.py` across fresh
GPU replicas and the repository's full native conformance tests.

**Qualification boundary:** full release packaging is implemented, but actual
container builds, live GPU/CPU/R2 acceptance, learned model accuracy, hardware
sizing and throughput remain to be verified with the approved private assets.
Per-query IVF sharding, distributed training orchestration, physical artifact
GC, and lease-aware cache eviction are not implemented. Do not equate release
manifest completeness with measured feature or performance parity.

## 1. Build the image privately

Choose a trusted, digest-pinned CUDA 13 development base with Ubuntu 24.04,
and a private registry you control. The fork's declared commit and dependency
pins are in `training/neuralese/sglang-fork.json`. The build verifies the exact
commit and uses committed sources only, retaining the dependency receipt.
The existing fork's pinned versions and Rust 1.92 toolchain are used; full
transitive lockfiles and GPU qualification are still required for production.

From a checkout of this branch, with the private SGLang fork available locally:

```bash
export NATLANG_CUDA_BASE='YOUR_CUDA_IMAGE@sha256:YOUR_DIGEST'
export NATLANG_SGLANG_CHECKOUT='/path/to/sglang-natlang'
export NATLANG_IMAGE='YOUR_PRIVATE_REGISTRY/natlang-neuralese:YOUR_REVISION'
bash deploy/runpod/build.sh           # build locally
bash deploy/runpod/build.sh --push    # explicit push to your private registry
```

Record the resulting registry digest, not a mutable tag. Run builds privately:
the SGLang source is private, even though NatLang is public. Do not expose
private build logs, registry images, or caches. An optional private-repository
workflow is provided in `private-build.workflow.yml`; install it into that
repository's `.github/workflows` after review.

## 2. Publish the exact trained checkpoint and base

Install boto3 locally. Use a private bucket with a scoped R2 token; configure
its S3 endpoint and standard AWS credentials via environment variables.

```bash
export NATLANG_R2_ENDPOINT='https://ACCOUNT.r2.cloudflarestorage.com'
export NATLANG_R2_BUCKET='YOUR_PRIVATE_BUCKET'
# Set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY via your secret manager.
python deploy/runpod/publish_release.py \
  --checkpoint /path/to/approved-checkpoint.pt \
  --base /path/to/pinned-hf-snapshot \
  --prefix releases/lfm3
# Add --apply to upload.
```

Use the checkpoint and source snapshot from an approved exact NatLang release,
not a mutable training recovery pointer. The publisher builds a manifest with
SHA-256 digests of all its files. The startup path validates the manifest hash,
downloads independent files in parallel, and verifies all content. Only a
trusted manifest is allowed to select a checkpoint: checkpoints and model
code can be executable. No credentials or model data belong in Git.

## 3. Deploy

Configure the manifest key and SHA printed by the publisher, a dedicated state
prefix (separate for each trust boundary), and a high-entropy service token
(at least 32 characters). Register private-registry credentials in Runpod.
Use Secure Cloud by default; Community Cloud means trusting third-party host
operators with your checkpoint, inputs, and credentials.

Required environment:
```text
RUNPOD_API_KEY
NATLANG_R2_ENDPOINT
NATLANG_R2_BUCKET
NATLANG_R2_STATE_PREFIX
NATLANG_DEPLOY_MANIFEST_KEY
NATLANG_DEPLOY_MANIFEST_SHA256
NATLANG_SERVICE_TOKEN
AWS_ACCESS_KEY_ID
AWS_SECRET_ACCESS_KEY
```

```bash
IMAGE='YOUR_PRIVATE_REGISTRY/natlang-neuralese@sha256:YOUR_DIGEST'
REGISTRY='YOUR_RUNPOD_REGISTRY_CREDENTIAL_ID'

# Always-on: dry-run first; --apply creates a billable Pod.
python deploy/runpod/deploy.py pod --image "$IMAGE" --registry "$REGISTRY" \
  --gpu 'NVIDIA L4' --cloud SECURE
# Serverless: same image and release, independent endpoint.
python deploy/runpod/deploy.py serverless --image "$IMAGE" --registry "$REGISTRY" \
  --pool ADA_24 --min-workers 0 --max-workers 2 --requests-per-worker 4
```

Add `--apply` only when ready to incur charges. The optional
`private-deploy.workflow.yml` can be installed in the same private deployment
repository as the build workflow; it defaults to a plan and supports a protected
GitHub environment for explicit creation of paid resources. This uses Runpod's v2 REST
management API, not the queue-only v1 endpoint creation route. The endpoint
is a load balancer with explicit port 8000 and /ping health checks; it does not
require a Runpod SDK handler. The API output returns resource IDs and invoke
URLs. Do not retry an ambiguous create without checking existing resources.
Use the console to stop/delete resources when no longer needed.

The default serving configuration is a proposed starting point, not measured:
BF16 weights, 8k context, 2 GiB KV pool, eight concurrent sequences, four
adapter slots (the existing fork safety check may disable slots), and four
requests per worker as the autoscaling target. Tune independently through
`NATLANG_CONTEXT`, `NATLANG_KV_GB`, `NATLANG_MAX_RUNNING`,
`NATLANG_ADAPTER_SLOTS`, `NATLANG_HTTP_CONCURRENCY`, and the CLI's worker and
request-count options. There is no two-replica hard cap. Ampere, Ada and other
GPUs need actual kernel/driver compatibility and memory tests before being
selected for production. Native fallback paths can still have different
concurrency/performance characteristics from continuous SGLang generation.

For a migration or rollback, deploy a second resource with the desired pinned
image and manifest, qualify it, then switch the client's endpoint (or an
authenticated gateway) and drain the old resource. Different checkpoint
identities intentionally cannot splice each other's raw states. Do not mix
incompatible releases behind one load balancer.

## 4. Authenticated requests and health

The public container port exposes /ping (200 ready, 204 initializing, 503 failed)
and the authenticated native /v1 API; the internal engine only binds loopback.
In-place weight replacement and the training sentinel are blocked at the
gateway. This is a trusted single-tenant service, not per-customer authorization.

Use `X-Natlang-Token` for the NatLang service token, and Runpod's bearer key for
Serverless gateway authentication. On Pods the service token can instead be
sent as Bearer authorization. A trusted gateway can inject both headers for
ordinary OpenAI-compatible clients. Use HTTPS. Never log the credentials.
Serverless load-balancer payload and timeout limits still apply (approximately
30 MB and 330 seconds); engine-generated artifacts move directly to R2 rather
than through the external inference response. Large client-uploaded archives
require direct object-store staging or a different transport.

## 5. Qualification

Run CPU-only tests from a disposable checkout, with a compatible Python
environment and the repository's normal test prerequisites:

```bash
PYTHONPATH="$PWD/training/neuralese:$PWD/deploy/runpod" \
  python -m unittest discover -s deploy/runpod -p 'test_*.py'
```

On shared research machines obey the repository's memory ledger. No live
credentials or GPU are needed for these tests. They cover independent artifact
transfers, same-ID races, cross-replica reads, owner CAS, corruption detection,
checkpoint hash checking and deployment planning.

For real acceptance, create two independent deployments with the same model
identity and state prefix. Use the existing native conformance tests and
`smoke.py`:

```bash
# Set the service secret and optionally RUNPOD_INFERENCE_KEY via secret manager.
python deploy/runpod/smoke.py --writer "$WRITER_URL" --reader "$READER_URL"
# Re-run with --state-id after destroying the writer and starting a fresh reader.
```

The test explicitly requires an exact native-state import receipt, not text
retokenization. Also benchmark concurrent independent calls, adapter-bearing
calls and decision readouts, and check cold start, graceful cancellation,
GPU-memory pressure and R2 failure behavior. Tests and live deployment have
not yet been executed against Runpod/R2. Do not consider the branch qualified
until those tests pass on the target GPU and model release.
