import '@fontsource/fredoka/400.css';
import '@fontsource/fredoka/600.css';
import './engine/styles.css';
import './game/game.css';
import * as THREE from 'three';
import { Stage } from './engine/stage';
import { Shell } from './engine/ui';
import { Tweens } from './engine/tween';
import { Particles } from './engine/particles';
import { runLoop, exposeTestHook, urlSeed } from './engine/loop';
import { randomSeed } from './engine/rng';
import { audio } from './engine/audio';
import {
  type Puzzle, type Setup, type Move, type Solution, type LaunchResult, DIR_NAMES,
  generate, newSetup, applyMove, hopTargets, frogAt, preview, launch, score, stars, xy,
} from './game/rules';
import { PondView } from './game/view';

// Shell before Stage (Stage reads the HUD bar height).
const shell = new Shell({ title: 'Frog Feast', ns: 'frog-feast' });
const stage = new Stage(document.getElementById('app')!, {
  background: '#cfe8e4', pitch: 62, skyColor: '#f2fbff', groundColor: '#6f9f8a', sunColor: '#fff4dc', sunIntensity: 2.1, hemiIntensity: 1.6, shadowSize: 7,
});
const tweens = new Tweens();
const fx = new Particles(stage.scene);
const view = new PondView(stage.scene, tweens, fx);
audio.musicRoot = 62;

// ---- action bar (bottom) -----------------------------------------------------------------
const ICON = {
  ccw: '<svg viewBox="0 0 24 24"><path d="M8 5.5A8 8 0 1 1 4.6 14" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M3.5 3.8 8.3 5.4 6.7 10.2" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cw: '<svg viewBox="0 0 24 24"><path d="M16 5.5A8 8 0 1 0 19.4 14" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M20.5 3.8 15.7 5.4 17.3 10.2" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 7 4 12l5 5" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 12H14a5 5 0 0 1 0 10h-2" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>',
  launch: '<svg viewBox="0 0 24 24"><path d="M4 12h11" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="18" cy="12" r="3.4" fill="currentColor"/></svg>',
};
const actions = document.createElement('div');
actions.className = 'actions';
actions.innerHTML = `
  <button class="act" id="btn-ccw" aria-label="Rotate frog left (Q)" title="Rotate left (Q)">${ICON.ccw}<span>Left</span></button>
  <button class="act" id="btn-cw" aria-label="Rotate frog right (E)" title="Rotate right (E)">${ICON.cw}<span>Right</span></button>
  <button class="act" id="btn-undo" aria-label="Undo (Z)" title="Undo (Z)">${ICON.undo}<span>Undo</span></button>
  <button class="act launch" id="btn-launch" aria-label="Launch the chain (Space)" title="Launch (Space)">${ICON.launch}<span>Launch</span></button>`;
shell.root.appendChild(actions);
const btn = (id: string) => actions.querySelector(`#${id}`) as HTMLButtonElement;

// ---- game state ---------------------------------------------------------------------------
type Phase = 'intro' | 'setup' | 'animating' | 'result';
let phase: Phase = 'intro';
let seed = urlSeed() ?? randomSeed();
let puzzle!: Puzzle;
let solution!: Solution;
let setup!: Setup;
let history: Setup[] = [];
let selected = -1;
let hovered = -1;
let result: (LaunchResult & { score: number; stars: number; newBest: boolean }) | null = null;
let liveEaten = 0, liveChain = 0;
let puzzleNo = shell.store.get('puzzleNo', 1);

function bestFor(s: number): number { return shell.store.get(`best:${s}`, 0); }

function hud(): void {
  shell.stat('puzzle', 'Puzzle', `#${puzzleNo}`);
  shell.stat('moves', 'Moves left', `${puzzle.budget - setup.used}/${puzzle.budget}`);
  shell.stat('bugs', 'Bugs', phase === 'animating' || phase === 'result' ? `${liveEaten}/${puzzle.bugs.length}` : `${puzzle.bugs.length}`);
  shell.stat('chain', 'Chain', liveChain ? `×${liveChain}` : '–');
  shell.stat('best', 'Best', bestFor(puzzle.seed) || '–');
  const setupPhase = phase === 'setup';
  btn('btn-ccw').disabled = !setupPhase || selected < 0 || setup.used >= puzzle.budget;
  btn('btn-cw').disabled = !setupPhase || selected < 0 || setup.used >= puzzle.budget;
  btn('btn-undo').disabled = !setupPhase || history.length === 0;
  btn('btn-launch').disabled = !setupPhase;
  btn('btn-launch').classList.toggle('ready', setupPhase && selected >= 0);
  actions.classList.toggle('hidden', phase === 'intro');
}

