---
description: Diagnose Python import resolution, circular imports, virtualenv/PYTHONPATH mismatches, and packaging layout issues cleanly without brittle hacks.
args:
  tracebackOutput: string
  repoLayoutAndConfig: string
returns: { rootCause: string; cleanFixPlan: string[]; verificationCommand: string }
---
Diagnose the Python import or packaging failure in `tracebackOutput` using `repoLayoutAndConfig`:

1. **Isolate `rootCause`:** Distinguish shadowed stdlib/module names (e.g., local `email.py` or `json.py`), missing `__init__.py`, `src/` layout not on `PYTHONPATH`, relative vs absolute import errors, circular imports, or wrong Python interpreter/venv.
2. **Clean fix (`cleanFixPlan`):** Propose the minimal structural fix (proper package imports, deferring cyclic imports to function scope or shared types module, installing/invoking with the right interpreter) without polluting library files with hardcoded `sys.path` mutations.
3. **Verify (`verificationCommand`):** Run the target test or import check cleanly from the repository root.
