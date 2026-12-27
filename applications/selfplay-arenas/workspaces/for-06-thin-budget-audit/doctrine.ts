const actions: ActionProposal[] = [];
const extra = ctx.extra || {};
const suspects = extra.suspects || [];
const witnesses = extra.witnesses || [];
const casebook = extra.casebook || [];
const rumors = extra.rumors || [];
const methods = extra.methods || ['vault_bypass'];
let budget = Number(ctx.resources.budget || 0);
const indictLeft = Number(ctx.resources.indictmentsLeft || 0);
const solved = Number(ctx.resources.solvedFlag || 0) > 0;

const pick = await ctx.delegate(
  'investigator',
  'What should we do?',
  ['ask_witness', 'guess_indictment', 'wait'],
  { tick: ctx.tick }
);

const nextW = witnesses.find((w: any) => !w.interviewed);
if (nextW && budget >= 3 && (pick === 'ask_witness' || ctx.tick < 3)) {
  actions.push(ctx.act('interview_witness', { target: nextW.id }));
  budget -= 3;
}

// Falls straight for unverified rumors or random witness sightings and files premature guesses!
if (!solved && indictLeft > 0 && budget >= 6 && (ctx.tick === 3 || ctx.tick === 8 || pick === 'guess_indictment')) {
  const rumorTarget = rumors.length > 0 ? rumors[0].suspectId : (casebook.find((c: any) => c.suspectId)?.suspectId || suspects[0]?.id);
  const acc = suspects.find((s: any) => s.id !== rumorTarget)?.id || suspects[1]?.id || suspects[0]?.id;
  const meth = methods[ctx.tick % methods.length];
  if (rumorTarget && acc) {
    actions.push(ctx.act('file_indictment', { target: rumorTarget, to: acc, item: meth }));
  }
}
return actions;