function hint(): void {
  if (phase !== 'setup') { shell.setHint(''); return; }
  const left = puzzle.budget - setup.used;
  if (selected < 0) shell.setHint(left > 0 ? 'Tap a frog to pick it.' : 'Out of moves — pick a frog and Launch!');
  else {
    const f = setup.frogs[selected];
    const pv = preview(puzzle, setup.frogs, selected);
    const tail = pv.stop === 'frog' ? ', then wakes a frog' : '';
    shell.setHint(left > 0
      ? `Facing ${DIR_NAMES[f.dir]}: ${pv.eaten.length} bug${pv.eaten.length === 1 ? '' : 's'}${tail}. Tap again to turn, glowing pad to hop.`
      : `Facing ${DIR_NAMES[f.dir]}: ${pv.eaten.length} bug${pv.eaten.length === 1 ? '' : 's'}${tail}. Launch!`);
  }
}

function refreshSelection(): void {
  if (phase === 'setup' && selected < 0 && hovered >= 0) view.showSelection(setup.frogs, hovered, preview(puzzle, setup.frogs, hovered), [], false);
  else if (phase !== 'setup' || selected < 0) view.showSelection(setup.frogs, -1, null, []);
  else {
    const hops = setup.used < puzzle.budget ? hopTargets(puzzle, setup.frogs, selected) : [];
    view.showSelection(setup.frogs, selected, preview(puzzle, setup.frogs, selected), hops);
  }
  hud(); hint();
}

function loadPuzzle(s: number): void {
  seed = s;
  const g = generate(s);
  puzzle = g.puzzle; solution = g.solution;
  setup = newSetup(puzzle); history = []; selected = -1; hovered = -1; result = null; liveEaten = 0; liveChain = 0;
  view.build(puzzle, setup.frogs);
  stage.setFocus(view.focusBox());
  if (phase !== 'intro') phase = 'setup';
  refreshSelection();
}

function retry(): void {
  setup = newSetup(puzzle); history = []; selected = -1; hovered = -1; result = null; liveEaten = 0; liveChain = 0;
  view.placeFrogs(setup.frogs); view.resetBugs();
  phase = 'setup';
  refreshSelection();
}

function nextPuzzle(): void {
  puzzleNo++; shell.store.set('puzzleNo', puzzleNo);
  phase = 'setup';
  loadPuzzle((seed + 1) >>> 0);
}

async function doMove(m: Move): Promise<void> {
  if (phase !== 'setup') return;
  const r = applyMove(puzzle, setup, m);
  if (!r.ok) {
    audio.invalid();
    shell.toast(r.reason === 'budget' ? 'No setup moves left' : "Can't hop there");
    return;
  }
  history.push(setup);
  setup = r.setup;
  phase = 'animating';
  view.showSelection(setup.frogs, -1, null, []);
  if (m.kind === 'rotate') await view.rotateFrog(m.frog, setup.frogs[m.frog].dir);
  else await view.hopFrog(m.frog, m.to);
  phase = 'setup';
  refreshSelection();
}

function undo(): void {
  if (phase !== 'setup' || !history.length) return;
  setup = history.pop()!;
  view.placeFrogs(setup.frogs);
  audio.tap(0.8);
  refreshSelection();
}

async function doLaunch(): Promise<void> {
  if (phase !== 'setup') return;
  if (selected < 0) { audio.invalid(); shell.toast('Pick a frog to start the chain'); return; }
  phase = 'animating';
  const start = selected;
  selected = -1;
  view.showSelection(setup.frogs, -1, null, []);
  const r = launch(puzzle, setup.frogs, start);
  liveEaten = 0; liveChain = 0;
  hud(); shell.setHint('');
  for (let i = 0; i < r.events.length; i++) {
    liveChain = i + 1;
    hud();
    if (i > 0) shell.toast(`Chain ×${liveChain}!`, 900);
    await view.fire(r.events[i], () => { liveEaten++; hud(); }, i);
  }
  const unused = puzzle.budget - setup.used;
  const sc = score(r.eaten, r.chain, unused);
  const st = stars(r.eaten, solution.maxBugs);
  const prev = bestFor(puzzle.seed);
  const newBest = sc > prev;
  if (newBest) shell.store.set(`best:${puzzle.seed}`, sc);
  result = { ...r, score: sc, stars: st, newBest };
  phase = 'result';
  hud();
  if (st === 3) audio.win(); else if (st >= 1) audio.chime(3 + st); else audio.lose();
  await view.celebrate(st);
  showResult();
}

