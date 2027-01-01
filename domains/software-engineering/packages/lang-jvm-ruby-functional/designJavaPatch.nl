---
description: Design a clean, type-safe Java implementation or patch respecting package layout, generics, equality/hashCode, exceptions, and Gradle/Maven tests.
args:
  taskSpec: string
  buildAndTestExcerpt: string
  currentSource: string
returns: { classAndPackageContract: string[]; implementationPlan: string[]; javaTrapsToAvoid: string[]; verificationCommand: string }
---
Design the Java solution for `taskSpec` using `buildAndTestExcerpt` and `currentSource`:

1. **Exact `classAndPackageContract`:** Confirm package declarations, file paths under `src/main/java`, public class/interface/record names, constructors, generic type parameters, and exact exception types tested by JUnit.
2. **Ordered `implementationPlan`:** Specify minimal, idiomatic Java changes respecting the project's JDK version and dependency list (no external libraries absent from `build.gradle`/`pom.xml`).
3. **Java traps (`javaTrapsToAvoid`):** Guard against `==` on `String`/boxed numbers, missing `hashCode` paired with `equals`, `NullPointerException` on `List.of`/`Map.of`, `int` overflow, integer division truncation, locale-sensitive `toLowerCase(Locale.ROOT)`, and mutating caller-owned collections.
4. **Verification (`verificationCommand`):** Provide the exact Gradle (`./gradlew test --offline` or `./gradlew test`) or Maven (`mvn test`) command.
