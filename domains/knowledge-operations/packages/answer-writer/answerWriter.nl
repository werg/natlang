---
description: Multi-hop / deep-research answer writer — chain facts across chunks, then emit the exact answer.json artifact.
args:
  briefSummary: string
  question: string
  corpusNotes: string
returns: "{ answer: string, supporting_docs: string[] }"
---
Given `briefSummary`, `question`, and `corpusNotes` (facts extracted from the corpus):

1. Chain the facts across the corpus notes to find the intermediate event that caused the final outcome (e.g. coach resigned -> interim coach announced).
2. Cross-verify the exact answer across the notes before committing.
3. Return the exact concise answer phrase as { "answer": "...", "supporting_docs": ["doc_id", ...] } — no extra words, no markdown fences, no extra fields.
