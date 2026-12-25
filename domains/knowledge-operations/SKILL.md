# domain-root Playbook

## Graduated Experience

<!-- kb:kb_c9a249d588f6 -->
- **[domain:knowledge-operations | lift=0.50]** Deep-research multi-document QA: read `BRIEF.md` and `corpus/index.json` first, then read every relevant `corpus/doc_*.txt` file and cross-verify facts across documents before writing the single exact concise answer phrase to `answer.json` as `{"answer": "<exact phrase>"}`.

<!-- kb:kb_22addd8bac64 -->
- **[domain:knowledge-operations | lift=0.40]** Multi-hop multi-document reasoning: read `BRIEF.md`, `question.json`, and every chunk under `docs/` (using `read(...)` or `chunkedMapReduce` inside `eval`), chain the intermediate causal facts across chunks, and write only the exact short answer phrase to `answer.json` as `{"answer": "..."}`.

<!-- kb:kb_7d7712201267 -->
- **[domain:knowledge-operations | lift=0.25]** Structured entity-matching scripts: write any helper script to a workspace-relative path (such as `norm.js`) inside the workspace root, execute it with `node norm.js`, and verify the resulting `predictions.json` before finishing.
