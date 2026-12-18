# Pulse Core V2 · Auction design

**Signed off for implementation on 17 December 2026.** The six-input economic rule and the artistic tradeoff below are approved. The [integer precision gate](#integer-precision-gate) is mandatory and remains open. [Core V1](pulse-core-api.md) stays frozen. Release, deployment and project pricing need separate approval.

## What the artist chooses

[An honor for the artist](../../evm/playground/docs/pulse.md#an-honor-for-the-artist) explains why a smaller edition can be a welcome outcome. The artist can value the prices collectors repeatedly accept more than the number of copies issued. Extra demand can exclude later budgets and reduce gross receipts. An auction can effectively end when nobody will pay its floor. There is no required final sale or guaranteed edition size.

The floor rises only against a price supported by two consecutive purchases. A single unusually high payment cannot set that price on its own. Two purchases can come from the same person. The rule neither establishes independent demand nor prevents concentrated collecting.

## One sale ends one Dutch auction and starts the next

Use positive integer inputs. Prices are in payment ticks, time in whole seconds. Start with opening ask `a = init_ask`, floor `b = init_floor`, and no previous payment. Require `init_ask > init_floor` and `F ≤ min(init_floor, P)`. The reference comparisons use powers of ten for all six inputs.

- `k` in tick-seconds controls the Dutch decline. A larger value slows it.
- `PTS` in ticks per second converts waiting time to a target jump. Count at least one second for that target, including same-timestamp purchases.
- `P` in ticks limits how much premium one wait can generate. Even after a long silence the premium stays below P.
- `F` in ticks limits how much of a repeated price can become permanent in one sale. The fraction of that limit earned depends on the share of the lower payment above the current floor.

For elapsed time `t ≥ 0` since opening or the last successful purchase, compute each quotient with exact intermediates and round down once.

```text
x = a − b
s = b + floor(k × x / (k + t × x))           current quote and payment if bought
W = PTS × max(1, t)
p = floor(P × W / (P + W))                   temporary premium
f = 0                                        on the first sale
    otherwise m = min(previous payment, s)
              f = floor(F × (m − b) / m)     permanent increase
next floor = b + f
next opening ask = s + p
```

The application owns the auction state. Only a successful purchase records `s` as the previous payment, updates both prices and restarts the clock. The floor increase is already inside the next ask. Never add it a second time.

### A test case for the tradeoff

Use `(init_ask, init_floor, k, PTS, P, F) = (1000, 100, 10000, 100, 100, 100)`. Offer at seconds 12, 72, 372 and 732 after opening. Buy once per visit if the quote fits the budget. Change only the second budget.

| Budgets in ticks | Successful payments | Final floor | Gross |
|---|---|---:|---:|
| 600, 150, 150, 150 | 532, 126, 141 | 124 | 799 |
| 600, 250, 150, 150 | 532, 226 | 155 | 758 |

In the second row, paying 226 lifts the floor from 100 to 155. Neither later budget of 150 can ever qualify. The same three-versus-two result holds with exact fractions. This is a constructed example, independent of any project calibration or observation of demand.

## Integer precision gate

**Required before freezing a new Core build and again before accepting a project configuration.** Missing evidence or any failed requirement blocks the affected decision. The gate changes no economic input.

1. **Declare the domain.** Record the tick, seconds, input and state bounds, maximum elapsed time, expected sale count and minimum meaningful price moves. Distinguish the test horizon from the lifetime of the auction. Define safe behavior at and beyond representation limits.
2. **Check the build.** Compare quotes, premiums, floor steps, next states and errors against an independent arbitrary-precision integer model. Require exact parity for all supported clients. Check products and sums before division, overflow at maximum values, zero elapsed time, first and repeated sales, long waits, and steps that round to zero. Verify that waiting never raises a quote, the floor never falls and after two sales it never exceeds the lower of the last two payments.
3. **Check settlement boundaries.** In consumer integration tests exercise limits one tick below, at and one tick above the quote. Require rejection below, exact clearing at or above with sufficient funds, and unchanged auction state on rejection or failed settlement. Replay later visits after a changed acceptance. A one-tick difference can change the entire history.
4. **Qualify the configuration.** Check the intended moves against the tick size. A positive minimum premium requires both `P` and one second of `PTS` to be at least two ticks. After the first sale, a floor step is positive exactly when `(F − 1)(m − b) ≥ b`. Reject unintended zero moves. If local price ordering is claimed, prove or exhaustively verify it over the declared range. At a fixed floor, the largest integer spread `y ≥ 0` satisfying `t × y × (y + p) ≤ k × p` must never increase as the positive wait `t` grows. This check concerns a repeat price at a fixed floor. It says nothing about eventual issuance across different histories.

Record the candidate revision, input domain, test vectors, commands, seeds and results. Repeat the affected checks on any change to the implementation, precision or settings. The design study alone cannot pass this gate.
