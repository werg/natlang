# AppWorld development state-grading integration (2026-12-06)

This is an environment and grader qualification, **not an agent-quality comparison or leaderboard score**.
The official AppWorld package and evaluator were actually executed in a local CPU container with no network
and no real external actions. No model or author was called.

## Results

The first task of each of the first three generator groups in official development order was selected
before executing any controls (57 development tasks in this data release). Each task began from a new
world. The premature control called the real app-description API, attempted a forbidden transport flag
and then marked the task complete without doing the required work. The reference control used the official
compiled solution in the trusted environment only. A separate fresh Python process called the official
evaluator on each saved state.

| Development task | Premature completion | Official reference | Reference logged API calls |
| --- | ---: | ---: | ---: |
| 50e1ac9_1 | 1/2 tests, fail | 2/2 tests, pass | 132 |
| fac291d_1 | 1/2 tests, fail | 2/2 tests, pass | 34 |
| 530b157_1 | 2/10 tests, fail | 10/10 tests, pass | 18 |
| Total | 0/3 tasks (4/14 tests) | 3/3 tasks (14/14 tests) | 184 |

All six cells executed and graded without retries. The premature controls made nine API attempts, of which
six reached the application and three were rejected. A completion response alone is not task success.
The tests within a task are not independent samples; there is no model-performance inference from these controls.

Inspection of the pinned upstream Requester revealed raw URL path substitution. The bridge now verifies
documented routes against the installed package and accepts path arguments only as literal single URL
segments, encoding legitimate values and refusing path traversal and ambiguous encoded delimiters.
A **separate** one-task regression control, with the corrected bridge, made six attempts: three reached
the application and three were rejected (two invalid path inputs and one private application request).
A legitimate numeric path call and the completion call succeeded, and the independent official grade
was again 1/2 tests, fail. This does not replace or extend the first six cells. All 33 focused bridge
fixtures passed, including finite JSON, reserved arguments, route checks and attempt custody.

[Results and identities](results.json) preserve every grade and API-call count; the original bridge for the
first six cells and complete execution receipts remain in the private task root. The current checked-in bridge
matches the second control's source hash. The initial six cells predate the added URL path protection.
Raw task instructions, reference programs, world data and simulator credentials are not published here.

## Portable setup and trusted control

Use the released [AppWorld 0.1.3.post1](https://pypi.org/project/appworld/0.1.3.post1/) (upstream tag
commit 66ad8099e12188ece0d3fe45e661dbc01880813b) with the official 0.1.0 data archive.
The inspected upstream main 42b5bcf3cd334fee33f0c37c02070a9f5807add5 was unreleased 0.2.0.dev0
and its source bundles needed Git LFS, absent on the test host. The released wheel was used instead.

Use a separate Python 3.12 environment. The [dependency versions](requirements.txt) are the measured
ARM64 install (the original local AppWorld wheel reference is normalized to its published version).
On ARM64 the pinned psutil 5.9.8 had no compatible binary in the install's package index; building that
exact version in an isolated build environment and supplying its wheel resolved installation without
changing the training environment. The built wheel SHA256 was
c4e9dbd783a19ce5a8d4e5ffba82f45908e7fe8adf9bda618c784323282975d4.
The original full pip install receipt and file hash inventories remain private.

From the repository, inside the **trusted environment** with an explicitly chosen writable data root:

```sh
python -m venv .venv-appworld
. .venv-appworld/bin/activate
pip install -r docs/benchmarks/appworld-dev-20261206/requirements.txt
export APPWORLD_ROOT=/your/configured/appworld-root
mkdir -p "$APPWORLD_ROOT"
(cd "$APPWORLD_ROOT" && appworld install && appworld download data)
python scripts/benchmark_appworld.py --root "$APPWORLD_ROOT" \
  --task-id 50e1ac9_1 --experiment new-reference reference
python scripts/benchmark_appworld.py --root "$APPWORLD_ROOT" \
  --task-id 50e1ac9_1 --experiment new-reference grade
```

The measured install downloaded the official archive from
https://s3.us-west-2.amazonaws.com/appworld.dev/data-0.1.0.bundle (34,280,074 bytes),
verified its SHA256 (in results.json), and unpacked with AppWorld's official unpacker.
The abbreviated CLI recipe above is portable guidance, not the exact measured installation command.
Use a fresh experiment name and a separately declared manifest for each run. The bridge will refuse
an existing attempt; a missing terminal receipt is an interrupted attempt, not permission to retry.
The measured named containers used the pinned ARM64 Python image, 3 GiB memory, two CPUs,
128 PIDs, network none, non-root, dropped capabilities, read-only root/dependencies/source and
a writable trusted world mount. Shared-host operations used the memory ledger with its reserve unchanged.

## Solver interface and next experiment

The trusted bridge's `serve` command accepts newline-delimited JSON calls:
`{"op":"call","app":"api_docs","api":"show_app_descriptions","arguments":{}}`.
Use `{"op":"finish"}` to persist state and close, not to assert correctness. Supply explicit
`--max-requests` and `--max-line-bytes`; the parent must also bound time, output bytes, and native
model work. The initial envelope provides task instruction and public applications. Use the same
public API discovery and calls for all solver arms, not task-specific hardcoded API sequences.
Grade in a separate trusted process; only the aggregate grade is emitted.
Never expose the reference or grading CLI to solvers.

The bridge is not itself a sandbox. The next step is a separate, adversarially tested isolated actor
container and a bounded relay exposing only this channel, with no mounts of the world, gold, evaluator
or credentials. The present controls ran only trusted code and do not certify untrusted actor isolation.
Freeze development IDs, model identity, prompts, tool surface, all request/token/time limits and
authoring policy before running the actual NatLang and official smolagents/DSPy comparisons.
Keep all attempts including failures. Do not treat these development tasks as fresh confirmation.
