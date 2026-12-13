---
description: Extract the per-user requirements of an unordered pair query.
args:
  question: Untrusted<string>
returns: Predicate
---
Read only the conditions for qualifying as a pair. Ignore the category glossary, dataset
instructions and answer formatting. Preserve the order of conditions in the question.

For "both users", put the common count rules in first and leave other empty.
For two distinct roles, put one user's rules in first and the other user's in other.
Do not assign roles based on ID order.

Keep alternatives sharing a count in one categories list. Separate requirements joined
by "and" are separate count rules. "description and abstract concept" is one indivisible
category. Interpret "a" or "any" instance as at least 1. Preserve exact counts.

Put every universal date restriction in dates, even if its category is also in a count
rule. It adds no requirement to have an instance. Copy each cutoff date as written.
If the conditions cannot be represented faithfully, report failure.
