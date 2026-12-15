import { describe, it, expect } from 'vitest';
import {
  Tile, type Puzzle, type Frog, type Dir, launch, applyMove, newSetup, hopTargets, solve, generate, isGood,
  parseAuthored, AUTHORED_COUNT, score, stars, rotCost, RANGE, SCORE,
} from '../src/game/rules';

/** Build a puzzle from ASCII rows (. water, o pad, R rock, r reed, * bug, N/E/S/W frog). */
function P(rows: string[], budget = 5): Puzzle {
  const h = rows.length, w = rows[0].length;
  const tiles: Tile[] = [], bugs: number[] = [], frogs: Frog[] = [];
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    const c = y * w + x, fd = 'NESW'.indexOf(ch);
    tiles.push(ch === 'R' ? Tile.Rock : ch === 'r' ? Tile.Reed : ch === 'o' || fd >= 0 ? Tile.Pad : Tile.Water);
    if (ch === '*') bugs.push(c);
    if (fd >= 0) frogs.push({ cell: c, dir: fd as Dir });
  }));
  return { seed: 0, w, h, tiles, bugs, frogs, budget, range: RANGE, source: 'authored' };
}

describe('tongue', () => {
  it('eats bugs along the line up to the range limit', () => {
    const p = P(['E*****.']);
    const r = launch(p, p.frogs, 0);
    expect(r.eaten).toBe(RANGE);
    expect(r.events[0].stop).toBe('range');
    expect(r.events[0].path.length).toBe(RANGE);
  });
  it('stops at the board edge', () => {
    const p = P(['.*W']);
    const r = launch(p, p.frogs, 0);
    expect(r.events[0].stop).toBe('edge');
    expect(r.eaten).toBe(1);
  });
  it('is stopped by rocks and reeds; bugs behind are safe', () => {
    for (const b of ['R', 'r']) {
      const p = P([`E*${b}**..`]);
      const r = launch(p, p.frogs, 0);
      expect(r.eaten).toBe(1);
      expect(r.events[0].stop).toBe('blocker');
      expect(r.events[0].stopCell).toBe(2);
    }
  });
  it('stops at the first frog and triggers it in its own direction', () => {
    const p = P([
      'E*S..',
      '..*..',
      '..*..',
    ]);
    const r = launch(p, p.frogs, 0);
    expect(r.events.map((e) => e.frog)).toEqual([0, 1]);
    expect(r.events[0].hitFrog).toBe(1);
    expect(r.events[0].triggered).toBe(true);
    expect(r.eaten).toBe(3);
    expect(r.chain).toBe(2);
  });
  it('a frog beyond range is not triggered', () => {
    const p = P(['E****S']);
    const r = launch(p, p.frogs, 0);
    expect(r.chain).toBe(1);
  });
  it('handles cycles: frogs facing each other fire once each', () => {
    const p = P(['E**W']);
    const r = launch(p, p.frogs, 0);
    expect(r.chain).toBe(2);
    expect(r.events.length).toBe(2);
    expect(r.eaten).toBe(2); // second tongue finds the bugs already eaten
    expect(r.events[1].hitFrog).toBe(0);
    expect(r.events[1].triggered).toBe(false);
  });
  it('duplicate triggers: a frog hit twice fires only once and bugs score once', () => {
    // frogs 0 (E) and 1 (W, row 2) both end up hitting frog 2; frog 2 fires once.
    const p = P([
      'S.....',
      '*.....',
      'E*S*W.',
      '..*...',
    ]);
    // frog order by scan: (0,0)=0 S, (0,2)=1 E, (2,2)=2 S, (4,2)=3 W
    const r = launch(p, p.frogs, 0);
    expect(r.order).toEqual([0, 1, 2]);
    const fires = r.events.filter((e) => e.frog === 2).length;
    expect(fires).toBe(1);
    const r2 = launch(p, p.frogs, 3); // W hits frog 2 → S; frog 1 never hit
    expect(r2.order).toEqual([3, 2]);
    expect(r2.eaten).toBe(2);
  });
  it('deterministic FIFO order: breadth-first by trigger time', () => {
    const p = P([
      '.S.....',
      '.......',
      '.E..S..',
      '.......',
      '.N..E.W',
    ]);
    const a = launch(p, p.frogs, 0);
    const b = launch(p, p.frogs, 0);
    expect(a).toEqual(b);
    // 0 S hits 1(E at 1,2) → 1 E hits 2 (S at 4,2) → 2 S hits 4 (E at 4,4) → 4 E hits 5 (W) → 5 W hits 4 (fired)
    expect(a.order).toEqual([0, 1, 2, 4, 5]);
  });
});

