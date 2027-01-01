# Quantitative & Math Verification Playbook

Compose `planQuantitativeDerivation.nl` and `verifyAnswer.nl` with `verifyAnswerHelpers.ts` and `verifyScript.ts`:

1. **Read every definition carefully (`planQuantitativeDerivation.nl`):** Confirm domain constraints, inclusive/exclusive bounds, and requested output format before computing.
2. **Use exact standard-library arithmetic:** Prefer Python's `int`, `fractions.Fraction`, `decimal.Decimal`, `math.comb`, and `math.gcd` instead of floating-point guesses or assuming optional packages (`sympy`) are installed.
3. **Run an independent check inside the workspace:** Always execute verification scripts at workspace-relative paths (never `/tmp` or absolute paths outside the sandbox), validate against small brute-force cases or back-substitution, and remove temporary scratch scripts before finishing.
4. **Emit only the exact answer (`verifyAnswer.nl`):** Validate the output path via `verifyAnswerHelpers.resolveAndValidateAnswerPath`, write only the requested final value to `answer.txt`, and verify no extra prose or stray lines were written.
