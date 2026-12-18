# Pulse Core 2.0.0

Pulse Core V2 calculates a sequence of Dutch auctions. The application keeps the state, checks the buyer’s limit, and completes payment and delivery. A call to the calculator can simulate a purchase without a transaction.

## Bind to the Sepolia deployment

| Check | Expected |
| --- | --- |
| Ethereum Sepolia | `11155111` |
| Core | [`0x8aB06DDE94897891C17723C893e8E8856Ee6eD28`](https://sepolia.etherscan.io/address/0x8aB06DDE94897891C17723C893e8E8856Ee6eD28#code) |
| Deployment | [`0x371b7c5cc370a1e6e40625914230460baba3d79a8e1b767706ee67179a8fde12`](https://sepolia.etherscan.io/tx/0x371b7c5cc370a1e6e40625914230460baba3d79a8e1b767706ee67179a8fde12) |
| Runtime Keccak-256 | `0x4516fcd2ad8974da669601947671be29c3e61b6fa39d30a40d662062efc347e9` |
| `version()` | `keccak256("pulse-core/2.0.0")` |

Check the chain, address and code hash before binding the [interface](IPulseCoreV2.sol) or [ABI](IPulseCoreV2.abi.json). See the [deployment record](sepolia.json) for the verified transaction, source revision and finality. V1 integrations use their [own address and ABI](../pulse-core-v1/).

## Use the calculator

1. Choose the six positive integers in the [signed design](../../../docs/evm/pulse-next-design.md). Denominate prices in payment ticks, `k` in tick-seconds and `pts` in ticks per second. Pass timestamps in whole seconds. Define the value of a tick in the consumer.
2. Call `initialize(config, startTime)` once. Keep the returned state, including its zero previous-payment sentinel. Enforce the application’s activation rules. Queries before the epoch start revert.
3. Call `quote(config, state, timestamp)` for a read-only price. On purchase call `advance` using the current state and settlement timestamp. It returns the clearing payment, temporary premium, permanent floor increase and complete next state.
4. Check the payment against the buyer’s limit and funds. Commit the returned state atomically with settlement and delivery. The new opening ask already includes the entire price adjustment. On rejection or rollback the previous payment and epoch start must stay intact.

The first sale leaves the floor level. Later steps depend on the lower of two consecutive payments. Rounding can produce a zero increase. A next ask above the 128-bit limit reverts. Qualify each consumer’s units, price moves, time horizon, sale count, settlement and rollback with the [precision guide](../../../docs/evm/pulse-core-v2-precision.md).

## Reproduce the checks

The [manifest](manifest.json) pins solc 0.8.24, Shanghai, optimizer 200 runs, [compiler input](standard-input.json), [creation code](PulseCoreV2.creation.hex), [runtime](PulseCoreV2.runtime.hex) and [both histories](vectors.json). From `evm/` run `npm ci` and `npm run check:core:v2`. Use `npm run rehearse:core:v2:anvil` with a local Shanghai Anvil or `npm run smoke:core:v2:sepolia` with a Sepolia `PULSE_RPC_URL`. The Sepolia check uses read-only calls.
