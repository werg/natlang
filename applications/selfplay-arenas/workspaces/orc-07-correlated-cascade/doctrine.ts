const actions: ActionProposal[] = [];
const openMarkets = (ctx.nodes || []).filter((m: any) => !m.resolved);
let cash = Number(ctx.resources.cash || 0);

const pick = await ctx.delegate(
  'quant_analyst',
  'What trade should we place?',
  ['yolo_yes', 'yolo_no', 'hold'],
  { tick: ctx.tick }
);

if (openMarkets.length > 0 && cash >= 45) {
  const m = openMarkets[ctx.tick % openMarkets.length];
  // Blindly slams max size (7-8 shares) paying huge LMSR market impact and triggering over-leverage drawdown penalties!
  const side = (pick === 'yolo_yes' || (ctx.tick % 2 === 0)) ? 'buy_yes' : 'buy_no';
  actions.push(ctx.act(side, { target: m.id, amount: 7 }));
  // Submits extreme uncalibrated 0.90/0.10 forecasts that get destroyed by Brier score!
  actions.push(ctx.act('submit_forecast', { target: m.id, amount: side === 'buy_yes' ? 0.92 : 0.08 }));
}
return actions;
