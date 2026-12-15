# Frog Feast — status

**State: VERIFIED locally** (automated gate below). Human fun / session length: unverified (no human playtest).

## Release gate (2026-12-16, Node 22, macOS, Playwright Chromium with `--use-angle=metal`)
| Check | Result | Evidence |
|---|---|---|
| `npm ci` | PASS | lockfile install, 50 packages |
| `npm test` | PASS — 20/20 tests in 2 files | `tests/rules.test.ts` (tongue range/edge/blockers, frog trigger, cycles, duplicate triggers, FIFO order, scoring, stars, rotate/hop legality, input immutability, move budget, rotation cost, solver tiny-board optimum, authored ponds valid + witness replay, seeds 1–60 valid + deterministic + witness replay, 3000-setup brute-force cross-check), `tests/balance.test.ts` |
| `npm run build` | PASS | `dist/` (JS 702 kB / 183 kB gzip — mostly three.js) |
| `npm run smoke` | PASS — 28/28 checks, 0 console/page/request errors | desktop 1280×800 mouse + mobile 390×844 touch: Play, tap-select, tap-turn, Left button, Undo ×2, naive launch → result (1/9 bugs, 1★, 28) → Retry, solver witness replayed with real taps → 9/9 optimum bugs, chain ×4, 3★, score 105 saved as local best, result card text, Next puzzle (seed+1, #2) |
| Screenshots inspected | done | `docs/screenshots/{desktop,mobile}-0{1..7}-*.png` |
| Balance simulation | done | `docs/BALANCE.md` (naive 1.95 / random 2.26 / greedy 5.25 / optimum 8.13 bugs, seeds 1–40) |

## Visual fixes made after looking at screenshots
- Board was squashed to a sliver: bottom inset was measured from the hidden action bar → fixed constant inset.
- Facing arrows too small/low-contrast → larger filled chevrons, warm yellow with dark-orange rim.
- "Chain ×N" toast overlapped the second HUD row on phones → toast now positioned under the HUD bar.
- Stale hover preview leaked into the next puzzle → hover reset on load/retry.
- Chain screenshot timed to show the tongue mid-flick.

## Known issues / limitations
- Phones: plenty of empty space above/below the square board in portrait (board is width-limited); acceptable, not tuned further.
- Tap on a frog's head maps to the board plane; a tap high on a frog near a cell border could hit the cell behind it (frog bodies are not raycast directly). Not observed in smoke runs.
- Bugs that no chain can reach are intentional decoys; the result card states the solver's best so 3★ is clear.
- No long-press for counter-clockwise on touch; touch users use the **Left** button (right-click on desktop).
- Audio verified only to the extent that no errors occur; not listened to in the automated run.
- Real mobile devices / GPUs not tested (Chromium touch emulation only). Not deployed (Pages workflow is manual).
