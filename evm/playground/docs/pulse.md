# Pulse: the proposition

Can a public rule let collectors shape the price of an edition while the artist gets on with the next work?

**Waiting can lower the ask. Buying can lift it.** A Dutch auction lets the price fall toward a floor. A purchase ends that auction and opens the next one. The Price–Time Scale (PTS) turns the wait into a target premium above the amount paid. In Core V2 the actual premium can round down to zero, so the next copy can open at the price just paid.

The artist chooses the rules in advance. If the application holds them fixed, the result is a **Decentralized Automatic Auction (DAA)**. No auctioneer adjusts the curve to steer the outcome. Interest may grow, settle or fade. The rule guarantees neither a sale nor a market equilibrium.

Read buying activity through **how many units sell and how quickly**, alongside the prices people paid. Twenty sales in ten minutes show activity at those prices even if the ask barely moves. A large jump after a month of silence still records one sale. Two purchases can come from the same person.

## An honor for the artist

**An artwork can become rarer precisely because more people want it.** When collectors keep choosing a work at higher prices, a rising floor can put later copies beyond some collectors’ reach. The edition may stay smaller than it would have been with less demand.

Art need not follow the logic of a consumer product. For an artist, the honor can lie in the price collectors are willing to pay, even if fewer copies sell and total receipts fall. A price records a choice. It cannot measure the worth of the art.

## What changes in Core V2

**Opening price.** Core V1 derives a whole-second time anchor from a target price. Core V2 opens exactly at `initAsk`. Take an opening target or ask of 1,000 ticks, floor 100, `k` 10,000, PTS 100, start timestamp 1,000 and both V2 caps 100. Without a purchase, V1 quotes 1,009 ticks at opening and 534 after 12 seconds. V2 quotes 1,000 and 532.

**Floor.** To isolate the floor rule, suppose the first payment were 532 ticks in both versions. V1 would set the next floor to 532. V2 would leave it at 100. From the second purchase onward, V2 uses the lower of two consecutive payments to calculate a limited step toward that price.

**Premium.** Core V2 sets the target to `PTS × max(1, seconds waited)`. Only this target uses a one-second minimum. The quote uses the actual elapsed time. The next auction opens at the payment plus a capped premium. The floor step is already inside that price. Either increase can round down to zero.

For an artist releasing an edition, the tradeoff is real. Two sustained payments can put a work beyond the next collector’s budget. That can mean fewer copies and lower gross receipts. The [four visits in the pricing guide](calibration-v2.md#four-visits-one-changed-budget) show one way it can happen. There is no fixed edition cap or required end date in Core.

Core calculates prices. Each application enforces its own rules, keeps its own auction state and handles settlement. A project’s choice of Core version and its current sales require evidence from that project.