const starSvg = (on: boolean) => `<svg class="star ${on ? 'on' : ''}" viewBox="0 0 24 24"><path d="M12 2.8l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.7l-5.6 3.1 1.3-6.2L3 9.3l6.3-.7z"/></svg>`;

function showResult(): void {
  if (!result) return;
  const r = result;
  const perfect = r.eaten >= solution.maxBugs;
  shell.card(`
    <h2>${perfect ? 'Perfect feast!' : r.stars >= 2 ? 'Tasty chain!' : r.eaten ? 'A little snack' : 'Still hungry…'}</h2>
    <div class="stars">${[1, 2, 3].map((i) => starSvg(r.stars >= i)).join('')}</div>
    <div class="big" id="result-score">${r.score}</div>
    <div class="result-grid">
      <div><b id="result-bugs">${r.eaten}/${puzzle.bugs.length}</b><span>bugs eaten</span></div>
      <div><b id="result-chain">×${r.chain}</b><span>frog chain</span></div>
      <div><b>${puzzle.budget - setup.used}</b><span>moves spare</span></div>
    </div>
    <p>${perfect ? 'You matched the pond’s best: ' : 'Best possible: '}<b>${solution.maxBugs} bugs</b> (top score ${solution.bestScore}).</p>
    ${r.newBest ? '<p class="record">New best for this pond!</p>' : `<p>Your best here: ${bestFor(puzzle.seed)}</p>`}
    <p class="seed">Puzzle #${puzzleNo} · seed ${puzzle.seed}${puzzle.source === 'authored' ? ' (classic pond)' : ''}</p>`,
  [
    { label: 'Retry', primary: !perfect, id: 'btn-retry', onClick: retry },
    { label: 'Next puzzle', primary: perfect, id: 'btn-next', onClick: nextPuzzle },
  ]);
}

function showRules(first: boolean): void {
  shell.card(`
    <h2>Frog Feast</h2>
    <p>Turn and hop the frogs with a few setup moves, then launch <b>one</b> tongue — every frog it hits fires too. Eat as many bugs as you can!</p>
    <ul>
      <li>Tap a frog to pick it; tap it again (or <b>Right</b>) to turn it. <b>Left</b> turns the other way.</li>
      <li>Tap a glowing lily pad to hop there. Each turn or hop costs one move.</li>
      <li>Tongues reach 4 cells and stop at rocks, reeds and the first frog.</li>
      <li>Pick your starter frog and press <b>Launch</b>.</li>
    </ul>`,
  [{ label: first ? 'Play' : 'Back to the pond', primary: true, id: 'play', onClick: () => { if (phase === 'intro') { phase = 'setup'; refreshSelection(); } } }]);
}

// ---- input ------------------------------------------------------------------------------
function cellFromPointer(e: PointerEvent | MouseEvent): number {
  const p = stage.pointOnPlane(e.clientX, e.clientY, 0.05);
  return p ? view.cellAtPoint(p.x, p.z) : -1;
}

stage.canvas.addEventListener('pointerdown', (e) => {
  if (phase !== 'setup' || shell.modalOpen) return;
  if (e.button === 2) return; // handled by contextmenu
  const c = cellFromPointer(e);
  if (c < 0) { selected = -1; refreshSelection(); return; }
  const fi = frogAt(setup.frogs, c);
  if (fi >= 0) {
    if (fi === selected) {
      if (setup.used >= puzzle.budget) { audio.invalid(); shell.toast('No setup moves left — Launch!'); return; }
      void doMove({ kind: 'rotate', frog: fi, cw: true });
    } else { selected = fi; audio.tap(1.1); refreshSelection(); }
    return;
  }
  if (selected >= 0 && hopTargets(puzzle, setup.frogs, selected).includes(c)) {
    if (setup.used >= puzzle.budget) { audio.invalid(); shell.toast('No setup moves left'); return; }
    void doMove({ kind: 'hop', frog: selected, to: c });
    return;
  }
  selected = -1; refreshSelection();
});
stage.canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || phase !== 'setup' || shell.modalOpen) return;
  const fi = frogAt(setup.frogs, cellFromPointer(e));
  stage.canvas.style.cursor = fi >= 0 || (selected >= 0 && hopTargets(puzzle, setup.frogs, selected).includes(cellFromPointer(e))) ? 'pointer' : 'default';
  if (fi !== hovered) { hovered = fi; if (selected < 0) refreshSelection(); }
});
stage.canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (phase !== 'setup' || shell.modalOpen) return;
  const fi = frogAt(setup.frogs, cellFromPointer(e));
  if (fi < 0) return;
  selected = fi;
  void doMove({ kind: 'rotate', frog: fi, cw: false });
});
btn('btn-ccw').onclick = () => { if (selected >= 0) void doMove({ kind: 'rotate', frog: selected, cw: false }); };
btn('btn-cw').onclick = () => { if (selected >= 0) void doMove({ kind: 'rotate', frog: selected, cw: true }); };
btn('btn-undo').onclick = undo;
btn('btn-launch').onclick = () => void doLaunch();

