/**
 * Frog Feast — pure rules (no DOM / THREE). Deterministic for a given seed.
 *
 * Board: W×H cells. Each cell is water, a lily pad, a rock or a reed clump (rocks and reeds block
 * tongues). Bugs hover over water cells. Frogs sit on lily pads and face N/E/S/W.
 *
 * Setup phase: a limited budget of moves. A move rotates one frog 90° (either way) or hops a frog
 * to an orthogonally adjacent empty lily pad (it keeps its facing).
 * Launch: one frog fires. A tongue travels up to RANGE cells along the facing line; it eats every
 * uneaten bug on the way and stops at the board edge, a blocker or the first frog. A frog that is
 * hit and has not yet fired/been queued joins a FIFO queue and fires in its own direction. Each
 * frog fires at most once, each bug scores once.
 */
import { Rng } from '../engine/rng';

export const Tile = { Water: 0, Pad: 1, Rock: 2, Reed: 3 } as const;
export type Tile = (typeof Tile)[keyof typeof Tile];
export type Dir = 0 | 1 | 2 | 3; // N E S W (N = row-1)
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;
export const DIR_NAMES = ['north', 'east', 'south', 'west'] as const;
export const RANGE = 4;

export interface Frog { cell: number; dir: Dir }

export interface Puzzle {
  seed: number;
  w: number;
  h: number;
  tiles: Tile[];
  /** Cell indices that hold a bug. */
  bugs: number[];
  /** Starting frogs (index = frog id). */
  frogs: Frog[];
  budget: number;
  range: number;
  /** 'gen' for generated, 'authored' for a hand-made fallback. */
  source: 'gen' | 'authored';
}

export type Move =
  | { kind: 'rotate'; frog: number; cw: boolean }
  | { kind: 'hop'; frog: number; to: number };

export interface Setup { frogs: Frog[]; used: number }

export const idx = (p: { w: number }, x: number, y: number) => y * p.w + x;
export const xy = (p: { w: number }, c: number) => ({ x: c % p.w, y: Math.floor(c / p.w) });
export const blocks = (t: Tile) => t === Tile.Rock || t === Tile.Reed;
export const rotCost = (from: Dir, to: Dir) => { const d = (to - from + 4) % 4; return d === 2 ? 2 : d === 0 ? 0 : 1; };

export function step(p: Puzzle, c: number, d: Dir): number {
  const { x, y } = xy(p, c);
  const nx = x + DX[d], ny = y + DY[d];
  if (nx < 0 || ny < 0 || nx >= p.w || ny >= p.h) return -1;
  return idx(p, nx, ny);
}

export function newSetup(p: Puzzle): Setup { return { frogs: p.frogs.map((f) => ({ ...f })), used: 0 }; }

export function frogAt(frogs: Frog[], c: number): number { return frogs.findIndex((f) => f.cell === c); }

/** Empty lily pads a frog may hop to right now. */
export function hopTargets(p: Puzzle, frogs: Frog[], i: number): number[] {
  const out: number[] = [];
  for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
    const c = step(p, frogs[i].cell, d);
    if (c >= 0 && p.tiles[c] === Tile.Pad && frogAt(frogs, c) < 0) out.push(c);
  }
  return out;
}

export type MoveResult = { ok: true; setup: Setup } | { ok: false; reason: 'budget' | 'illegal' };

/** Apply a setup move. Pure: returns a new Setup, never mutates the input. */
export function applyMove(p: Puzzle, s: Setup, m: Move): MoveResult {
  if (m.frog < 0 || m.frog >= s.frogs.length) return { ok: false, reason: 'illegal' };
  if (s.used >= p.budget) return { ok: false, reason: 'budget' };
  const frogs = s.frogs.map((f) => ({ ...f }));
  const f = frogs[m.frog];
  if (m.kind === 'rotate') {
    f.dir = ((f.dir + (m.cw ? 1 : 3)) % 4) as Dir;
  } else {
    if (!hopTargets(p, s.frogs, m.frog).includes(m.to)) return { ok: false, reason: 'illegal' };
    f.cell = m.to;
  }
  return { ok: true, setup: { frogs, used: s.used + 1 } };
}

