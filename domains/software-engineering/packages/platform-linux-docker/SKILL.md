# Linux & Container Sandbox Playbook

1. Inventory required outputs, exact paths, object types, permissions, and checks before acting. Create every requested artifact; a summary or one output does not replace the others.
2. Keep languages separate. Tool `eval` bodies are TypeScript (`const`/`let`, braces, quoted strings); pass shell commands and scripts as data to file/exec APIs. Check actual API signatures; never invent methods.
3. On a TypeScript parse error, no shell action ran. Reduce the next call to one valid statement or read-only call, then proceed one step at a time. Never retry an identical rejected body. Use `recoverArtifactExecution.nl` when parse or path errors block output creation.
4. Check workspace state (`git status`/`diff`) before and after edits. Inspect each relevant directory once; re-list only after a mutation or new evidence. Listing is not creation: move to `mkdir`/`write`, or report missing capabilities instead of polling. Assume no network; use installed tools/local sources. Revert only your own failed edits.
5. Write to the requested output path, preserving input files. Create parent directories, write files, validate syntax (`sh -n`/`bash -n` matching the shebang), set permissions, and run on real inputs to confirm the script itself produces required outputs.
6. Persist output explicitly. `env.exec` returns an object: inspect `exitCode` and save `result.stdout` via `env.writeFile(path, result.stdout)` (never the whole result or an invented `.join()`). Report errors and unavailable capabilities honestly.
7. Match required filesystem object types and verify identity, contents, permissions, and accessibility separately. A regular file containing a target path is not a symlink. Verify inside the container namespace that created it; host reads may not resolve container-absolute links.
8. For symlinks, inspect destinations first. Use `ln -s <target> <link>` (on Linux `ln -sT` avoids following an existing directory link). Leave already-correct links alone. Verify with `test -L`, `readlink`, and target access; never overwrite unrelated objects or fabricate missing fixtures.
9. Diagnose the earliest causal failure (missing files/dirs explain cascading test errors; pytest cache warnings do not). Separate parse errors, command exit errors, and validation failures; repair before re-verifying.
10. Before finishing, verify every required path, non-empty content, executable bits, syntax, and behavior. Trust tool results over summaries; report only observed effects.
11. If writes succeed but content checks fail, inspect literal file bytes and map each assertion to its required construct and flags (functional alternatives are not substitutes). Repair only implicated artifacts and re-check syntax/content; if the same failure persists, stop looping and report the unresolved check with evidence.
12. Before parsing video/audio/PDF/binary files in raw Python, probe installed tools first (`which ffmpeg ffprobe tesseract pdftotext exiftool`, `python3 -c 'import cv2, PIL'`).
13. Before `return_result`, re-read the spec and starter files to check exact class/function names, `const`/types, return shapes (array vs string, `[]`/`None` vs bool, JS `-0` vs `0`), mocked APIs, and SQL columns.

## Graduated Experience

<!-- kb:kb_fd067a9f2a32 -->
- **[pkg:platform-linux-docker | lift=0.44]** 32-bit ELF ENOENT on 64-bit Linux: inspect with `file` and `readelf -l`; test the `PT_INTERP` path (often `/lib/ld-linux.so.2`). Missing loader needs compatibility libc, not a symlink to a 64-bit loader. On Debian/Ubuntu: `dpkg --add-architecture i386 && apt-get update && apt-get install libc6:i386`, then re-check the loader. Use `ldd` only on trusted binaries; missing loader can yield `"not a dynamic executable"`.

<!-- kb:kb_0df05d2fc3f7 -->
- **[pkg:platform-linux-docker | lift=0.50]** Linux environment names: distinguish portable POSIX utility names (uppercase, digits, underscore; not digit-first), shell identifiers (`[A-Za-z_][A-Za-z0-9_]*`), and Linux `name=value` entries (no NUL, no `=` in name). Dots fail Bash assignment/export, but `env 'com.example.property=value' java ...` passes them. Java `-Dcom.example.property=value` sets a system property, not `System.getenv()`. Test expected rejections without aborting the script.