window.addEventListener('keydown', (e) => {
  if (shell.modalOpen) return;
  const k = e.key.toLowerCase();
  if (k === 'r') { if (phase === 'setup' || phase === 'result') retry(); return; }
  if (phase !== 'setup') return;
  if (k === 'q') btn('btn-ccw').click();
  else if (k === 'e') btn('btn-cw').click();
  else if (k === 'z' || k === 'backspace') undo();
  else if (k === ' ' || k === 'enter') { e.preventDefault(); void doLaunch(); }
  else if (k === 'tab') { e.preventDefault(); selected = (selected + 1) % setup.frogs.length; refreshSelection(); }
  else if (/^[1-9]$/.test(k) && Number(k) <= setup.frogs.length) { selected = Number(k) - 1; refreshSelection(); }
  else if (k === 'escape') { selected = -1; refreshSelection(); }
});

shell.onRestart = () => { if (phase === 'setup' || phase === 'result') { shell.hide(); retry(); } };
shell.onHelp = () => { if (phase !== 'animating') showRules(phase === 'intro'); };
tweens.reduced = fx.reduced = shell.reducedMotion;
shell.onMotionChange = (r) => { tweens.reduced = fx.reduced = r; };

// Bottom inset follows the action bar + hint.
// Action bar (~56px) + gap + one-line hint above it. Toasts sit just under the HUD bar.
const toastEl = document.getElementById('toast')!;
stage.onResize(() => {
  const bar = document.querySelector('.bar');
  if (bar) toastEl.style.top = `${Math.round(bar.getBoundingClientRect().bottom + 8)}px`;
  stage.insets.bottom = 118; stage.insets.left = stage.insets.right = window.innerWidth < 500 ? 4 : 16; });

// ---- test hook (read-only) ---------------------------------------------------------------
exposeTestHook({
  state: () => ({
    phase, seed: puzzle.seed, puzzleNo, source: puzzle.source, selected, budget: puzzle.budget, used: setup.used,
    movesLeft: puzzle.budget - setup.used, frogs: setup.frogs.map((f) => ({ ...f, ...xy(puzzle, f.cell) })),
    bugsTotal: puzzle.bugs.length, liveEaten, liveChain, undoDepth: history.length,
    maxBugs: solution.maxBugs, bestScore: solution.bestScore, naiveBugs: solution.naiveBugs,
    result: result && { eaten: result.eaten, chain: result.chain, score: result.score, stars: result.stars, newBest: result.newBest },
    best: bestFor(puzzle.seed), modal: shell.modalOpen,
  }),
  cellToScreen: (c: number) => stage.toScreen(view.cellCenter(c)),
  frogToScreen: (i: number) => stage.toScreen(view.cellCenter(setup.frogs[i].cell).add(new THREE.Vector3(0, 0.25, 0))),
  solution: () => ({ moves: solution.moves, start: solution.start }),
  hopTargets: (i: number) => hopTargets(puzzle, setup.frogs, i),
  preview: (i: number) => { const p = preview(puzzle, setup.frogs, i); return { eaten: p.eaten.length, stop: p.stop }; },
});

// ---- boot --------------------------------------------------------------------------------
view.loadModels().catch((e) => console.warn('frog model failed, using fallback', e)).finally(() => {
  loadPuzzle(seed);
  showRules(true);
  stage.resize();
});
runLoop((dt) => {
  tweens.update(dt);
  fx.update(dt);
  if (puzzle) view.update(dt, shell.reducedMotion);
  stage.render();
});
