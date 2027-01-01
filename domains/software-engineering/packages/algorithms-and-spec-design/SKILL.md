# Algorithms, Parsers & Boundary-Case Design Playbook

Compose the mounted `.nl` procedures (`selectAlgorithmAndComplexity.nl`, `designParserAndStateMachine.nl`, `auditNumericAndUnicodeEdgeCases.nl`) whenever implementing non-trivial algorithms, reactive graphs, parsers, numerical routines, or complex API specifications.

## First-Principles Algorithmic Engineering

1. **Prove Complexity & Invariants Before Coding (`selectAlgorithmAndComplexity.nl`):**
   - Identify the input size `N` and operations `Q` to distinguish when `O(N^2)` is fine vs when `O(N log N)` / `O(N)` / `O(V + E)` is required.
   - **DAGs & Reactive Propagation (e.g., spreadsheet / reactive cell graphs):** When a root input cell changes and multiple compute cells depend on it via diamond paths (`A -> B, A -> C, (B, C) -> D`), **topological / level-order propagation** guarantees `D` recomputes ONCE with consistent inputs and fires callbacks ONCE (never glitches or fires on stale intermediate values!).
   - **Graph & Search Problems:** Explicitly track `visited` on push (BFS) vs on pop (Dijkstra with non-negative weights); use canonical state tuples for memoized DP/BFS; detect cycles cleanly instead of infinite recursion.
   - **Deterministic Ordering:** Whenever returning sets, rankings, or ties, sort explicitly with a total tie-breaker key (`(primary, secondary)`) so results never depend on hash-table iteration order.

2. **Parsers, Grammars & State Machines (`designParserAndStateMachine.nl`):**
   - Separate **lexing/tokenization** (exact spans, quotes, escapes, comments, whitespace) from **parsing** (recursive descent or precedence climbing / Pratt parsing) and **evaluation/AST validation**.
   - Never use brittle nested regexes for recursive/nested structures (balanced parentheses, nested quotes, escaped delimiters, JSON/CSV/SQL/DSL grammars).
   - Reject malformed inputs explicitly: check trailing unconsumed tokens at EOF, empty tokens, unbalanced delimiters, and illegal escape sequences.

3. **Numeric, Date/Time & Unicode Traps (`auditNumericAndUnicodeEdgeCases.nl`):**
   - **Floating point vs exact arithmetic:** Avoid `==` on floats; use `math.isclose` / explicit `eps` tolerance for continuous outputs, and exact integers / `Fraction` / `Decimal` when exact arithmetic, currency, or ratios are required.
   - **Division & modulo on negatives:** Python `%` always takes the divisor's sign; C/C++/Java/Rust/Go `%` keeps the dividend's sign (`rem_euclid` in Rust or `((a % m) + m) % m` for non-negative modular arithmetic!).
   - **Unicode & Normalization:** Distinguish code points vs UTF-8 bytes vs grapheme clusters; handle case folding (`casefold()` / `Locale.ROOT`), `\r\n` vs `\n` line endings, and leading/trailing whitespace explicitly.
   - **Dates & Timezones:** Never assume 1 day = 86,400 seconds across DST transitions or 1 year = 365 days; use standard calendar libraries and keep UTC vs naive datetimes consistent.
