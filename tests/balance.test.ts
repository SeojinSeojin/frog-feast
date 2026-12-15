/**
 * Balance simulation (not a pass/fail gate beyond sanity): compares four strategies over seeds 1..40:
 *  naive  – no setup, best single launch;  random – random legal setup moves, best launch (avg of 20 tries);
 *  greedy – hill-climb one move at a time while it increases best-launch bugs;  solver – exhaustive optimum.
 * Numbers are copied into docs/BALANCE.md.
 */
import { it, expect } from 'vitest';
import { generate, newSetup, applyMove, hopTargets, launch, type Puzzle, type Setup, type Move } from '../src/game/rules';

const bestLaunch = (p: Puzzle, s: Setup) => Math.max(...s.frogs.map((_, i) => launch(p, s.frogs, i).eaten));
function allMoves(p: Puzzle, s: Setup): Move[] {
  const out: Move[] = [];
  s.frogs.forEach((_, i) => { out.push({ kind: 'rotate', frog: i, cw: true }, { kind: 'rotate', frog: i, cw: false }); for (const t of hopTargets(p, s.frogs, i)) out.push({ kind: 'hop', frog: i, to: t }); });
  return out;
}
function greedy(p: Puzzle): number {
  let s = newSetup(p), cur = bestLaunch(p, s);
  while (s.used < p.budget) {
    let best: Setup | null = null, bv = cur;
    for (const m of allMoves(p, s)) { const r = applyMove(p, s, m); if (r.ok) { const v = bestLaunch(p, r.setup); if (v > bv) { bv = v; best = r.setup; } } }
    if (!best) break;
    s = best; cur = bv;
  }
  return cur;
}
function random(p: Puzzle, seed: number): number {
  let x = seed * 7919 + 1;
  const rnd = (n: number) => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return x % n; };
  let tot = 0;
  for (let t = 0; t < 20; t++) {
    let s = newSetup(p);
    while (s.used < p.budget) { const ms = allMoves(p, s); const r = applyMove(p, s, ms[rnd(ms.length)]); if (r.ok) s = r.setup; }
    tot += bestLaunch(p, s);
  }
  return tot / 20;
}

it('strategy comparison over 40 seeds', () => {
  const rows: number[][] = [];
  for (let seed = 1; seed <= 40; seed++) {
    const g = generate(seed);
    rows.push([g.solution.naiveBugs, random(g.puzzle, seed), greedy(g.puzzle), g.solution.maxBugs, g.puzzle.bugs.length, g.solution.chain]);
  }
  const avg = (k: number) => rows.reduce((a, r) => a + r[k], 0) / rows.length;
  const greedyOpt = rows.filter((r) => r[2] === r[3]).length;
  const line = `naive ${avg(0).toFixed(2)} | random ${avg(1).toFixed(2)} | greedy ${avg(2).toFixed(2)} (optimal on ${greedyOpt}/40) | solver ${avg(3).toFixed(2)} | bugs on board ${avg(4).toFixed(2)} | optimal chain ${avg(5).toFixed(2)}`;
  console.log(line);
  expect(avg(0)).toBeLessThan(avg(3) / 2 + 0.01);
  expect(avg(2)).toBeLessThanOrEqual(avg(3));
});