describe('scoring', () => {
  it('scores bugs, chain bonus and unused moves', () => {
    expect(score(5, 3, 2)).toBe(5 * SCORE.bug + 2 * SCORE.chainFrog + 2 * SCORE.unusedMove);
    expect(score(0, 1, 0)).toBe(0);
  });
  it('chain scoring from a launch', () => {
    const p = P(['E*S..', '..*..', '..*..'], 4);
    const r = launch(p, p.frogs, 0);
    expect(score(r.eaten, r.chain, p.budget)).toBe(3 * 10 + 5 + 4 * 3);
  });
  it('stars relative to solver optimum', () => {
    expect(stars(10, 10)).toBe(3);
    expect(stars(6, 10)).toBe(2);
    expect(stars(5, 10)).toBe(1);
    expect(stars(0, 10)).toBe(0);
  });
});

describe('setup moves', () => {
  const p = P([
    'E.o..',
    '.o...',
    'R....',
  ], 2);
  it('rotates clockwise and counter-clockwise', () => {
    let s = newSetup(p);
    const r1 = applyMove(p, s, { kind: 'rotate', frog: 0, cw: true });
    expect(r1.ok && r1.setup.frogs[0].dir).toBe(2);
    const r2 = applyMove(p, s, { kind: 'rotate', frog: 0, cw: false });
    expect(r2.ok && r2.setup.frogs[0].dir).toBe(0);
    expect(s.frogs[0].dir).toBe(1); // input not mutated
    s = (r1 as { setup: typeof s }).setup;
    expect(s.used).toBe(1);
  });
  it('hops only to orthogonally adjacent empty lily pads', () => {
    const s = newSetup(p);
    expect(hopTargets(p, s.frogs, 0)).toEqual([]); // (1,0) water, (0,1) water
    const q = P(['EoW', 'o..', 'R..'], 3);
    const t = newSetup(q);
    expect(hopTargets(q, t.frogs, 0).sort()).toEqual([1, 3]);
    expect(applyMove(q, t, { kind: 'hop', frog: 0, to: 4 }).ok).toBe(false); // diagonal / water
    expect(applyMove(q, t, { kind: 'hop', frog: 0, to: 2 }).ok).toBe(false); // occupied by frog
    const ok = applyMove(q, t, { kind: 'hop', frog: 0, to: 1 });
    expect(ok.ok).toBe(true);
    if (ok.ok) { expect(ok.setup.frogs[0]).toEqual({ cell: 1, dir: 1 }); }
  });
  it('enforces the move budget', () => {
    let s = newSetup(p);
    for (let i = 0; i < 2; i++) { const r = applyMove(p, s, { kind: 'rotate', frog: 0, cw: true }); expect(r.ok).toBe(true); if (r.ok) s = r.setup; }
    const r = applyMove(p, s, { kind: 'rotate', frog: 0, cw: true });
    expect(r).toEqual({ ok: false, reason: 'budget' });
  });
  it('rotation cost is the shorter way round', () => {
    expect(rotCost(0, 1)).toBe(1); expect(rotCost(0, 3)).toBe(1); expect(rotCost(0, 2)).toBe(2); expect(rotCost(2, 2)).toBe(0);
  });
});

