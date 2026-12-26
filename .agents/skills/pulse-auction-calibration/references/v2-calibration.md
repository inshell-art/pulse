# Core V2 calibration

## Translate an intention into six inputs

Choose the currency and exact value of one payment tick first. Convert prices, budgets and limits to whole ticks without floating point. If a requested price falls between ticks, show the two neighbors and get the owner’s preference. Use illustrative ticks when the value is undecided.

| Owner’s question | Input and first estimate | What to verify |
| --- | --- | --- |
| What does the first buyer see? | `initAsk` is the exact price at opening. | Check time zero and the first plausible visit. |
| What can a patient first buyer pay? | `initFloor` is the starting lower bound. | Check the price at the buyer’s actual deadline. |
| How long until half the opening premium is gone? | For spread `x = initAsk − initFloor` and H seconds, start with `k = H × x` tick-seconds. | Check both sides of the deadline. The next curve has a different spread. |
| How much does buying after a wait add? | Choose `premiumCap` P in ticks above the desired lift R. For a wait w, start with `pts ≈ R × P / ((P − R) × max(1,w))` ticks per second. | Compare adjacent integers at short and long waits. P limits each premium, not the entire price. |
| How much should repeat purchases change access? | For current floor b, lower consecutive payment m > b and desired step D, start with `floorCap ≈ D × m / (m − b)` ticks. | Check the lower payment in both orders. A higher cap can price out a later buyer. |

For a specific quiet price B between opening A and initial floor b after H seconds, start with `k ≈ H × (A − b) × (B − b) / (A − B)`. Check neighboring integers against the deadline. An exact result at one time does not establish when buyers will arrive.

Use six positive uint128 integers. Require `initAsk > initFloor` and `floorCap ≤ min(initFloor, premiumCap)`. Powers of ten are optional. If requested, record the restricted fields, raw units and exponent ranges. Compare adjacent admissible values and keep rejected off-grid proposals visible. Never import a V1 project policy by default.

For current opening a, floor b, spread x = a − b and actual elapsed seconds t, the quote is `b + floor(k × x / (k + t × x))`. On purchase the target W is `pts × max(1,t)` and the premium is `floor(P × W / (P + W))`. Only W counts a minimum second. The next ask is payment plus premium. The first sale leaves the floor unchanged. Later steps are `floor(floorCap × (m − b) / m)`. Either increase can round to zero. A skip changes nothing.

## Compare with the released model

Use a trusted Pulse checkout containing `evm/test/helpers/pulseCoreV2Model.js` and `evm/scripts/check-core-v2-config.js`. From its root, run the [example](v2-example.json) with Node.js 22. The argument is the checkout root. The helper reads a scenario from standard input and emits JSON.

```sh
skill=.agents/skills/pulse-auction-calibration
node "$skill/scripts/compare-v2.mjs" . < "$skill/references/v2-example.json"
```

For another Skill location use its directory for `skill`. For another comparison supply a local scenario on stdin. No network or wallet is needed.

- Give each `grid` field one decimal integer string or a nonempty array of distinct strings. All six participate in the Cartesian product. Split large grids into disjoint batches of at most 10,000 combinations and 100,000 total observations per run. Count all rows, including `invalid` configurations and transitions.
- Supply `startTimestamp` in whole seconds. Label a hypothetical start. All `afterSeconds` offsets are measured from that opening. Use at least one of `opening` or `visits`. Use decimal strings for every quantity.
- `opening` checks a quiet auction independently at each offset, with optional inclusive `minAsk` and `maxAsk`. To check the first affordable second, test the preceding second too.
- `visits` are chronological. Each visit buys one unit if the quote fits `budget`. The history reports absolute times, asks and the complete sale or `null` for a skip. Repeat with one changed budget to expose path dependence. Match same-second visits to what the application permits.
- `meetsBounds` covers only the supplied quiet bounds and optional `minSales`. Check other owner conditions explicitly against the history. Treat `sold`, `gross` and `finalFloor` as hypothetical. Gross excludes fees.
- Optional `precision` supplies the project profile fields other than the six inputs and start timestamp. See `docs/evm/pulse-core-v2-precision.md` in the checkout. Without it, `numericProfile.status` is `not_checked`. A blocked profile can still illustrate a tradeoff. Preserve the failure reason. Document intentionally zero minima with `allowZeroMoves`. Use the project’s own units for token settlement.

## Worked decision

Suppose the owner wants all four buyers in the second released history to afford a copy. At seconds 12, 72, 372 and 732 their budgets are 600, 250, 150 and 150 ticks. Hold `initAsk=1000`, `initFloor=100`, `k=10000`, `pts=100` and `premiumCap=100` fixed. Require an opening quote at or below 532 at 12 seconds. The example uses the reference one-wei tick and numeric requirements for illustration.

| Floor cap | Asks, in order | Sold | Gross | Final floor | Numeric check |
| ---: | --- | ---: | ---: | ---: | --- |
| 10 | 532, 226, 133, 129 | 4 | 1020 | 108 | Blocked |
| 35 | 532, 226, 147, 147 | 4 | 1052 | 130 | Pass |
| 39 | 532, 226, 149, 150 | 4 | 1057 | 133 | Pass |
| 40 | 532, 226, 150, 151 | 3 | 908 | 129 | Pass |
| 100 | 532, 226, 182, 168 | 2 | 758 | 155 | Pass |

With cap 35 the last buyer has three ticks of room. At 39 they pay their entire budget. At 40 they miss by one tick. Cap 10 sells all four in this history, but cannot guarantee the requested one-tick floor step at a qualifying excess of five ticks over the declared range. The table samples five caps. Replaying all 100 legal integer caps gives **35 through 39** for this history and numeric profile. Change the budgets or required minimum steps and the range may change.

For the selected row, combine `row.config`, `startTimestamp` and the fields inside `precision` in one flat JSON object. Recheck from `evm/` with `npm run check:core:v2 -- --config /path/to/profile.json`. A numerical pass leaves project acceptance pending. Verify the exact consumer’s tick conversion, quote ±1 limits, actual settlement, rollback and replay. A successful simulation alone cannot predict demand.
