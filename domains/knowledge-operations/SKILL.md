# domain-root Playbook

## Graduated Experience

<!-- kb:kb_c9a249d588f6 -->
- **[domain:knowledge-operations | lift=0.50]** Deep-research multi-document QA: read BRIEF.md and corpus/index.json, then READ every relevant corpus/doc_*.txt file before answering. The answer is a single exact phrase, not a guess.

<!-- kb:kb_22addd8bac64 -->
- **[domain:knowledge-operations | lift=0.40]** Multi-hop multi-document reasoning (strict_multidoc_fanin_drop): Read BRIEF.md and question.json, then cat every chunk under docs/. Chain the facts across chunks: find the intermediate event that caused the final outcome (e.g., coach resigned -> interim coach announced). Write the exact short answer phrase to answer.json as {"answer": "..."}. Do NOT add extra words beyond the causal phrase.

<!-- kb:kb_4b62d85a4f1b -->
- **[domain:knowledge-operations | lift=0.40]** Deep-research multi-document task (browsecomp_plus): read BRIEF.md, inspect corpus/index.json, read every relevant doc file, cross-verify the exact answer across docs, then write answer.json as {"answer": "<exact concise phrase>"}. Do NOT write answer.json after only reading BRIEF.md.

<!-- kb:kb_7d7712201267 -->
- **[domain:knowledge-operations | lift=0.25]** entity-matching amazon-google pairs.json predictions.json: write the analysis script to a workspace-relative path (e.g. norm.js), never /tmp or an absolute path outside the workspace root (writeFile rejects escapes). Then node norm.js and read predictions.json.

<!-- kb:kb_1f680e1f0a55 -->
- **[domain:knowledge-operations | lift=0.38]** Multi-hop multi-document reasoning (strict_multidoc_fanin_musique): after reading BRIEF.md, question.json and all docs/chunk-*.txt files, write the exact short answer to answer.json as {"answer": "..."} immediately — never re-read a chunk or loop on the same file.
