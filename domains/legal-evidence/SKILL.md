# Legal & Evidence Synthesis Domain Playbook

Solve contract/NDA entailment audits, commercial clause (CUAD) reviews, Terms-of-Service unfairness audits, case-law/statutory/ECHR adjudication, and multi-document scientific/biomedical claim verification from first principles by composing mounted `.nl` thinking procedures with crisp deterministic indexing & validation helpers (`spanCitations`, `cuadAudit`, `tosAudit`, `evidenceIndex`, `verdictValidation`).

## First-Principles Legal & Evidentiary Standards

1. **Index Primary Text in ONE Batched `eval` Pass (`planBatchedEvidenceAudit.nl`):**
   - Never guess clause wording, span IDs, article numbers, or sentence indices, and never dump giant raw documents into bash stdout.
   - Build ALL compact candidate packets at once inside `eval` (`spanCitations.buildClauseAuditPackets`, `evidenceIndex.buildClaimEvidencePacket`, `findExcerpts`).
   - **Never spawn serial per-clause or per-claim nested `.nl` loops** (which burn 10+ serial LLM calls and risk wall-clock timeouts). Adjudicate compact packets in 1–2 batched turns, or parallelize truly independent packets with `askBatch(...)`.

2. **Master the Four Legal Logic Traps (`verifyAbstentionAndCarveouts.nl`, `analyzeCarveOutsAndDefinitions.nl`, `auditObligationScopeAndSurvival.nl`):**
   - **Silence vs Prohibition (`not_mentioned` vs `contradicted`):** If a contract says nothing about an action or right, the verdict is `not_mentioned` (`spans: []`), NOT `contradicted`! `contradicted` requires an **explicit** prohibition, negation, denial, or incompatible affirmative restriction in the text.
   - **Definitions & Carve-Outs Override Surface Phrases:** Always check the `Definitions` section (`Confidential Information` exclusions, `Representatives`, `Affiliates`, `Purpose`) and qualifying provisos (`except`, `unless`, `subject to`, `notwithstanding`, `provided that`, `excluding`). A clause permitting disclosure "only with prior written consent" **contradicts** "may share freely without consent"; an exception for "information already in the public domain" **entails** "excludes publicly known information".
   - **Unilateral vs Mutual & Time/Survival Scope:** Track **who** bears the obligation (Receiving Party vs Disclosing Party vs both) and **when** it ends (expiration of term vs survival period vs indefinite trade-secret duty).
   - **Exact Verbatim Fidelity:** Copy CUAD excerpts strictly verbatim from `contract.txt`, cite only integer span IDs present in `spans.json`, and cite only enumerated article IDs present in `echr_articles.json`.

3. **Master Scientific & Multi-Document Evidence Synthesis (`evaluateStudyDesignAndDirectionality.nl`, `resolveConflictingFindings.nl`, `verifySentenceCitationMinimality.nl`):**
   - **Directionality & Negation:** A study finding the opposite direction, a protective effect where harm is claimed, or **no significant effect** where a positive effect is claimed is `CONTRADICT` / `REFUTE`.
   - **Tangential Silence (`NOT_ENOUGH_INFO`):** A paper sharing keywords/entities with the claim without actually testing or establishing the claimed causal/quantitative relationship is `NOT_ENOUGH_INFO` with `evidence: []`!
   - **Qualifiers, Populations & Mechanism:** Check exact direction (`increases` vs `decreases`), quantifiers (`all`, `only`, `never`, `more than`), population/species (`mice`/`in vitro` vs `humans`, specific patient cohort vs general population), and causal vs correlational language.
   - **Minimal Decisive Sentences:** Cite the smallest set of exact `(doc_id, sentence_index)` indices that jointly entail or refute the claim; never pad citations with irrelevant background sentences.

4. **Deterministic Validation Before Writing (`reconcileBorderlineVerdicts.nl`, `auditSchemaCompleteness.nl`):**
   - Double-check every borderline case (especially `contradicted` vs `not_mentioned`, and `CONTRADICT` vs `NOT_ENOUGH_INFO`), run the exact crisp validator (`spanCitations.validateVerdictMap`, `cuadAudit.validateCuadAudit`, `tosAudit.validateTosAudit`, `evidenceIndex.validateClaimVerdicts`), and confirm every ID is present and schema-valid before writing `audit.json` / `verdicts.json` / `verdict.json`.
