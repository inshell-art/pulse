# Pulse on Ethereum

Start with [Pulse Core V2.0.0](releases/pulse-core-v2/). Both Core versions calculate prices and state transitions. Only the legacy `PulseAuction` contract here accepts bids and settles sales.

## Core V2

Use Node.js 22 and a full checkout. From the repository root, run the following commands.

```sh
cd evm
npm ci
npm run check:core:v2
npm test
```

The [precision gate](../docs/evm/pulse-core-v2-precision.md) checks the signed design, optimized build, integer model, [example histories](releases/pulse-core-v2/vectors.json), reference consumer and frozen hashes. `npm test` runs the wider Hardhat suite. The independent [site and gateway tests](playground/README.md) cover the read-only Sepolia lab.

### Integrate a consumer

1. Use the [V2 interface](releases/pulse-core-v2/IPulseCoreV2.sol) or [ABI](releases/pulse-core-v2/IPulseCoreV2.abi.json). Check chain ID, address, runtime hash and `version()` against the [release](releases/pulse-core-v2/README.md) and [Sepolia record](releases/pulse-core-v2/sepolia.json). Ethereum mainnet is on hold.
2. [Calibrate the six inputs](../.agents/skills/pulse-auction-calibration/references/v2-calibration.md). Use positive uint128 integers in payment ticks, tick-seconds (`k`) and ticks per second (`pts`). Require `initAsk > initFloor` and `floorCap ≤ min(initFloor, premiumCap)`. Choose a tick value and a uint64 clock in seconds.
3. Call `initialize` at activation. Preserve the returned state, including the previous payment. Use `quote` for inspection. On a sale, `advance` returns the payment, premium, floor increase and complete next state. The next ask already includes the premium. Commit that state atomically with payment and delivery.
4. Run `npm run check:core:v2 -- --config /path/to/profile.json` from `evm/` with the [project profile](../docs/evm/pulse-core-v2-precision.md#before-accepting-a-project-configuration). This checks numeric bounds only. Test the actual consumer at quote −1, quote and quote +1 tick, including failed settlement, rollback and replay.

For local rehearsal, `npm run rehearse:core:v2:anvil` targets a fresh Shanghai Anvil on chain 31337. For optional read-only verification, `npm run smoke:core:v2:sepolia` uses a Sepolia `PULSE_RPC_URL`. See the [calculator](src/core/PulseCoreV2.sol) and [reference consumer](src/mocks/PulseV2ConsumerHarness.sol).

## Core V1

Keep existing consumers on their pinned [V1 release](releases/pulse-core-v1/) and [V1 interface](src/interfaces/IPulseCore.sol). V1 uses an opening target, an integer anchor and the last payment as the next floor. Its [API](../docs/evm/pulse-core-api.md) and [integration guide](../docs/evm/pulse-core-integration.md) describe those rules.

From `evm/` run `npm run test:core:release` and `npm run check:core:release` for the [frozen V1 build](../docs/evm/pulse-core-review.md). The unversioned `rehearse:core:local` and `smoke:core:sepolia` scripts also target V1. See the [V1 release procedure](../docs/evm/pulse-core-release.md), [Sepolia rehearsal](releases/pulse-core-v1/sepolia.json) and [original integration plan](../docs/evm/shared-pulse-core-plan.md).

The [V1 gas benchmark](../docs/evm/pulse-core-benchmark.md) compares two consumers with embedded math against two consumers sharing one calculator. Run these commands from `evm/`.

```sh
BENCH_ALLOCATION_SLOTS=1024 npm run benchmark:core
BENCH_ALLOCATION_SLOTS=1024 npm run benchmark:core:optimized
```

## Legacy PulseAuction local devnet (ETH payment)

[PulseAuction](src/PulseAuction.sol) runs a serial auction, settles each successful bid with the treasury and calls an [adapter](src/interfaces/IPulseAdapter.sol) to deliver the work. These commands exercise that contract on a local Hardhat network.

From the repository root run `cd evm && npm run node`. In a second terminal run the following commands from the root.

```sh
cd evm
npm run deploy:local:eth
npm run smoke:local:eth
npm run scenario:local:eth
jq '.summary' deployments/reports/localhost-cascade-eth-report.json
```

Check that `allChecksPass` is true. The deployment metadata is in `evm/deployments/localhost-eth.json`. The separate `npm run estimate:deploy:cost` command estimates standalone auction and adapter deployment. See the [rehearsal handbook](../docs/evm/rehearsal-handbook.md) and [cascade testing specification](../docs/evm/pulse-cascade-testing-spec.md).

### Inspect a local bid

After the rehearsal, run `npx hardhat console --network localhost` from `evm/`. Use a local test signer.

```javascript
const { ethers } = await network.connect();
const fs = await import("node:fs/promises");
const dep = JSON.parse(await fs.readFile("./deployments/localhost-eth.json", "utf8"));
const auction = await ethers.getContractAt("PulseAuction", dep.contracts.pulseAuction);
const adapter = await ethers.getContractAt("StubAdapter", dep.contracts.stubAdapter);
const [, buyer] = await ethers.getSigners();
const tx = await auction.connect(buyer).bid(1_000_000n, { value: 1_000_000n });
const receipt = await tx.wait();
const sale = (await auction.queryFilter(auction.filters.Sale(), receipt.blockNumber, receipt.blockNumber))[0].args;
const settled = (await adapter.queryFilter(adapter.filters.Settled(), receipt.blockNumber, receipt.blockNumber))[0].args;
[sale.epochIndex, settled.epochIndex, settled.tokenId]
```

### Standalone pricing math

The [original curve](https://www.desmos.com/calculator/1d89f93d21) uses an integer time anchor. Write `k` for `curveK`, `a` for `anchorTime`, `b` for `floorPrice` and `t` for the later of the block timestamp and `openTime`.

```text
ask = b + floor(k / (t − a))     when t > a
ask = b + k                      when t ≤ a
```

Epoch 0 starts at `openTime` with `b = genesisFloor` and `a = openTime − floor(k / (genesisPrice − b))`. The target can differ from the opening quote. With `k = 10`, floor 100 and target 106, the offset rounds down to one second, so the quote is 110.

Every sale, including the first, replaces the floor with the price paid and starts a new curve at the sale timestamp.

```text
premium   = pts × max(1, saleTime − curveStartTime)
target    = payment + premium
nextFloor = payment
nextAnchor = saleTime − floor(k / premium)
```

When the premium exceeds `k`, the offset is zero. The clamp yields `nextFloor + k` both at the purchase and one second later. The subsequent ask falls toward the floor. Finite time, price and epoch bounds still apply.

### Standalone release checks

- Verify `openTime`, `genesisPrice`, `genesisFloor`, `k` and `pts` in `getConfig()`. Before opening, `curveActive()` is false, reads return the opening ask and bids revert. The first public purchase is a normal epoch-0 sale. `lastBlock` limits purchases to one per block.
- Verify `paymentToken`, `treasury` and `mintAdapter`. A zero constructor adapter can be set only once by the deployer before opening. A nonzero adapter is fixed. Check the application's delivery behavior before launch.
- `bid(maxPrice)` requires `ask ≤ maxPrice`. For native ETH, `paymentToken` is zero and `msg.value` must cover the ask. The treasury receives the exact ask and the excess returns to the buyer. ERC-20 mode requires zero ETH and transfers exactly the ask.
- Reconstruct sales from `getConfig()`, `getState()` and `Sale` events. Keep `buyer`, `epochIndex`, `price`, `timestamp`, `nextAnchorA` and `nextFloorB` stable. `LaunchConfigured(openTime,deployedAt)` records launch timing.
