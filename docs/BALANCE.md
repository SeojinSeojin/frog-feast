# Balance notes

Simulation: `tests/balance.test.ts` (runs with `npm test`), seeds 1–40 of the generator, bugs eaten per strategy:

| Strategy | Avg bugs |
|---|---|
| naive – no setup, best single launch | 1.95 |
| random – random legal setup moves, best launch (avg of 20) | 2.26 |
| greedy – one move at a time while it improves the best launch | 5.25 (optimal on 5/40 seeds) |
| solver optimum | 8.13 |

Average bugs on board: 11.28 (decoys are intentional; the solver optimum, not the bug total, sets 3★).
Average optimal chain length: 4.58 frogs. Generator acceptance (asserted for seeds 1–60 in `tests/rules.test.ts`):
optimum ≥ 6 bugs, witness chain ≥ 3 frogs, naive ≤ optimum / 2, single-frog best ≤ optimum − 3.
Generation averages ~1.4 attempts and ~5 ms per pond in Node.

Reading: a myopic greedy player gets ~65 % of the optimum, so looking ahead (setting up frogs whose payoff only
appears once the chain links up) is what earns 3★. Whether this feels fun, and how long a pond takes a human,
is **unverified** — no human playtest yet.
