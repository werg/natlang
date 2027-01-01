---
description: Design a clean lexer, recursive-descent/precedence parser, or explicit state machine with exact error handling and EOF validation.
args:
  grammarOrFormatSpec: string
  validAndInvalidExamples: string
returns: { tokenTypes: string[]; grammarOrStates: string[]; errorConditions: string[]; roundTripChecks: string[] }
---
Design the parser or state machine for `grammarOrFormatSpec` using `validAndInvalidExamples`:

1. **Lexing (`tokenTypes`):** Define exact token categories, whitespace/comment rules, string quoting and escape handling, and multi-character operators (longest-match first).
2. **Parsing/transitions (`grammarOrStates`):** Specify operator precedence, associativity (left vs right), recursive-descent rules or explicit state transition table, avoiding brittle regex hacks for nested syntax.
3. **Strict rejection (`errorConditions`):** Enumerate invalid inputs that MUST be rejected cleanly: unexpected EOF, unconsumed trailing tokens, mismatched brackets, invalid escapes, empty operands, and overflowed literals.
4. **Verification (`roundTripChecks`):** List concrete valid, boundary, and malformed test cases to assert before returning.
