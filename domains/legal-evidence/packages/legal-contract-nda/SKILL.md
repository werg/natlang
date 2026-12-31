# Contract & NDA Clause Auditing Playbook

Detect the workspace format on Turn 1 in `eval` (`await ls()`) and use the matching helper directly—do NOT dump whole contracts via `cat`.

## Format A: ContractNLI (`hypotheses.json`, `spans.json`, `nda.txt`)
```ts
const hypotheses = JSON.parse(String(await read('hypotheses.json')));
const spans = JSON.parse(String(await read('spans.json')));
const packet = spanCitations.buildClauseAuditPacket(hypotheses, spans, { topK: 5, neighborWindow: 2 });
// Pass each clause's full candidate + neighbor span cluster to adjudicateNdaClause(clauseId, hypothesis, JSON.stringify(cluster)).
const check = spanCitations.validateVerdictMap(verdicts, clauseIds, validSpanIds);
await auditJson.writeValidatedAuditJson(write, 'audit.json', verdicts, clauseIds, validSpanIds);
```
- Pass the full candidate+neighbor cluster (not just 1–2 isolated spans) to `adjudicateNdaClause` so lead-in obligations and carve-outs are visible.
- Write `audit.json` via `auditJson.writeValidatedAuditJson` with `{ label: "entailed" | "contradicted" | "not_mentioned", evidence_spans: number[] }` per clause ID (`evidence_spans: []` when `"not_mentioned"`).

## Format B: CUAD (`clauses.json`, `contract.txt`)
```ts
const contractText = String(await read('contract.txt'));
const clauses = JSON.parse(String(await read('clauses.json')));
const clauseIds = clauses.map(c => c.clause_id);
const verdicts = { clause_01: { present: true, evidence_excerpts: ["<verbatim quote>"] } };
await cuadAudit.writeCuadAuditJson(write, 'audit.json', verdicts, clauseIds, contractText);
```
- Decide `present: true` only when `contract.txt` contains a verbatim excerpt evidencing the clause; otherwise `present: false` with `evidence_excerpts: []`.
- Write `audit.json` as `{ verdicts: { clause_id: { present, evidence_excerpts } } }` via `cuadAudit.writeCuadAuditJson`.
