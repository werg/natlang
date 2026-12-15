---
description: Route software maintenance tasks to the minimal needed domain packages.
args:
  taskSummary: string
  candidatePackages: string[]
  matchedReasons: Record<string, string[]>
returns: string[]
---
Select the smallest set of domain packages from `candidatePackages` that are genuinely needed to solve the task described in `taskSummary`, using the crisp file/tag hints in `matchedReasons`.

1. Always keep every package backed by a direct workspace file match (such as `pyproject.toml`, `package.json`, or `Dockerfile`).
2. Drop packages that only matched on weak generic words unless the task clearly requires that language or platform.
3. Return only package names that appear in `candidatePackages`, ordered from most central to least central.