/** Replay a solver witness through the real move function. */
function replay(p: Puzzle, moves: ReturnType<typeof solve>['moves'], start: number) {
  let s = newSetup(p);
  for (const m of moves) { const r = applyMove(p, s, m); expect(r.ok).toBe(true); if (r.ok) s = r.setup; }
  return { s, r: launch(p, s.frogs, start) };
}

describe('solver and generator', () => {
  it('solver finds an obvious optimum on a tiny board', () => {
    const p = P(['N**.S', '....*', '....*'], 2);
    const sol = solve(p);
    expect(sol.maxBugs).toBe(4);
    const { r } = replay(p, sol.moves, sol.start);
    expect(r.eaten).toBe(4);
  });
  it('authored puzzles are valid and their witnesses replay', () => {
    for (let i = 0; i < AUTHORED_COUNT; i++) {
      const p = parseAuthored(i);
      const sol = solve(p);
      expect(isGood(p, sol)).toBe(true);
      const { s, r } = replay(p, sol.moves, sol.start);
      expect(s.used).toBeLessThanOrEqual(p.budget);
      expect(r.eaten).toBe(sol.maxBugs);
    }
  });
  it('generated puzzles (seeds 1..60): deterministic, valid, need a chain, naive launch clearly worse', () => {
    const stats: string[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const g = generate(seed);
      expect(generate(seed).puzzle).toEqual(g.puzzle);
      const p = g.puzzle, sol = g.solution;
      expect(p.budget).toBeGreaterThanOrEqual(5);
      expect(p.budget).toBeLessThanOrEqual(8);
      expect(p.frogs.length).toBeGreaterThanOrEqual(4);
      expect(isGood(p, sol)).toBe(true);
      expect(sol.chain).toBeGreaterThanOrEqual(3);
      expect(sol.naiveBugs * 2).toBeLessThanOrEqual(sol.maxBugs);
      // frogs sit on pads, bugs over water, nothing overlaps
      const cells = new Set(p.frogs.map((f) => f.cell));
      expect(cells.size).toBe(p.frogs.length);
      for (const f of p.frogs) expect(p.tiles[f.cell]).toBe(Tile.Pad);
      for (const b of p.bugs) expect(p.tiles[b]).toBe(Tile.Water);
      const { s, r } = replay(p, sol.moves, sol.start);
      expect(s.used).toBeLessThanOrEqual(p.budget);
      expect(r.eaten).toBe(sol.maxBugs);
      stats.push(`${seed}:${p.source}/${sol.maxBugs}b/${sol.naiveBugs}n/c${sol.chain}/${sol.moves.length}m`);
    }
    console.log(stats.join(' '));
  });
  it('brute force cross-check: no random setup beats the solver', () => {
    const g = generate(7);
    const p = g.puzzle;
    let seedState = 12345;
    const rnd = (n: number) => { seedState = (seedState * 1103515245 + 12345) >>> 0; return seedState % n; };
    for (let t = 0; t < 3000; t++) {
      let s = newSetup(p);
      const k = rnd(p.budget + 1);
      for (let i = 0; i < k; i++) {
        const f = rnd(p.frogs.length);
        const hops = hopTargets(p, s.frogs, f);
        const m = hops.length && rnd(3) === 0 ? { kind: 'hop' as const, frog: f, to: hops[rnd(hops.length)] } : { kind: 'rotate' as const, frog: f, cw: rnd(2) === 0 };
        const r = applyMove(p, s, m); if (r.ok) s = r.setup;
      }
      for (let st = 0; st < p.frogs.length; st++) {
        const r = launch(p, s.frogs, st);
        expect(r.eaten).toBeLessThanOrEqual(g.solution.maxBugs);
        expect(score(r.eaten, r.chain, p.budget - s.used)).toBeLessThanOrEqual(g.solution.bestScore);
      }
    }
  });
});
