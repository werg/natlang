---
description: Design an idiomatic Ruby implementation or patch guarding against truthiness, symbol/string keys, bang-method nil returns, and frozen strings.
args:
  taskSpec: string
  testFileExcerpt: string
  currentSource: string
returns: { moduleAndMethodContract: string[]; implementationPlan: string[]; rubyTrapsToAvoid: string[]; verificationCommand: string }
---
Design the Ruby implementation for `taskSpec` using `testFileExcerpt` and `currentSource`:

1. **Exact `moduleAndMethodContract`:** Match exact module/class nesting, method names, keyword vs positional args, default values, and custom error subclasses (`ArgumentError`, custom `StandardError`).
2. **Ordered `implementationPlan`:** Keep methods crisp, cohesive, and idiomatic using Ruby's stdlib (`Enumerable`, `Set`, `Struct`, `Rational`).
3. **Ruby traps (`rubyTrapsToAvoid`):** Guard against `0`/`""`/`[]` being truthy, symbol vs string hash keys, bang methods (`uniq!`, `gsub!`, `compact!`) returning `nil` when unchanged, integer division truncation, frozen string literal mutation, and mutating caller-owned arrays/hashes.
4. **Verification (`verificationCommand`):** Emit the exact `ruby` / `bundle exec rspec` / `rake test` command to run all test cases cleanly.