export interface FireEvent {
  frog: number;
  from: number;
  dir: Dir;
  /** Cells the tongue passes over, in order (excluding the stop cell). */
  path: number[];
  /** Bugs eaten by this tongue (subset of path, in order). */
  eaten: number[];
  stop: 'range' | 'edge' | 'blocker' | 'frog';
  /** Cell where the tongue stopped against a blocker/frog (or -1). */
  stopCell: number;
  hitFrog: number;
  /** True if the hit frog was newly queued by this tongue. */
  triggered: boolean;
}

export interface LaunchResult { events: FireEvent[]; eaten: number; chain: number; order: number[] }

/** Deterministic chain resolution with a FIFO queue. */
export function launch(p: Puzzle, frogs: Frog[], start: number): LaunchResult {
  const n = frogs.length;
  const queued = new Array<boolean>(n).fill(false);
  const bug = new Uint8Array(p.w * p.h);
  for (const b of p.bugs) bug[b] = 1;
  const occ = new Int8Array(p.w * p.h).fill(-1);
  frogs.forEach((f, i) => { occ[f.cell] = i; });
  const queue = [start];
  queued[start] = true;
  const events: FireEvent[] = [];
  let eaten = 0;
  for (let qi = 0; qi < queue.length; qi++) {
    const i = queue[qi];
    const f = frogs[i];
    const ev: FireEvent = { frog: i, from: f.cell, dir: f.dir, path: [], eaten: [], stop: 'range', stopCell: -1, hitFrog: -1, triggered: false };
    let c = f.cell;
    for (let s = 1; s <= p.range; s++) {
      c = step(p, c, f.dir);
      if (c < 0) { ev.stop = 'edge'; break; }
      if (blocks(p.tiles[c])) { ev.stop = 'blocker'; ev.stopCell = c; break; }
      const j = occ[c];
      if (j >= 0) {
        ev.stop = 'frog'; ev.stopCell = c; ev.hitFrog = j;
        if (!queued[j]) { queued[j] = true; queue.push(j); ev.triggered = true; }
        break;
      }
      ev.path.push(c);
      if (bug[c]) { bug[c] = 0; ev.eaten.push(c); eaten++; }
    }
    events.push(ev);
  }
  return { events, eaten, chain: queue.length, order: queue };
}

/** Single-tongue preview (what the selected frog would reach on its own). */
export function preview(p: Puzzle, frogs: Frog[], i: number): FireEvent {
  const only = launch(p, frogs, i).events[0];
  return only;
}

// ---- scoring ------------------------------------------------------------------------------
export const SCORE = { bug: 10, chainFrog: 5, unusedMove: 3 };
export function score(eaten: number, chain: number, unused: number): number {
  return eaten * SCORE.bug + Math.max(0, chain - 1) * SCORE.chainFrog + unused * SCORE.unusedMove;
}
export function stars(eaten: number, maxBugs: number): number {
  if (eaten <= 0 || maxBugs <= 0) return 0;
  if (eaten >= maxBugs) return 3;
  if (eaten >= Math.ceil(maxBugs * 0.6)) return 2;
  return 1;
}

// ---- solver ---------------------------------------------------------------------------------
export interface Solution {
  maxBugs: number;
  bestScore: number;
  /** Best bugs with zero setup moves (just pick the best launch frog). */
  naiveBugs: number;
  /** Best bugs achievable when only one frog fires (any setup within budget). */
  soloBugs: number;
  /** Chain length of the witness. */
  chain: number;
  /** Moves of a witness reaching maxBugs (fewest moves among max-bug configs found first by score). */
  moves: Move[];
  start: number;
  states: number;
}

