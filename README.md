# Frog Feast

<!-- play -->
**▶ Play in your browser: [https://seojinseojin.github.io/frog-feast/](https://seojinseojin.github.io/frog-feast/)** (desktop or phone)

<p>
  <img src="docs/screenshots/desktop-05-chain.png" alt="Desktop gameplay" width="620">
  <img src="docs/screenshots/mobile-04-setup-ready.png" alt="Phone gameplay" width="200">
</p>


Set up a chain of frog tongues to clear as many bugs as possible in **one launch**.

A cozy pond puzzle: a 7×7 pond with lily pads, rocks, reeds, hovering fireflies and beetles, and 4–5 frogs.
Spend a small budget of setup moves turning and hopping frogs, then pick one frog and press **Launch** —
its tongue flicks out, and every frog it hits fires in turn.

## Rules
- Each puzzle gives **5–8 setup moves**. A move either **turns** a frog 90° (either way) or **hops** it to an
  orthogonally adjacent empty lily pad (it keeps its facing).
- **Launch** fires the selected frog. A tongue reaches **4 cells** along the facing line, eats every bug it
  passes, and stops at a rock, a reed, the pond edge or the **first frog**.
- A frog that is hit fires in its own direction (first hit, first fired). Each frog fires at most once and each
  bug counts once, so frogs facing each other just end the chain.
- Score = bugs × 10 + 5 per extra frog in the chain + 3 per unused setup move.
  Stars compare your bugs with the solver's best for that pond (3★ = optimum, 2★ ≥ 60 %).
- One launch per puzzle; then **Retry** (same pond) or **Next puzzle**.

## Controls
| Action | Mouse / touch | Keyboard |
|---|---|---|
| Pick a frog | tap / click it (hover shows its tongue line on desktop) | 1–9, Tab |
| Turn right (clockwise) | tap the picked frog again, or **Right** | E |
| Turn left | **Left** button, or right-click a frog | Q |
| Hop | tap a glowing lily pad next to the picked frog | – |
| Undo setup move | **Undo** | Z / Backspace |
| Launch | **Launch** | Space / Enter |
| Restart pond | ⟲ button | R |

The picked frog shows a dotted preview of its own tongue line (pink rings = bugs it would eat, yellow ring = a frog it would wake).
Sound, reduced motion and help are in the top-right corner. Records are stored locally per seed.
Use `?seed=N` to open a specific pond.

## Puzzles
Ponds are generated from a seed: a chain is planted, decorated with decoy bugs, blockers and spare pads, then
scrambled within the move budget. An exhaustive solver (BFS over hop positions × all facings within budget ×
every launch frog) computes the true optimum and the generator only accepts ponds where
the best chain uses ≥ 3 frogs, a no-setup launch eats at most half of the optimum, and a lone frog can't come
within 3 bugs of it. Three hand-authored ponds are kept as fallbacks (also solver-validated in tests).

## Run / build / test
```bash
npm ci
npm run dev        # http://127.0.0.1:5307
npm test           # vitest: rules, solver, generator, balance simulation
npm run build      # static build in dist/
npm run smoke      # needs a build; Playwright desktop + 390×844 touch run, screenshots in docs/screenshots/
```
Node 22 is used for development (`engines` ≥ 20.19).

## Deploy
`dist/` is a static site with a relative base. A manual GitHub Pages workflow is in
`.github/workflows/deploy.yml` (enable Pages → Source: GitHub Actions, then run it). Live at https://seojinseojin.github.io/frog-feast/.

## Credits
- Frog model: "Cute Frog" by Grab3D, CC0 — see [ASSET_CREDITS.md](ASSET_CREDITS.md).
- Everything else (pond, pads, rocks, reeds, bugs, tongue, audio) is procedural.
- Code: MIT ([LICENSE](LICENSE)). Font: Fredoka (OFL, via @fontsource).
