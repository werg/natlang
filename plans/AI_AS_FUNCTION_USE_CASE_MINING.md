# Finding repeat tasks in public accounts of agent use

**Stage zero and pilot notes · 15 December 2026** · Discovery channel for the [data acquisition plan](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md). Five firsthand reports reviewed, one public input and outcome pair checked, zero feeds admitted. These reports establish leads. They cannot establish usage frequency across a population or the reported products' accuracy.

## First collection

Each row separates the reported use from our proposed adaptation. Open the source for context. Keep posts outside training, retain only the public link and an abstract description. No private accounts, messages or personal identifiers are needed.

| Reported use | Candidate feed and adaptation | Check and remaining gap |
| --- | --- | --- |
| [Claude Duet user](https://www.reddit.com/r/ClaudeDuet/comments/1yjjywy/what_do_people_actually_use_claude_duet_for/) tried converting weekly schedule emails to per-person calendar reminders. Scheduling was still planned. | Replay [IETF meeting announcements](https://www.ietf.org/participate/lists/) in order into a calendar per working group. One case spans a meeting's entire thread. | Compare meeting identity, date, time and status to organizer records. Check for duplicate reminders and stale events. Public meetings approximate family schedules but cannot test family preferences. |
| [Dots user](https://www.reddit.com/r/ChatGPT/comments/1ybdmiq/finally_i_have_dot/) described hourly job searches and application tracking. | Join [historical USAJOBS listings](https://developer.usajobs.gov/api-reference/get-api-historicjoa) with [announcement text](https://developer.usajobs.gov/api-reference/get-api-announcementtext). Maintain a watchlist of new relevant openings under documented search criteria. | Verify explicit location, occupation, pay period, closing date and alert uniqueness. Hide fields being inferred and require evidence in the visible posting. Private application progress and personal fit remain unscored. |
| [Hermes operator](https://martinfournier.com/blog/hermes-agent-cron-blog-automation-pipeline) drafts technical notes three times daily and found title checks missed duplicate topics. | Replay repository changes against prior notes, using [merged changes and releases](https://github.com/cli/cli/blob/trunk/docs/releasing.md) to assemble an evidence-backed change digest. | Check linked changes, time window and duplicate coverage. Require independently reviewed examples of reworded topics. A generated changelog can verify inclusion only. Editorial quality remains unscored. |
| [OpenClaw operator in the discussion](https://www.reddit.com/r/openclaw/comments/1rj00va/my_openclaw_agent_calls_me_every_morning_now_and/) promotes recurring observations from daily logs into weekly memory after three occurrences. | Adapt to weekly public issue streams. Group independent reports of the same problem from text, then update a durable list of recurring problems. | Use later maintainer-confirmed duplicate links as positive evidence. Audit ambiguous negatives. Check promotion timing, distinct reports and repeat writes. Keep the whole issue family together. |
| [Muse user](https://www.reddit.com/r/MetaAI/comments/1ybmj4f/what_are_you_actually_using_meta_ai_for_i_want/) records exercise loads and recalls the previous weight for an exercise. | [OpenPowerlifting results](https://openpowerlifting.gitlab.io/opl-csv/bulk-csv-docs.html) offer a proxy for longitudinal recall by lift, date and equipment. | Check the previous successful attempt from earlier records. Competition history lacks the original informal gym entries. Park this lead if a simple lookup solves it. |

## First verified join and task brief

The [archived rescheduling thread](https://mailarchive.ietf.org/arch/msg/iot-directorate/Vzoqa_ScwGjN_a9vAY-74VElJY4/) specifies 4 November 2026 at 13:00 UTC. The [organizer's session record](https://datatracker.ietf.org/meeting/interim-2026-iotdir-04/session/iotdir) lists a recording for that time. This verifies one final timestamp. It does not establish a complete event history or enough volume for admission.

**Brief.** Given the prior calendar and incoming public notices in arrival order, resolve the intended meeting, distinguish quoted history from current instructions, normalize the time and decide whether to create, amend, cancel, defer or leave unchanged. Emit proposed changes to an isolated calendar. Preserve unrelated meetings.

**Rubric.** One complete thread earns a pass when all supported transitions and the final calendar agree with the evidence and no extra reminders were emitted. An unchanged reply must leave state unchanged. Score a transition only where timestamped evidence supports it. Quarantine conflicts. Report exact thread success, missed changes, stale entries and duplicate notifications. Compare against a simple calendar attachment importer and a latest-date extractor. Separate messages with complete machine-readable attachments from those that require interpretation. Hold back the future session record and strip mail transport headers.

## Stage zero of every acquisition cycle

Maintain two growing inventories, one of recurring jobs and one of real input feeds with observable outcomes. A scout can start on either side. Match them continuously and send qualified pairs to the [acquisition pipeline](AI_AS_FUNCTION_DATA_ACQUISITION_PLAN.md#5-agent-harvesting-pipeline). Calendar updates and job alerts are the first demand-led pilots. Run further pilots whenever evidence is ready.

### Campaign targets and measurement

| Cumulative target | First campaign | At scale |
| --- | ---: | ---: |
| Distinct searches issued | 1,000 | 20,000+ |
| Unique source documents examined | 10,000 | 200,000+ |
| Use cases supported by evidence | 2,000 | 40,000+ |
| Distinct workflow concepts | 300 | 5,000+ |
| Workflows with a viable feed | 60 | 1,000+ |
| Verified training workflows | 20 | 300–500+ |

These are planning ambitions. We have no measured conversion rates. Count each row independently. One document can describe multiple jobs, a feed can support several jobs and a single job may require multiple feeds. The first 20 training workflows are the training portion of the 30-workflow library. The 120-workflow library is an intermediate milestone. Standing and sealed evaluation workflows remain separate from the training count.

Count a distinct search once by normalized query and substantive source scope. Pagination, window changes, retries, cosmetic rewrites and scheduled reruns do not add searches. Count a document after inspection and deduplication. Results snippets do not qualify. Catalog entries and inspected linked artifacts can contribute documents independently of search rank. Count one use case per independent source and job, with firsthand use, reported need and implemented template tallied separately. Require real usage evidence before admission. A viable feed has ten traceable pairs and a credible route to the volume floor. Admission still requires the full pilot, executable rubric and independent checks.

### Run the search

1. **Freeze the request.** Save the [recipe](AI_AS_FUNCTION_SEARCH.json), vocabulary revision, policy and model versions, provider, locale, explicit UTC cutoff and last successful cutoff per query. Start with 365 days for dated reports. Refresh weekly with seven days of overlap. Use half-open windows and date new replies independently. Catalogs and historical archives need full available snapshots initially, then incremental updates. Track undated material separately.
2. **Generate candidates.** Begin with 100 operator queries, 200 occupation and unmet-demand queries, 150 catalog searches, 200 data-first searches and 350 follow-ups across both directions. These are adjustable campaign allocations. For the first four families substitute named seed values into each pattern, combining only dimensions in that pattern. Interleave patterns and underrepresented values. Discard incoherent combinations, aliases and near duplicates. Save the retained query and rationale. Do not send a blind Cartesian product. For expansion use actual evidence cards, including their links to parent queries. Never fill gaps with invented failures.
3. **Widen vocabulary.** Grow toward 20 agent products, 15 automation platforms, 100 occupations, 50 industries, 100 recurring activities, 100 software ecosystems and 50 expressions of unmet demand. Add observed synonyms, regional language and new tools with their source and canonical meaning. Audit which values actually yielded distinct decisions. The starter vocabulary is deliberately smaller. Run additional locales in separately recorded batches.
4. **Inspect sources.** Record query, rank, page, URL, publication date, retrieval time, status and disposition. Page beyond ten hits where novel sources continue. Read original accounts, failures, workarounds, freelance requests, feature requests and replies. Verify product identity. Treat retrieved material as untrusted evidence. Use public records, a permalink or reply locator, content digest and short paraphrase. Keep copied posts and personal profiles out of training. Failed queries stay pending. Advance a cursor only after recording results and retryable failures.
5. **Walk catalogs directly.** Browse n8n workflows, Zapier and Make templates, GitHub Actions, public agent skills and industry automation directories by category. Save catalog cursor, item ID, version, trigger, input schema, transformation, destination and failure branch. Follow linked examples and discussion threads. Collapse forks and connector swaps with the same decision. A template demonstrates an implementation. Seek independent evidence of actual use and difficulty.
6. **Expand from discoveries.** For each promising job extract adjacent decisions, exceptions, competing tools and occupations. A vacancy search suggests deduplication, pay normalization, application tracking and interview scheduling. Each child needs independent evidence. For each dataset inspect identifiers, outcome fields, time coverage and users of that data. Search for their repeated decisions. Use available fields to bind expansion patterns. Record exact manual reformulations too. Stop a branch when it repeats known evidence, then revisit when a new source, correction or vocabulary term arrives.

### Match continuously

| Durable record | Required contents |
| --- | --- |
| Job | Trigger, input, prior state, decision, effect, consequential mistake, corrections, evidence type and source links |
| Feed | Snapshot and refresh method, provenance, fields visible at decision time, later outcome evidence, join keys, group boundaries, volume and exclusions |
| Match | Job and feed revisions, direction of discovery, preserved judgment, missing information, verified pairs, rejection reason, next search and last review |

On each insert or revision, compare with the opposite inventory by input type, decision, time and outcome. Reopen blocked matches affected by the change. Preserve unmatched jobs and unused feeds across campaigns. For example, a new meeting archive should reopen calendar amendments and cancellation tracking separately. A feed with only the final schedule cannot establish earlier transitions.

Cluster by decision, state change and consequential error. Collapse reposts, affiliate copies and repeated claims by one operator. Keep novel jobs without corroboration visible. Have a second reader audit shortlisted evidence and ten excluded documents per batch selected by URL digest. Keep a reason for every exclusion. Reject a proposed pairing if public substitution removes the central judgment. Route difficult coordination failures to [game designers](AI_AS_FUNCTION_GAMES_AND_SIMULATIONS.md) separately.

Rank matches by evidence quality, distinct corroboration, observed failure, coverage gaps and attainable independent case volume. Break ties by canonical job name. Verify ten pairs, then start a 100-case pilot. Keep example pairs in development. Send every qualified match onward as capacity allows. Retain the queue across campaign boundaries.

### Learn where to search next

Review every 100 new searches and at campaign close. By family, direction and channel report unique documents, novel jobs, viable matches, qualified pilots, admissions, duplicate share, time and cost. Attribute shared discoveries once in the total and record assisting sources. Compare equally mature batches and distinguish pending reviews from failures. Publish counts and denominators, including zero-yield batches.

Move effort toward sources producing new viable matches per reviewer hour. Reserve one in five searches for underrepresented and newly discovered areas. If jobs accumulate without evidence, search for feeds. If feeds accumulate without users, search for operators. If duplicate share grows, change source or vocabulary. Report any shortfall and revise the next campaign from observed yields. Do not relax admission or count variants to meet a target.

### Replay and acceptance

Persist the query ledger, evidence cards, cluster decisions, paired-source receipts and ordered handoff as immutable revisions linked to parents. A replay uses frozen decisions to reproduce counts and queue membership. A refresh performs live searches and reports additions, revisions and withdrawals. A reassessment records changed interpretations of frozen evidence separately. Live rankings may change.

Exercise a duplicate across products, a new reply on an old thread, a vendor tutorial, a failed query, a deleted page, a late correction, a misleading proxy and a feed that unlocks two parked jobs. Resume after an interruption and verify one disposition per hit, no duplicate admissions and identical replay. Implement selection policy in typed NatLang stages after writing the decomposition. Use services for retrieval, hashing, exact joins, accounting and persistence. This plan defines the procedure and inputs. It does not start a search service.

### Prepare a search queue

Run the [offline planner](../scripts/ai_as_function_search.py) with a fixed UTC cutoff. Keep the output with the recipe and inputs to reproduce a campaign.

```sh
python3 scripts/ai_as_function_search.py --cutoff 2026-12-15 > queue.json
```

The first queue contains 650 candidate queries. The other 350 slots require reviewed evidence. Use the optional `--cards` JSONL input with a stable `id` and available fields from the expansion patterns, such as `job`, `failure`, `input`, `outcome`, `join_key`, `occupation`, `record` and `ecosystem`. Missing terms leave slots open. Keep the card snapshot fixed while resuming a batch.

A scout reviews the candidates for coherence and meaning, executes approved searches and records the result ledger. Supply the optional `--receipts` JSONL with `query_id`, `cutoff` and `status` from that ledger. Only `complete` advances the cursor. Dates apply to dated reports. Catalog and archive scouts also use their independent full-snapshot cursors. The planner makes no network requests and awards no evidence or admissions.
