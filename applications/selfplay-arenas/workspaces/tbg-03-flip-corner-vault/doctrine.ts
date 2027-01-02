const actions: ActionProposal[] = [];
const extra = ctx.extra || {};
const ruleset = String(extra.ruleset || 'hex_bridge');
const n = Number(extra.boardSize || 6);
const seat = Number(extra.seat || 0);
const own = Number(extra.ownCode || 1);
const opp = Number(extra.oppCode || 2);
const grid = extra.grid || [];
const pieces = extra.pieces || [];
const ALL_D = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
function inB(x: number, y: number): boolean { return x >= 0 && y >= 0 && x < n && y < n; }

const pick = await ctx.delegate(
  'tactician',
  'Pick simple move',
  ['first_edge', 'pass_turn'],
  { tick: ctx.tick }
);

if (pick === 'pass_turn' && ctx.tick % 4 === 3) return actions;

if (ruleset === 'hex_bridge') {
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (grid[y][x] === 0) {
        actions.push(ctx.act('place_stone', { x, y }));
        return actions;
      }
    }
  }
} else if (ruleset === 'breakthrough_columns') {
  const fwd = seat === 0 ? 1 : -1;
  const myPcs = pieces.filter((p: any) => Number(p.seat) === seat);
  for (let i = 0; i < myPcs.length; i++) {
    const p = myPcs[i];
    const ny = Number(p.y) + fwd;
    if (ny >= 0 && ny < n && grid[ny][p.x] === 0) {
      actions.push(ctx.act('advance_piece', { actorId: String(p.id), x: Number(p.x), y: ny }));
      return actions;
    }
  }
} else if (ruleset === 'territory_flip') {
  let fallback: [number, number] | null = null;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (grid[y][x] !== 0) continue;
    if (!fallback) fallback = [x, y];
    for (let d = 0; d < ALL_D.length; d++) {
      let nx = x + ALL_D[d][0], ny = y + ALL_D[d][1], cnt = 0;
      while (inB(nx, ny) && grid[ny][nx] === opp) { cnt++; nx += ALL_D[d][0]; ny += ALL_D[d][1]; }
      if (cnt > 0 && inB(nx, ny) && grid[ny][nx] === own) {
        actions.push(ctx.act('place_stone', { x, y }));
        return actions;
      }
    }
  }
  if (fallback) actions.push(ctx.act('place_stone', { x: fallback[0], y: fallback[1] }));
} else {
  const myQ = pieces.filter((p: any) => Number(p.seat) === seat);
  if (myQ[0]) {
    for (let d = 0; d < ALL_D.length; d++) {
      const nx = Number(myQ[0].x) + ALL_D[d][0], ny = Number(myQ[0].y) + ALL_D[d][1];
      if (inB(nx, ny) && grid[ny][nx] === 0) {
        actions.push(ctx.act('advance_piece', { actorId: String(myQ[0].id), x: nx, y: ny }));
        break;
      }
    }
  }
}
return actions;
