# Python Software Maintenance Playbook

1. Reproduce the failing behavior first with a targeted `pytest -q <test_path>::<test_name>` or `python3 -m unittest` command before editing any source file.
2. Check for virtual environments or editable installs (`python3 -c "import <pkg>; print(<pkg>.__file__)"`) so you edit the code actually being imported.
3. Keep patches minimal and typed; add or update a focused regression test covering the reported edge case.
4. Re-run the targeted failing test first, then the surrounding module test suite to verify existing behavior was preserved.
5. Syntax checks (`py_compile`) do not catch runtime `NameError`s or missing executables: run generated scripts end-to-end, verify external binaries with `shutil.which` (providing a `/proc` fallback when `ps` is absent in minimal containers), and inspect exact `subprocess.run(..., check=False)` exit codes (e.g. `grep` status 1 means no matches, not an error).

## Graduated Experience

<!-- kb:kb_5e050609d7e6 -->
- **[pkg:lang-python | lift=0.41]** When writing python workspace files, write a script that generates XML from the given wsdl file and write the .wsdl to /app/task_file/output/.

<!-- kb:kb_15a4989af8e0 -->
- **[pkg:lang-python | lift=0.29]** JSON key validation shell script RFC 8259 unquoted keys: call jsonValidationShellScript() directly for the script content and jsonKeyQuotingExplanation() for the explanation content in env.writeFile, never hand-escape shell/Python inside eval; create the requested output directory, chmod +x the script, execute it with the input directory and redirect stdout to the requested results file, then read back all outputs, preserving deliberately invalid input files.

<!-- kb:kb_d2fcd5de321a -->
- **[pkg:lang-python | lift=1.00]** Python Ball: def __init__(self, pos): self.pos = pos. MovingTheBall: import random; x, y, _ = position; if flagOfExecution: x += random.choice([-1,0,1]); y += random.choice([-1,0,1]); for _ in range(100): nx, ny = x + random.choice([-1,0,1]), y + random.choice([-1,0,1]); if -numCell < nx < numCell and -numCell < ny < numCell and all((nx, ny) != (b.pos[0], b.pos[1]) for b in listOfBalls): return (nx, ny, 0); return (x, y, 0). Test: print PASS for each test, then All tests passed, and exit 0 only when all pass.

<!-- kb:kb_7cef7fd10aaf -->
- **[pkg:lang-python | lift=0.45]** For password hashing, keep the two approaches distinct: server-side hashes the raw password bytes with salt; client-side hashes the raw password bytes first, then hashes the resulting digest bytes with salt. Do not reuse the client-side double-hash in server_side_hash.py. Verify with the same bytes and hex encoding. For empty passwords, verify("", ...) must return True, not False.

<!-- kb:kb_ca926ccc1232 -->
- **[pkg:lang-python | lift=1.00]** Pandas DataFrame sharing: call dataframeDictCode(dataframeDict(rows)) for the dict file and dataframeCsvCode(dataframeCsv(rows)) for the CSV file. Keep date as a string; do not use Timestamp reprs or executable code in the CSV. Read the CSV with pd.read_csv(StringIO(csv_data)).
