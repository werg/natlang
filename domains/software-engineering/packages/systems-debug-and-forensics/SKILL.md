# Systems Debugging, Concurrency & Forensics Playbook

Compose the mounted `.nl` procedures (`diagnoseAsyncAndConcurrencyBug.nl`, `debugBinaryAndEncodingFormat.nl`, `diagnoseProcessAndFilesystemState.nl`, `repairBrokenToolchainOrEnv.nl`) for Linux/terminal, concurrency, binary/media/encoding, and broken-environment engineering tasks.

## First-Principles Systems Methodology

1. **Observe Ground Truth First (Never Guess Environment State):**
   - In ONE concise inspection command, check `pwd`, `ls -la`, key tool versions (`which python3 gcc node ...`), running processes (`ps aux`), listening sockets (`ss -tlnp`), disk/permissions (`stat`, `ls -ld`, `mount`), and relevant logs before changing anything.
   - Always inspect the exact verification/acceptance criteria: exact output file path, exact schema/format/newline, exact exit code, and whether a background service must stay running or terminate cleanly.

2. **Async, Concurrency & Cancellation Hygiene (`diagnoseAsyncAndConcurrencyBug.nl`):**
   - **Python `asyncio`:** Never swallow `asyncio.CancelledError` silently (or if cleaning up, always re-raise `CancelledError` unless explicitly implementing a cancellation boundary!). Always `await asyncio.gather(*tasks, return_exceptions=True)` after calling `task.cancel()` so cancelled tasks finish cleanup before loop teardown. Beware blocking synchronous I/O inside an event loop.
   - **Subprocesses & Signals:** Handle `SIGTERM`/`SIGINT` cleanly, wait/reap child processes (preventing zombies), avoid pipe deadlocks (`communicate()` instead of blocking `wait()` with unread large `PIPE` buffers), and enforce explicit timeouts so verification never hangs forever.
   - **Locks & Races:** Use atomic temp-file + `os.replace()` for file persistence so concurrent readers never see half-written files; acquire multiple locks in a strict global order.

3. **Binary, Encoding, Circuit & Artifact Forensics (`debugBinaryAndEncodingFormat.nl`):**
   - Never assume a file's extension matches its format: inspect magic bytes (`file`, `xxd`/`hexdump -C | head`, Python `open(..., 'rb').read(64)`).
   - Check byte order (little-endian `<` vs big-endian `>` in `struct.unpack`), signed vs unsigned integers, padding/alignment, compression/container headers (gzip/zlib/zip/tar/PNG/ELF/SQLite/Parquet), and bit-packing order (MSB-first vs LSB-first).
   - When extracting or transforming data (images, structured logs, datasets, circuits, protocols), write a small self-checking Python script that verifies checksums, counts, round-trips, and exact output specifications before deleting temporary scripts.

4. **Broken Toolchain, Library & Filesystem Recovery (`diagnoseProcessAndFilesystemState.nl`, `repairBrokenToolchainOrEnv.nl`):**
   - Check `which -a <tool>`, virtualenvs (`VIRTUAL_ENV`, `/opt/venv`, `conda`), `PYTHONPATH`, `LD_LIBRARY_PATH`, `ldd <binary>`, and `strace -e trace=file` (when installed) to locate missing shared libraries, broken shebangs (`\r\n` CRLF in `#!/usr/bin/env bash`!), or shadowed binaries in `PATH`.
   - Fix root causes cleanly (file ownership/mode, valid symlink targets, proper config/env files, compiling missing native extensions) and verify with a fresh clean shell invocation matching how the verifier runs.
