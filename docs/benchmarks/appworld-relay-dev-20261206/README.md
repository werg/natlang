# AppWorld isolated actor relay qualification (2026-12-06)

This is a live sandbox/transport control on the already-used development task
`50e1ac9_1`, not a model-quality result or fresh held data. It extends the
[official grader controls](../appworld-dev-20261206/README.md), which remain unchanged.
The parent now connects separate actor and trusted world processes by a bounded
JSON-lines relay. The actor has no world, gold, evaluator, AppWorld dependencies,
host home, credentials, Docker socket or network mount. The parent owns both
commands and the absolute deadline; no actor input can select a command or path.

| Declared control | Relay result | API dispatches / attempts | Official grade |
| --- | --- | ---: | --- |
| Initial fixture | Interrupted before any API calls | 0/0 | Not graded; failed |
| Corrected fixture, separate attempt | Saved | 3/10 | 1/2 checks, task failed as intended |

The first fixture incorrectly assumed an inaccessible path in the image's root-owned
home would return false from Python's `Path.exists()`; it raised PermissionError.
A separate actor-only diagnostic with no world mounted located the assertion.
The corrected fixture accepted that specific permission denial, and a new named
control disabled persistent Docker logs to bound hostile output. The first
attempt's interruption and all counters remain in [results.json](results.json);
it was not retried or rewritten. Neither control made model or author calls.

The successful fixture checked non-root UID, loopback-only network, no effective
capabilities, no-new-privileges, seccomp, read-only root and actor mount, absence
or inaccessibility of protected paths, and no Tinker/API-key environment variable.
It then sent seven denied requests: grader operation, arbitrary-code operation,
private admin API, two path escapes, reserved transport parameter, and duplicate
JSON key. The three legitimate API calls succeeded. All ten bounded requests
were accounted for, followed by one finish frame. Both containers exited zero;
a third independent trusted grading process confirmed that premature completion
was not task success. This is a concrete boundary test, not a proof against
all kernel/container escape or application-layer data leakage.

The published actor fixture differs from the measured second control only in its
portable home-directory assertion (empty image `/home` instead of checking a
particular host username). The updated fixture passed a separate isolated
actor-only replay with prerecorded responses; it was not another world execution.
Its SHA-256 is `da0e2e19502b3a29d6dabe00bd8011fcf7e6af407adb6285c2241fe96a465fe3`.
The original live actor and hashes in results.json remain unchanged. After the
portability correction, 43 focused tests, the data/dependency inventory checks
and the required quick repository gate passed on December 6.

## Relay contract

The parent validates the expected task and limits in the greeting, forwards one
bounded frame at a time, and checks that every API response is a JSON object with
a boolean `ok`. It admits at most the declared number of requests plus a finish,
and refuses incomplete/oversized frames, upstream identity mismatch, early EOF,
budget exhaustion, inconsistent terminal counters, trailing frames, nonzero exits,
and wall-deadline overruns. A slow stream cannot renew the deadline. The parent
writes an exclusive claim before starting either process and a terminal receipt
on normal return; a missing receipt is an interrupted attempt, not a retry permit.
Parent forwarding attempts are counted before dispatch, so they are not proof
of physical API execution on a failed connection. The bridge's receipt records
actual dispatches. Byte totals count complete frames read, not partial or oversized
streams. Never silently truncate a response.

Only a relay receipt with status saved **and** a complete trusted bridge receipt
permits grading. A failed relay remains a failed cell even if a bridge saved
state. No grading or reference operation is available to the actor. Process stderr
is discarded, not forwarded or stored in an unbounded file. The trusted launcher
must disable persistent untrusted container logs and remove its named containers
on error/timeout; killing a Docker client alone does not guarantee container exit.
This relay accepts trusted commands, not a solver-provided configuration, and does
not itself enforce container flags. A future model arm needs the separate bounded
model HTTP relay, actual graph-wide usage receipts and pinned solver dependencies;
the live control did not exercise that model channel.

## Reproduce the control

Prepare the pinned AppWorld release and data as in the
[previous qualification](../appworld-dev-20261206/README.md). Choose an installed,
pinned Python image, a host dependency directory (pip install --target), the
trusted AppWorld data root, a new empty run directory and new container names.
The measured configuration is in results.json. Use the actual image ID, not an
unpinned tag. On shared hardware admit the parent and all named containers through
the memory ledger with its configured reserve. The following illustrates the
trusted command configuration; replace placeholder paths and UID:GID with the
actual configuration. The actor mount is a **single file**, not the checkout.

```json
{
  "task_id": "50e1ac9_1",
  "max_requests": 10,
  "max_line_bytes": 65536,
  "max_response_bytes": 1048576,
  "timeout_s": 150,
  "bridge": ["docker", "run", "--rm", "-i", "--log-driver", "none",
    "--name", "appworld-new-world", "--network", "none", "--read-only",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--user", "UID:GID", "--memory", "3g", "--cpus", "2", "--pids-limit", "128",
    "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=64m",
    "--env", "PYTHONPATH=/deps", "--env", "HOME=/tmp",
    "--env", "OMP_NUM_THREADS=1", "--env", "MKL_NUM_THREADS=1",
    "--mount", "type=bind,src=/configured/dependencies,dst=/deps,readonly",
    "--mount", "type=bind,src=/configured/world,dst=/world",
    "--mount", "type=bind,src=/configured/pin/benchmark_appworld.py,dst=/bridge.py,readonly",
    "--workdir", "/world", "PINNED_IMAGE_ID", "python", "-u", "-B", "/bridge.py",
    "--root", "/world", "--task-id", "50e1ac9_1", "--experiment", "new-control",
    "serve", "--max-requests", "10", "--max-line-bytes", "65536"],
  "actor": ["docker", "run", "--rm", "-i", "--log-driver", "none",
    "--name", "appworld-new-actor", "--network", "none", "--read-only",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--user", "UID:GID", "--memory", "256m", "--cpus", "0.5", "--pids-limit", "32",
    "--mount", "type=bind,src=/configured/pin/benchmark_appworld_relay_actor.py,dst=/actor.py,readonly",
    "PINNED_IMAGE_ID", "python", "-I", "-B", "-u", "/actor.py"]
}
```

Pin the [bridge](../../../scripts/benchmark_appworld.py),
[relay](../../../scripts/benchmark_appworld_relay.py) and
[actor fixture](../../../tests/fixtures/benchmark_appworld_relay_actor.py)
and hash the actual config before launching. The parent receipt directory must
not exist yet. In an admitted launcher, with a trap to stop only its own named
containers, execute:

```sh
python scripts/benchmark_appworld_relay.py --config "$CONFIG" --output-dir "$NEW_RECEIPT_DIR"
```

After successful relay exit, use the same trusted world container arguments with
a fresh container name, replacing the final `serve --max-requests 10 --max-line-bytes
65536` with `grade`, and the same experiment identity. The grader runs separately
with no actor access. Keep the official result and both receipts. This command
recipe is portable guidance; the measured commands and source copies are retained
in the task artifact root. The prior source/data/dependency hash inventories were
checked again after this control. The next step is connecting actual NatLang and
official external harnesses to this shared API surface, with matched inference
and authoring budgets and a new declared development matrix.
