# Python Software Maintenance Playbook

1. Reproduce the failing behavior first with a targeted `pytest -q <test_path>::<test_name>` or `python3 -m unittest` command before editing any source file.
2. Check for virtual environments or editable installs (`python3 -c "import <pkg>; print(<pkg>.__file__)"`) so you edit the code actually being imported.
3. Keep patches minimal and typed; add or update a focused regression test covering the reported edge case.
4. Re-run the targeted failing test first, then the surrounding module test suite to verify existing behavior was preserved.
5. Syntax checks (`py_compile`) do not catch runtime `NameError`s or missing executables: run generated scripts end-to-end, verify external binaries with `shutil.which` (providing a `/proc` fallback when `ps` is absent in minimal containers), and inspect exact `subprocess.run(..., check=False)` exit codes (e.g. `grep` status 1 means no matches, not an error).

## Graduated Experience

<!-- kb:kb_cf860cc6ba14 -->
- **[pkg:lang-python | lift=0.50]** Plot pre-computed histogram data using Matplotlib: creating a histogram visualization from bin centers and counts requires a working Matplotlib interpreter before saving the figure as PNG. Check python3 -c "import matplotlib" and existing virtualenvs/local wheels. Try pip install matplotlib only once; DNS failure is not repaired by --user. If no working interpreter or local dependency exists, report execution blocked, but still write the complete script with bin edges, bars, labels and title. Never repeat missing-image reads or fabricate output.

<!-- kb:kb_d5b565693b88 -->
- **[pkg:lang-python | lift=0.50]** Python stdout buffering with tee: use python3 -u client.py | tee logfile for the command solution; use print(..., flush=True) on every print for the code solution. Pipes normally block-buffer stdout; tee cannot flush the producer. PYTHONUNBUFFERED=1 is another option. flush is not a valid reconfigure or TextIOWrapper keyword; reconfigure(line_buffering=True) is valid. Test a bounded run and inspect both captured output and logfile.

<!-- kb:kb_a00c0ef414ca -->
- **[pkg:lang-python | lift=0.50]** For summing one signed integer per line, use Python arbitrary-precision int with a streaming reduction: with open(input_path) as source: total = sum(int(line) for line in source). Bind input_path and output_path to the actual task paths first; create the output parent with pathlib.Path(output_path).parent.mkdir(parents=True, exist_ok=True), then write str(total) + "\n". Execute this against the complete file, not a tool preview. Avoid shell per-line loops and floating-point or fixed-width accumulators for unrestricted integers. Independently recompute from the source and compare with int(saved_output); reading back a written value does not verify its sum.

<!-- kb:kb_8eed623fe4d1 -->
- **[pkg:lang-python | lift=0.38]** When implementing a Python function, read the exact function name and signature from the task prompt (e.g. calculate_ewma(data, window)) and define EXACTLY that name in solution.py — do not rename it. After writing, verify with: python3 -c "import solution; print(solution.<exact_name>([1,2,3], 2))". If the verifier reports NameError, the function name in solution.py does not match the prompt.

<!-- kb:kb_87f64f089e0c -->
- **[pkg:lang-python | lift=0.31]** When the task asks to implement a Python function (e.g. task_func) in solution.py, immediately write the file with the required function via env.writeFile — do NOT run ls or read the missing file first. The file does not exist yet; reading it returns an error. Write the file first, then verify with python3 -c "import solution; print(solution.<exact_name>(...))".

<!-- kb:kb_fb5a8c58f829 -->
- **[pkg:lang-python | lift=0.44]** Cross-file caller tracing (cross_file_callers): find every function/method in OTHER files whose body calls the target symbol (as name(...) or obj.name(...)). Resolve imports per file: only count calls where the name resolves to the repo symbol (e.g. from trace import get_current_span, or trace.get_current_span), NOT third-party imports like opentelemetry.trace. Write each caller as "path:qualified.name" where path is RELATIVE TO THE repo/ DIRECTORY — NO "repo/" prefix (e.g. "trace/__init__.py:NoOpTracer.start_span", NOT "repo/trace/__init__.py:..."). Sort the JSON array and write it to answer.json in the workspace root. Exclude the file that defines the symbol itself.