/**
 * Exhaustive solver. Hops and rotations commute (a hop keeps the facing), so the cheapest way to
 * reach (positions, facings) = BFS hop distance to the positions + Σ min rotation cost per frog.
 * We BFS position configurations within the budget, then enumerate facings with budget pruning
 * and simulate a launch from every frog.
 */
export function solve(p: Puzzle): Solution {
  const n = p.frogs.length;
  type Node = { cells: number[]; cost: number; parent: Node | null; move: Move | null };
  const key = (cells: number[]) => cells.join(',');
  const start: Node = { cells: p.frogs.map((f) => f.cell), cost: 0, parent: null, move: null };
  const seen = new Map<string, Node>([[key(start.cells), start]]);
  const layer: Node[] = [start];
  for (let qi = 0; qi < layer.length; qi++) {
    const nd = layer[qi];
    if (nd.cost >= p.budget) continue;
    const frogs = nd.cells.map((c, i) => ({ cell: c, dir: p.frogs[i].dir }));
    for (let i = 0; i < n; i++) {
      for (const t of hopTargets(p, frogs, i)) {
        const cells = nd.cells.slice(); cells[i] = t;
        const k = key(cells);
        if (seen.has(k)) continue;
        const child: Node = { cells, cost: nd.cost + 1, parent: nd, move: { kind: 'hop', frog: i, to: t } };
        seen.set(k, child); layer.push(child);
      }
    }
  }
  let best = { bugs: -1, score: -1, chain: 0, node: start, dirs: p.frogs.map((f) => f.dir), start: 0 };
  let soloBugs = 0, naiveBugs = 0, states = 0;
  const dirs = new Array<Dir>(n);
  const frogs: Frog[] = p.frogs.map((f) => ({ ...f }));
  for (const nd of layer) {
    for (let i = 0; i < n; i++) frogs[i].cell = nd.cells[i];
    const rec = (i: number, cost: number) => {
      if (i === n) {
        for (let k = 0; k < n; k++) frogs[k].dir = dirs[k];
        for (let s = 0; s < n; s++) {
          states++;
          const r = launch(p, frogs, s);
          const sc = score(r.eaten, r.chain, p.budget - cost);
          if (r.chain === 1 && r.eaten > soloBugs) soloBugs = r.eaten;
          if (cost === 0 && r.eaten > naiveBugs) naiveBugs = r.eaten;
          if (r.eaten > best.bugs || (r.eaten === best.bugs && sc > best.score)) {
            best = { bugs: r.eaten, score: sc, chain: r.chain, node: nd, dirs: dirs.slice(), start: s };
          }
        }
        return;
      }
      for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
        const c = cost + rotCost(p.frogs[i].dir, d);
        if (c > p.budget) continue;
        dirs[i] = d;
        rec(i + 1, c);
      }
    };
    rec(0, nd.cost);
  }
  // best score may come from a config with fewer bugs but more unused moves: compute separately.
  let bestScore = 0;
  for (const nd of layer) {
    for (let i = 0; i < n; i++) frogs[i].cell = nd.cells[i];
    const rec = (i: number, cost: number) => {
      if (i === n) {
        for (let k = 0; k < n; k++) frogs[k].dir = dirs[k];
        for (let s = 0; s < n; s++) {
          const r = launch(p, frogs, s);
          bestScore = Math.max(bestScore, score(r.eaten, r.chain, p.budget - cost));
        }
        return;
      }
      for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
        const c = cost + rotCost(p.frogs[i].dir, d);
        if (c > p.budget) continue;
        dirs[i] = d; rec(i + 1, c);
      }
    };
    rec(0, nd.cost);
  }
  // witness moves: hops along BFS parents, then rotations
  const hops: Move[] = [];
  for (let nd: Node | null = best.node; nd && nd.move; nd = nd.parent) hops.unshift(nd.move);
  const rots: Move[] = [];
  for (let i = 0; i < n; i++) {
    const d = (best.dirs[i] - p.frogs[i].dir + 4) % 4;
    if (d === 1) rots.push({ kind: 'rotate', frog: i, cw: true });
    else if (d === 3) rots.push({ kind: 'rotate', frog: i, cw: false });
    else if (d === 2) rots.push({ kind: 'rotate', frog: i, cw: true }, { kind: 'rotate', frog: i, cw: true });
  }
  return { maxBugs: best.bugs, bestScore, naiveBugs, soloBugs, chain: best.chain, moves: [...hops, ...rots], start: best.start, states };
}

