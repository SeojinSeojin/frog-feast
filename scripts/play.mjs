/**
 * Frog Feast smoke route: real clicks/taps at hook-provided screen coordinates.
 * 1) intro → Play; 2) select/turn/undo a frog; 3) a naive launch (loss-ish path) → Retry;
 * 4) follow the solver witness with real input → full scoring run → Next puzzle.
 */
export async function play({ page, base, shot, check, state, mobile }) {
  const SEED = 3;
  await page.goto(base + `?test&seed=${SEED}`);
  await page.waitForSelector('#play', { state: 'visible' });
  await page.waitForTimeout(600);
  await shot('01-intro');
  await tapEl(page, '#play', mobile);
  await page.waitForFunction(() => window.__game?.state().phase === 'setup');
  let s = await state();
  check('starts in setup with full budget', s.used === 0 && s.movesLeft === s.budget, `budget=${s.budget} frogs=${s.frogs.length} bugs=${s.bugsTotal}`);
  check('puzzle validated: optimum beats naive', s.maxBugs >= 2 * s.naiveBugs && s.maxBugs > 0, `max=${s.maxBugs} naive=${s.naiveBugs}`);

  const hook = (fn, ...args) => page.evaluate(([f, a]) => window.__game[f](...a), [fn, args]);
  const tapAt = async (p) => { if (mobile) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y); };
  const tapCell = async (c) => tapAt(await hook('cellToScreen', c));
  const settle = () => page.waitForFunction(() => window.__game.state().phase === 'setup', null, { timeout: 5000 });

  // select a frog with a real tap
  const f0 = s.frogs[0];
  await tapCell(f0.cell);
  await page.waitForTimeout(250);
  s = await state();
  check('tap selects a frog', s.selected === 0);
  await page.waitForTimeout(300);
  await shot('02-selected');
  // tap again rotates clockwise, costs one move
  await tapCell(f0.cell);
  await settle();
  s = await state();
  check('second tap rotates clockwise', s.frogs[0].dir === (f0.dir + 1) % 4 && s.used === 1, `dir ${f0.dir}→${s.frogs[0].dir}`);
  // rotate-left button
  await tapEl(page, '#btn-ccw', mobile);
  await settle();
  s = await state();
  check('Left button rotates counter-clockwise', s.frogs[0].dir === f0.dir && s.used === 2);
  // undo twice
  await tapEl(page, '#btn-undo', mobile); await tapEl(page, '#btn-undo', mobile);
  s = await state();
  check('undo restores the move budget', s.used === 0 && s.undoDepth === 0);

  // naive launch: select the frog that eats most with zero moves, Launch → result → Retry
  let bestI = 0, bestE = -1;
  for (let i = 0; i < s.frogs.length; i++) { const pv = await hook('preview', i); if (pv.eaten > bestE) { bestE = pv.eaten; bestI = i; } }
  if (s.selected !== bestI) { await tapCell(s.frogs[bestI].cell); await page.waitForTimeout(200); }
  check('launcher selected with no moves spent', (await state()).selected === bestI && (await state()).used === 0);
  await tapEl(page, '#btn-launch', mobile);
  await page.waitForFunction(() => window.__game.state().phase === 'result', null, { timeout: 20000 });
  await page.waitForSelector('#btn-retry', { state: 'visible' });
  await page.waitForTimeout(700);
  s = await state();
  check('naive launch ends with a result card', !!s.result && s.result.eaten < s.maxBugs, `eaten=${s.result?.eaten}/${s.maxBugs} stars=${s.result?.stars} score=${s.result?.score}`);
  await shot('03-naive-result');
  await tapEl(page, '#btn-retry', mobile);
  await page.waitForTimeout(200);
  s = await state();
  check('Retry resets the same puzzle', s.phase === 'setup' && s.used === 0 && s.seed === SEED && s.result === null && !s.modal);

  // full scoring run following the solver witness with real input
  const sol = await hook('solution');
  for (const m of sol.moves) {
    s = await state();
    if (s.selected !== m.frog) { await tapCell(s.frogs[m.frog].cell); await page.waitForTimeout(120); }
    if (m.kind === 'hop') await tapCell(m.to);
    else if (m.cw) await tapCell(s.frogs[m.frog].cell);
    else await tapEl(page, '#btn-ccw', mobile);
    await settle();
  }
  s = await state();
  check('witness moves applied via taps', s.used === sol.moves.length, `used=${s.used} budget=${s.budget}`);
  if (s.selected !== sol.start) { await tapCell(s.frogs[sol.start].cell); await page.waitForTimeout(150); }
  await page.waitForTimeout(250);
  await shot('04-setup-ready');
  await tapEl(page, '#btn-launch', mobile);
  await page.waitForFunction(() => window.__game.state().liveChain >= 2, null, { timeout: 10000 });
  await page.waitForTimeout(330); // catch the second tongue mid-flick
  await shot('05-chain');
  await page.waitForFunction(() => window.__game.state().phase === 'result', null, { timeout: 30000 });
  await page.waitForSelector('#btn-next', { state: 'visible' });
  await page.waitForTimeout(900);
  s = await state();
  check('full chain eats the optimum', s.result && s.result.eaten === s.maxBugs && s.result.stars === 3, `eaten=${s.result?.eaten} chain=${s.result?.chain} score=${s.result?.score}`);
  check('score recorded as local best', s.best === s.result.score && s.best > 0, `best=${s.best}`);
  const card = await page.textContent('.card');
  check('result card shows bugs and seed', card.includes(`${s.result.eaten}/${s.bugsTotal}`) && card.includes(`seed ${SEED}`));
  await shot('06-perfect-result');
  const no = s.puzzleNo;
  await tapEl(page, '#btn-next', mobile);
  await page.waitForTimeout(400);
  s = await state();
  check('Next puzzle loads a new seed', s.phase === 'setup' && s.seed === SEED + 1 && s.puzzleNo === no + 1 && s.used === 0);
  await shot('07-next');
}

async function tapEl(page, sel, mobile) {
  const box = await page.locator(sel).boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  if (mobile) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
  await page.waitForTimeout(60);
}
