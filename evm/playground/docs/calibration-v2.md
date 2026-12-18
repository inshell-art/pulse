# Calibrate a Pulse Core V2 auction

First choose what one payment tick is worth. Work in whole ticks and seconds. Decide what the first collector should see, how long the opening premium should last, and how much two consecutive purchases should change the price for later collectors. The playground uses illustrative ticks. A project must specify the conversion to its payment currency.

## Six choices

| Input | Question for the artist | Example |
| --- | --- | ---: |
| `initAsk` | What should the first buyer see at opening? | 1,000 ticks |
| `initFloor` | How low can the ask go before any sale? | 100 ticks |
| `k` | How slowly should the ask fall? Larger values make buyers wait longer for the same discount. | 10,000 tick-seconds |
| `pts` | How many ticks of target increase should each second of waiting earn? | 100 ticks per second |
| `premiumCap` (P) | How large a temporary increase can one purchase produce? The premium stays below P. | 100 ticks |
| `floorCap` (F) | How much can one pair of consecutive payments raise the floor? Each step stays below F. | 100 ticks |

Use six positive integers. The opening ask must exceed the initial floor. F cannot exceed either the initial floor or P. The example uses powers of ten for clarity. They are optional.

- **Waiting.** For an opening spread of `x = opening ask − floor`, the ask after t seconds is `floor price + floor(k × x / (k + t × x))`. The continuous halfway time is `k / x` seconds. For an intended first halfway time of H seconds, start with `k = H × (initAsk − initFloor)`. Here the spread halves in about 11.1 seconds. At 12 seconds the integer ask is 532. The halfway time changes when the spread changes.
- **Buying.** Set the target `W = pts × max(1, seconds waited)`. Only the target counts at least one second. The premium is `floor(P × W / (P + W))`. With these settings the target is 100 ticks and the premium is 50 at both 0 and 1 second. The quote uses the actual wait, so the opening ask is 1,000 and the ask one second later is 925. The next auction opens at the payment plus the premium.
- **Repeated purchases.** The first payment leaves the floor unchanged. After that, take the lower of the previous and current payments, m. With current floor b, the floor rises by `floor(F × (m − b) / m)`. A higher F can exclude later budgets sooner. Do not add this increase to the next ask again.

For a given wait, a higher PTS pushes the premium closer to P. In the example the premium reaches 92 ticks after 12 seconds and 98 after 60. Both the premium and the floor step can round down to zero. Set both caps to 1 tick and keep the other inputs above. A purchase at 12 seconds costs 532 ticks and the next auction opens at exactly 532.

## Four visits, one changed budget

Visit at seconds 12, 72, 372 and 732 after opening. Buy one copy if the ask fits the budget. A skipped purchase leaves the clock and prices on the same curve.

| Budgets in ticks | Asks at the visits | Payments | Final floor | Gross |
| --- | --- | --- | ---: | ---: |
| 600, 150, 150, 150 | 532, 226, 126, 141 | 532, 126, 141 | 124 | 799 |
| 600, 250, 150, 150 | 532, 226, 182, 168 | 532, 226 | 155 | 758 |

Both histories start with a payment of 532. The next ask opens at 624 and the floor stays at 100. At second 72, a budget of 225 would miss the ask. A budget of 226 would buy at 226. That purchase raises the floor by 55 to 155, beyond both remaining budgets of 150. The next ask opens at 324.

Changing one budget can reduce the number of copies sold and the gross receipts. These are the released example histories, not a forecast for a particular project.

## Compare before choosing

Keep the owner’s fixed requirements visible. Compare candidate rows with all six inputs, the actual opening ask, timed quotes, premiums, floor steps and who can still buy. Show the cost of each compromise. Ask the owner to choose.

A project also needs exact integer and settlement checks. Small moves can round to zero. Repeat the examples with the project’s tick value, time horizon and sale count, including buyer limits one tick below, at and above a quote. The indexed `core-v2-precision` guide covers bounds, parity and rollback. A passing example alone cannot qualify a project.
