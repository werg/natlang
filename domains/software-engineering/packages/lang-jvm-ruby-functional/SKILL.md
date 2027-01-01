# Java, Ruby & Functional Languages Playbook

Compose the mounted `.nl` procedures (`designJavaPatch.nl`, `designRubyPatch.nl`, `designFunctionalTransform.nl`) with native test runners (`./gradlew test`, `mvn test`, `bundle exec ruby`/`rake test`/`rspec`, `mix test`).

## First-Principles Java Craft

1. **Package Path, Class Name & Build System:**
   - Every `public class Foo` MUST live in `Foo.java` under the exact directory matching its `package ...;` declaration (`src/main/java/...`).
   - Check `build.gradle` / `pom.xml` for Java source compatibility version (`17`/`21`), JUnit 4 vs JUnit 5 annotations (`@Disabled` / `@Ignore`), and offline Gradle flags (`./gradlew test --offline` when network is disabled in sandbox).
2. **Classic Java Traps:**
   - **Reference vs value equality:** Never compare `String` or boxed `Integer`/`Long` with `==` — always use `.equals(...)` or `Objects.equals(...)`. Implement BOTH `equals` and `hashCode` consistently on value objects (or use Java `record` when JDK >= 16).
   - **Immutable collections & defensive copies:** `List.of(...)` / `Collections.unmodifiableList(...)` throw `UnsupportedOperationException` on mutation and reject `null` elements; return defensive copies when mutability could break invariants.
   - **Integer overflow & division:** Use `long` / `BigInteger` / `BigDecimal` when products or sums can overflow 32-bit `int`; beware integer truncation `(double) a / b`.
   - **Exceptions:** Match exact checked vs unchecked exception classes (`IllegalArgumentException`, `UnsupportedOperationException`, custom exception types) and exact message patterns if tests assert them.

## First-Principles Ruby Craft

1. **Test Runner & File Conventions:**
   - Inspect `*_test.rb` / `*_spec.rb` for `require_relative`, class/module names, `skip` markers (remove/override only when appropriate for local verification — never leave test files modified if tests must stay untouched), and Ruby version (`ruby -v`).
2. **Classic Ruby Traps:**
   - **Truthiness:** Only `false` and `nil` are falsy in Ruby (`0`, `""`, and `[]` are ALL truthy!).
   - **Symbols vs Strings:** `:foo` and `"foo"` are distinct hash keys (`Hash#fetch` vs `[]`, `transform_keys`).
   - **Mutating `!` methods & return values:** Many bang methods (`gsub!`, `uniq!`, `compact!`, `sort!`) return **`nil`** when no change was made! Never chain onto a `!` method without handling `nil`; prefer non-mutating transforms unless in-place mutation is explicitly required.
   - **Integer division & `Rational`:** `3 / 2 == 1` in Ruby; use `Float`/`Rational`/`BigDecimal` (`3.0 / 2` or `Rational(3, 2)`) for exact or floating-point ratios.
   - **String mutability / frozen string literals:** Respect `# frozen_string_literal: true` — build new strings or call `.dup` instead of mutating literals.

## First-Principles Functional & Immutable Style
- Model state transitions as pure total functions `(state, event) -> (nextState, effects)` with exhaustive pattern matching, explicit base cases for empty lists/trees, and tail-recursive or accumulator-based loops so deep inputs never blow the stack.