/** Generator acceptance rules (also asserted in tests). */
export function isGood(p: Puzzle, s: Solution): boolean {
  return s.maxBugs >= 6 && s.chain >= 3 && s.naiveBugs * 2 <= s.maxBugs && s.soloBugs + 3 <= s.maxBugs;
}

// ---- generator ----------------------------------------------------------------------------
const hashSeed = (seed: number, k: number) => (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(k + 1, 0xc2b2ae35)) >>> 0;

/** Plant a chain, decorate, scramble it within the budget. Returns null if planting failed. */
export function tryBuild(seed: number, rng: Rng): Puzzle | null {
  const w = 7, h = 7, N = w * h;
  const tiles: Tile[] = new Array(N).fill(Tile.Water);
  const bugs = new Set<number>();
  const reserved = new Set<number>(); // tongue path cells of the planted solution
  const nFrogs = 4 + rng.int(2);
  const sol: Frog[] = [];
  const pz = { w, h } as Puzzle;
  const free = (c: number) => c >= 0 && tiles[c] === Tile.Water && !reserved.has(c) && !bugs.has(c);
  let cur = idx(pz, 1 + rng.int(5), 1 + rng.int(5));
  tiles[cur] = Tile.Pad;
  let prevDir: Dir = -1 as unknown as Dir;
  for (let i = 0; i < nFrogs; i++) {
    const last = i === nFrogs - 1;
    const dirOpts = rng.shuffle([0, 1, 2, 3] as Dir[]).filter((d) => prevDir < 0 || d !== (prevDir + 2) % 4);
    let placed = false;
    for (const d of dirOpts) {
      const lens = rng.shuffle(last ? [3, 4] : [2, 3, 4]);
      for (const L of lens) {
        const cells: number[] = [];
        let c = cur, ok = true;
        for (let s = 1; s <= L; s++) {
          c = step(pz, c, d);
          if (c < 0 || !free(c)) { ok = false; break; }
          cells.push(c);
        }
        if (!ok) continue;
        if (!last) {
          const target = cells.pop()!;
          // don't park a frog right next to another frog's pad (keeps it readable)
          if (sol.some((f) => f.cell === target)) continue;
          sol.push({ cell: cur, dir: d });
          for (const pc of cells) { reserved.add(pc); if (rng.float() < 0.85) bugs.add(pc); }
          tiles[target] = Tile.Pad;
          cur = target;
        } else {
          sol.push({ cell: cur, dir: d });
          for (const pc of cells) { reserved.add(pc); if (rng.float() < 0.8) bugs.add(pc); }
        }
        prevDir = d; placed = true; break;
      }
      if (placed) break;
    }
    if (!placed) return null;
  }
  const frogCells = new Set(sol.map((f) => f.cell));
  const waterCells = () => Array.from({ length: N }, (_, c) => c).filter((c) => free(c) && !frogCells.has(c));
  // extra empty pads next to frogs (hop options)
  const extraPads = 2 + rng.int(3);
  for (let k = 0; k < extraPads; k++) {
    const f = rng.pick(sol);
    const c = step(pz, f.cell, rng.int(4) as Dir);
    if (free(c) && !frogCells.has(c)) tiles[c] = Tile.Pad;
  }
  // decoy bugs and blockers
  const decoys = 2 + rng.int(3);
  for (let k = 0; k < decoys; k++) { const ws = waterCells(); if (ws.length) bugs.add(rng.pick(ws)); }
  const nBlock = 4 + rng.int(4);
  for (let k = 0; k < nBlock; k++) { const ws = waterCells(); if (ws.length) tiles[rng.pick(ws)] = rng.float() < 0.5 ? Tile.Rock : Tile.Reed; }
  // scramble: maybe hop one frog off its planted pad, then rotate frogs away from the solution
  const frogs = sol.map((f) => ({ ...f }));
  let cost = 0;
  if (rng.float() < 0.55) {
    const order = rng.shuffle(frogs.map((_, i) => i));
    for (const i of order) {
      const t = hopTargets({ ...pz, tiles } as Puzzle, frogs, i);
      if (t.length) { frogs[i].cell = rng.pick(t); cost++; break; }
    }
  }
  const target = 4 + rng.int(3);
  const order = rng.shuffle(frogs.map((_, i) => i));
  for (const i of order) {
    if (cost >= target) break;
    const r = rng.float() < 0.3 && cost + 2 <= target ? 2 : 1;
    const ccw = rng.float() < 0.5;
    frogs[i].dir = ((frogs[i].dir + (r === 2 ? 2 : ccw ? 3 : 1)) % 4) as Dir;
    cost += r;
  }
  if (cost < 4) return null;
  const budget = Math.min(8, Math.max(5, cost + rng.int(2)));
  return { seed, w, h, tiles, bugs: [...bugs].sort((a, b) => a - b), frogs, budget, range: RANGE, source: 'gen' };
}

