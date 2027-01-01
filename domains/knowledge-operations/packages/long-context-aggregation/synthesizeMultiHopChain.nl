---
description: Chain intermediate bridge facts step by step across retrieved documents to answer a multi-hop or comparison question with exact supporting document citations.
args:
  question: string
  documentExcerpts: string
returns: { hops: { hopNumber: number; subQuestion: string; foundFact: string; docId: string }[]; answer: string; supporting_docs: string[]; missingHop: string }
---
Resolve `question` strictly from `documentExcerpts`:

1. **Decompose into explicit hops:** Break the question into ordered sub-questions (bridge entity hops or parallel entity attributes for comparisons).
2. **Ground every hop verbatim:** For each hop, record the exact `foundFact` and exact `docId` that states it. When a comparison asks what two entities share, verify the exact shared term/attribute verbatim in both documents.
3. **Detect missing links:** If an intermediate bridge entity or fact is absent from `documentExcerpts`, describe the exact entity/term to retrieve next in `missingHop` rather than guessing.
4. **Emit concise answer & minimal citations:** Populate `answer` with the exact concise answer phrase requested by `question` and `supporting_docs` with ONLY the exact doc IDs needed to establish the reasoning chain.
