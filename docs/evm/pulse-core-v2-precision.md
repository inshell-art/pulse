# Pulse Core V2 precision gate

The calculator implements the [signed V2 design](pulse-next-design.md). `initialize` sets the opening state, `quote` reads an ask, and `advance` returns the current payment, calculated premium, floor increase, and next state. A consumer persists the next state only as part of a successful settlement. The reference consumer uses one wei per tick and runs on Hardhat's local simulated network.

## Integer domain

| Quantity | Representation and units |
| --- | --- |
| Opening ask, floor, prior payment, premium cap, floor cap | Unsigned 128-bit payment ticks. Prior payment zero marks the first sale. |
| `k` | Unsigned 128-bit tick-seconds |
| `pts` | Unsigned 128-bit ticks per second |
| Epoch start and quote time | Unsigned 64-bit whole seconds in the same clock. Elapsed time ranges from 0 to 2^64−1 seconds. |
| Config | Six positive values. Opening ask exceeds initial floor. Floor cap is at most the lesser of the initial floor and premium cap. |
| Next ask | Checked in 256 bits before narrowing. An unrepresentable next ask reverts with `NextAskOutOfRange`. Quoting remains available for the current epoch. |

A timestamp before the epoch reverts. A candidate state with a prior payment must have `initFloor ≤ floorPrice ≤ previousPayment ≤ openingAsk`, with `openingAsk − previousPayment < premiumCap`. A first-sale state must match the opening prices. These checks establish valid arithmetic inputs. The application authenticates its configuration and state by managing their lifecycle and settlement.

The quote numerator and floor-step numerator are products of two 128-bit values and fit in 256 bits. The elapsed-time products use at most 192 bits. Computing the premium as `P − 1 − floor((P² − 1) / (P + W))` gives the exact floor of `P × W / (P + W)` using intermediates that fit. After the first purchase, the floor step is at most the difference between the lower of the two payments and the current floor, because `F ≤ floorPrice ≤ min(previousPayment, payment)`. Zero computed increases and an equal opening ask and floor are valid within the integer rule.

## Before freezing a Core build

From `evm/`, with the pinned dependencies installed, run:

```sh
npm run check:core:v2 -- --receipt /path/to/new-build-receipt.json
```

The gate uses the release compiler settings (solc 0.8.24, Shanghai, optimizer 200 runs). It deploys the candidate in the simulator, requires fresh evidence from every named V2 test, and checks the tested bytecode, interface, compiler input, vectors and hashes against the frozen bundle. The receipt records the candidate revision and input-file SHA-256 digests. A changed implementation, precision or compiler input requires a fresh receipt.

The initial freeze uses `--freeze` before `--receipt` in a clean checkout. It writes the [bundle](../../evm/releases/pulse-core-v2/) only after the tests and build checks pass and refuses to overwrite an existing freeze. Keep the receipt outside the checkout. Subsequent verification uses the command above. The signed design commit must be available in Git history.

Run `npm run rehearse:core:v2:anvil` against a fresh Shanghai Anvil on chain 31337. Set `PULSE_ANVIL_RPC_URL` for a loopback port other than 8545. With a published Sepolia record, set `PULSE_RPC_URL` to an Ethereum Sepolia RPC and run `npm run smoke:core:v2:sepolia` for read-only checks of the deployment transaction, finality, bytecode, version and both histories.

The suite compares the Solidity engine called through ethers with an independent BigInt model that evaluates the design quotients directly. It exercises maximum widths, same-second and long-idle transitions, plateaus, errors, seeded trajectories, both signed four-visit examples and the 225/226 tick acceptance fork. The harness checks exact payments, a successful refund, and atomic rollback when the limit, funds, treasury or refund path fails. Any additional client that computes the rule locally needs its own exact parity evidence.

## Before accepting a project configuration

Use decimal strings to preserve exact input values. This example declares the same units and expected moves as the reference gate:

```json
{
  "initAsk": "1000",
  "initFloor": "100",
  "k": "10000",
  "pts": "100",
  "premiumCap": "100",
  "floorCap": "100",
  "startTimestamp": "0",
  "weiPerTick": "1",
  "maxElapsedSeconds": "732",
  "expectedSales": "4",
  "minPremiumTicks": "50",
  "minFloorStepTicks": "1",
  "minRepeatExcessTicks": "5",
  "claimLocalOrdering": false
}
```

Run `npm run check:core:v2 -- --config profile.json`. The extra fields qualify an intended operating range and leave the six contract inputs intact. Use a positive tick value in wei and an actual epoch timestamp. Declare the maximum time between sales covered by qualification, the expected number of sales, and meaningful minimum moves. `minRepeatExcessTicks` is the excess of the lower of the two consecutive payments over the floor *before* the second settlement. When either required minimum is zero, give a reason in `allowZeroMoves`. Quantities for ERC-20 settlement need qualification in the token’s own base units and integration tests.

Headroom uses conservative ask and floor bounds over the declared count. The smallest premium is checked at one second, which also covers same-second sales. The minimum repeat floor step is checked against the highest possible prior floor under these bounds. The count and elapsed horizon define the scope of the evidence. The application may continue beyond them subject to the same on-chain input and overflow guards.

If the project claims local ordering, the checker verifies every potentially increasing comparison over the declared positive waiting range. With a fixed premium the feasible spread is nonincreasing in time, so comparisons are needed only across premium changes. At `t ≥ k` the largest feasible spread is zero. A demonstrated reversal or an unverified claim blocks qualification. A range that exceeds 100,000 change comparisons needs a separate exact proof before it can be accepted.

A passing numeric preflight leaves project acceptance pending. Acceptance also requires a passing build receipt for the exact calculator and evidence from the exact consumer using its actual tick conversion, clock, recorded state and settlement. Verify a limit one tick below, at and one tick above the quote, exact amounts, rollback on reject or failed settlement, and replay the next visits after a changed acceptance. No downstream deployment or project-specific settlement is covered by the reference result.
