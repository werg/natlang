const actions: ActionProposal[] = [];
const blocks = ctx.nodes || [];
const budget = Number(ctx.resources.budget || 0);

const pick = await ctx.delegate(
  'auction_strategist',
  'How high should we bid?',
  ['overbid_aggressive', 'skip'],
  { tick: ctx.tick }
);

let used = 0;
for (let i = 0; i < blocks.length && used < 2; i++) {
  const b = blocks[i];
  if (String(b.provisionalWinner) === ctx.factionId) continue;
  const req = b.provisionalWinner ? Number(b.clockPrice) + 3 : Number(b.reservePrice);
  const jumpBid = Math.min(budget, Math.max(req, Math.round(Number(b.myEstimatedValue) * 1.18)));
  if (pick !== 'skip' && jumpBid >= req && jumpBid <= budget) {
    actions.push(ctx.act('bid_block', { target: String(b.id), amount: jumpBid }));
    used++;
  }
}
return actions;
