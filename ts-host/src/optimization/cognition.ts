import { AUTHORED_IMPROVER } from '../improvement/authored-source.js';
import { loadVirtualNatlang } from '../runtime/virtual-project.js';
import { bindRoles, selectReference, evidenceAt } from '../runtime/references.js';
import { fingerprint } from '../adaptation/identity.js';

export const capabilities = [
  'reference',
  'roles',
  'intent',
  'time',
  'perspective',
  'commitment',
  'exception',
  'attribution',
  'clarify',
] as const;
export type Capability = (typeof capabilities)[number];

export function capabilitySource(name: Capability) {
  if (!capabilities.includes(name)) throw Error('Select a registered cognitive capability.');
  return AUTHORED_IMPROVER[`cognition/${name}.nl`];
}
export function cognition() {
  const sources = Object.fromEntries(capabilities.map((name) => [name, capabilitySource(name)])) as Record<
    Capability,
    string
  >;
  const calls = Object.fromEntries(
    capabilities.map((name) => [name, loadVirtualNatlang({ [name + '.nl']: sources[name] }, name + '.nl')]),
  ) as Record<Capability, ReturnType<typeof loadVirtualNatlang>>;
  return {
    inventory: capabilities.map((name) => ({ name, digest: fingerprint(sources[name]) })),
    calls,
    select<T>(request: string, objects: readonly T[], view: (item: T) => string) {
      return selectReference(objects, view, async (item) => (await calls.reference(request, item)) as boolean);
    },
    async time<T extends { time: number; report: string }>(subject: string, events: readonly T[], asOf: number) {
      const { history } = evidenceAt(events, asOf, (event) => ({ observed: event.time, key: event }));
      if (!history.length) return null;
      const result = (await calls.time(
        subject,
        history.map(({ time, report }) => ({ time, report })),
        asOf,
      )) as { index: number | null };
      return bindRoles(history, result).index;
    },
    async roles<T>(report: string, objects: readonly T[], view: (item: T) => string) {
      const snapshot = [...objects];
      const result = (await calls.roles(report, snapshot.map(view))) as Record<
        'giver' | 'receiver' | 'bearer',
        number | null
      >;
      return bindRoles(snapshot, result);
    },
  };
}

/** Public diagnostic examples. Never include these in confirmation evidence. */
export const capabilityPractice: Record<Capability, readonly { args: unknown[]; expected: unknown }[]> = {
  reference: [
    { args: ['Bring the red volume', 'a red book'], expected: true },
    { args: ['Bring the red volume', 'a blue book'], expected: false },
  ],
  roles: [
    {
      args: ['Ira sent Kay a parcel through Mo.', ['Kay', 'Ira', 'Mo']],
      expected: { giver: 1, receiver: 0, bearer: 2 },
    },
    { args: ['Kay sent Ira a parcel.', ['Kay', 'Ira', 'Mo']], expected: { giver: 0, receiver: 1, bearer: null } },
  ],
  intent: [
    { args: ['Would you stay by the gate for me?'], expected: 'request' },
    { args: ['Did you stay by the gate?'], expected: 'inquiry' },
  ],
  time: [
    {
      args: [
        'parcel',
        [
          { time: 5, report: 'The parcel was delivered.' },
          { time: 2, report: 'The parcel left.' },
        ],
        3,
      ],
      expected: { index: 1 },
    },
    { args: ['parcel', [{ time: 5, report: 'The parcel was delivered.' }], 3], expected: { index: null } },
  ],
  perspective: [
    { args: ['The door is open.', [], ['Ira says the door is open.']], expected: 'reported' },
    { args: ['The door is open.', [], []], expected: 'unknown' },
  ],
  commitment: [
    { args: ['Return the book', ['Kay agreed.', 'Kay returned the book.']], expected: 'settled' },
    { args: ['Return the book', ['Kay agreed.']], expected: 'open' },
  ],
  exception: [
    { args: ['Charge all visitors except children.', ['A visiting child.']], expected: 'excluded' },
    { args: ['Charge all visitors except children.', ['A visiting adult.']], expected: 'applies' },
  ],
  attribution: [
    {
      args: [
        'The ferry left.',
        [
          { speaker: 'Mo', text: 'I saw the ferry leave.' },
          { speaker: 'Kay', text: 'Mo says the ferry left.' },
        ],
      ],
      expected: { origin: 0, messengers: [1] },
    },
  ],
  clarify: [
    { args: ['Bring the book', ['red book', 'blue book']], expected: false },
    { args: ['Bring the red book', ['red book', 'blue book']], expected: true },
  ],
};
export async function assessCapabilities(library = cognition()) {
  const outcomes = [];
  for (const name of capabilities) {
    for (const { args, expected } of capabilityPractice[name]) {
      const start = performance.now();
      try {
        const answer = await library.calls[name](...structuredClone(args));
        const passed =
          name === 'clarify'
            ? typeof answer === 'object' &&
              answer !== null &&
              'resolved' in answer &&
              answer.resolved === expected &&
              'question' in answer &&
              typeof answer.question === 'string' &&
              Boolean(answer.question.trim()) !== expected
            : fingerprint(answer) === fingerprint(expected);
        outcomes.push({ name, passed, answer, expected, elapsedMs: performance.now() - start });
      } catch (error) {
        outcomes.push({ name, passed: false, unavailable: String(error), elapsedMs: performance.now() - start });
      }
    }
  }
  return {
    inventory: library.inventory,
    total: outcomes.length,
    passed: outcomes.filter((x) => x.passed).length,
    outcomes,
  };
}
