const actions: ActionProposal[] = [];
const machines = ctx.nodes || [];
const extra = ctx.extra || {};
const jobs = extra.jobs || [];
const ready = jobs.filter((j: any) => j.status === 'ready');

const pick = await ctx.delegate(
  'dag_planner',
  'Where to queue jobs?',
  ['queue_bay_zero', 'wait_tick'],
  { tick: ctx.tick }
);

if (pick !== 'wait_tick' && ready.length > 0 && machines.length > 0) {
  actions.push(ctx.act('schedule_job', { target: String(ready[0].id), to: String(machines[0].id) }));
}
return actions;
