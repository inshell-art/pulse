---
name: pulse-auction-calibration
description: Translate an artist’s pricing goals into a decision table for Pulse Core V2 or an existing V1 auction. Compare opening prices, waiting times, post-sale premiums, floor changes and buyer budgets using the matching integer model.
---

# Calibrate a Pulse auction

## Establish the version and intent

- For a new Pulse auction, start with Core V2 and state that assumption. For an existing work, check the application release and its clock, payment unit and activation rules. If the version is unclear, clarify before giving numbers. A new calculator release does not migrate an application.
- Ask only for missing choices that change the comparison. Record the owner’s words as hard bounds, preferences with tolerances, or illustrative conditions. Distinguish a drop in the whole price from a drop in the premium above the floor.
- Keep edition size, free allocations, eligibility, expiry and transaction cadence with the application. For a hypothetical comparison, state any assumed timing, budgets and units. A specified visit is an opportunity to buy. Paid volume and pace measure buying activity, with clearing prices as context.

## Choose one model

- **Core V2** — Read [the six-input workflow](references/v2-calibration.md). Determine the opening band, quiet-time target, temporary premium and permanent effect of repeat purchases. Compare the same visits across candidates with [the V2 helper](scripts/compare-v2.mjs). Verify both the first sale and a later pair. Keep voluntary price grids separate from contract limits.
- **Core V1** — Read [the V1 reference](references/v1-calibration.md) and use [the V1 helper](scripts/compare-v1.mjs). Confirm the actual opening quote from the integer anchor. Each payment becomes the next floor, including the first. Flag any incompatible later budget. Derive `k` from quiet behavior, then `pts` from the intended post-sale quote. For Sig, check the V1 reference for the applicable policy before choosing a price band. Respect the raw powers-of-ten grid for `k` and `pts`. Where the reference specifies `policy: sig`, use it and enforce all four raw inputs without rounding. Confirm other projects’ grids independently.
- **Standalone PulseAuction** — Verify the specific application contract and its settlement rules separately. A Core replay alone cannot validate a standalone auction.

## Return the decision table

Declare the exact version, units, timestamps or reference gaps, allowed grid and priorities. Show the input values, timed quotes in the buyer’s currency when known, premiums, floor steps and which budgets still buy. For each hard bound give pass or miss and the amount. Report exclusions and counts. Claim exhaustive coverage only over a fully enumerated, declared domain.

Explain the tradeoff between the closest alternatives and what could make an infeasible request possible. Label estimates if the matching executable model is unavailable. Separate observed sales, hypothetical replays, numeric checks and consumer acceptance. Leave the selection with the owner and record their rationale when they choose. Configuration changes and deployment require separate authorization.