export interface Generated { puzzle: Puzzle; solution: Solution; attempts: number }

export function generate(seed: number, maxAttempts = 80): Generated {
  for (let a = 0; a < maxAttempts; a++) {
    const rng = new Rng(hashSeed(seed, a));
    const p = tryBuild(seed, rng);
    if (!p) continue;
    const s = solve(p);
    if (isGood(p, s)) return { puzzle: p, solution: s, attempts: a + 1 };
  }
  const p = authored(seed);
  return { puzzle: p, solution: solve(p), attempts: maxAttempts };
}

// ---- authored fallbacks -------------------------------------------------------------------
// Legend: . water  o lily pad  R rock  r reed  * bug (over water)  N/E/S/W frog on a pad
const AUTHORED: { rows: string[]; budget: number }[] = [
  {
    budget: 6,
    rows: [
      '.......',
      'N***E..',
      '*...*..',
      '*.o.*.R',
      '*...*..',
      'S***N..',
      '..r....',
    ],
  },
  {
    budget: 5,
    rows: [
      '.E***N.',
      '.*...*.',
      '.*...*R',
      '.oS**E.',
      'r......',
      '...R..*',
      '.......',
    ],
  },
  {
    budget: 7,
    rows: [
      '....E*W',
      '....*.*',
      '....*.*',
      'W***S.*',
      '*.R...*',
      '*...o..',
      'E..r...',
    ],
  },
];
export const AUTHORED_COUNT = AUTHORED.length;

export function parseAuthored(i: number, seed = i): Puzzle {
  const a = AUTHORED[i % AUTHORED.length];
  const h = a.rows.length, w = a.rows[0].length;
  const tiles: Tile[] = [], bugs: number[] = [], frogs: Frog[] = [];
  a.rows.forEach((row, y) => [...row].forEach((ch, x) => {
    const c = y * w + x;
    const fd = 'NESW'.indexOf(ch);
    tiles.push(ch === 'R' ? Tile.Rock : ch === 'r' ? Tile.Reed : ch === 'o' || fd >= 0 ? Tile.Pad : Tile.Water);
    if (ch === '*') bugs.push(c);
    if (fd >= 0) frogs.push({ cell: c, dir: fd as Dir });
  }));
  return { seed, w, h, tiles, bugs, frogs, budget: a.budget, range: RANGE, source: 'authored' };
}
export function authored(seed: number): Puzzle { return parseAuthored(seed % AUTHORED.length, seed); }
