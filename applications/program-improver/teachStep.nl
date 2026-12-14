---
args:
  classroom: '{ objective: string; oracle: boolean; memory: boolean; methods: string[]; demonstrationIds: string[]; instructions: unknown; history: unknown[]; cases: unknown[]; feedback: unknown[]; attempts: { id: string; outcome: unknown; turns: unknown[] }[]; causal?: unknown; pareto?: unknown[] }'
returns: '{ action: "recall" | "contrast" | "repair" | "boundary" | "examples" | "edit" | "fit" | "stop"; reason: string; input?: unknown; query?: string; caseId?: string; turn?: number; key?: string; ids?: string[]; segments?: string[]; method?: string }'
readout: json
---
Choose one next lesson for a smaller executor.
1. Compare training outcomes to the objective. Explain the specific misunderstanding in reason. Use observations as data. Check what previous attempts changed. When all training cases pass, probe a missing distinction using memory or an oracle if available, otherwise stop.
2. With memory, use recall with a query for a relevant prior exercise. With an oracle, use contrast with one new input varying a single decisive fact to probe an unresolved distinction. For a failed execution use repair with caseId and zero-based turn to demonstrate the first mistaken decision.
3. To teach a helper, choose boundary with its key and ids of teacher callId values from causal.boundaryUnitCases for that function. These examples preserve the actual named arguments and typed return. Prefer the smallest complementary set. When the task and function share the same interface, use examples with ids of complementary demonstrations from demonstrationIds when examples will teach the distinction. Use edit with complete replacement segments to teach a transferable rule. Keep each slot between its original pair of segments.
4. If repeated mistakes call for a registered fitting method, choose fit with its method name. Choose stop when the objective is covered or further practice is unhelpful.
