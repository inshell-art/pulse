# Pulse

Pulse is a decentralized automatic auction. While buyers wait, the ask falls toward a floor. A purchase starts the next Dutch auction. The time spent waiting shapes the premium on the next opening ask.

[Try the lab](https://pulse.inshell.art/#lab) · [Use Core V2](evm/releases/pulse-core-v2/) · [Calibrate an auction](#calibrate-an-auction) · [Run the tests](evm/README.md)

## Pulse Core V2

[Core V2.0.0](evm/src/core/PulseCoreV2.sol) is a stateless calculator. The artist chooses six inputs. The application stores the configuration and auction state, decides when sales open, enforces buyer limits, handles payment and delivery, and records successful sales.

| Choice | Effect |
| --- | --- |
| `initAsk`, `initFloor` | The exact opening ask and initial lower bound in payment ticks. |
| `k` | How slowly the ask falls, in tick-seconds. With no purchases, the opening spread halves in roughly `k / (initAsk − initFloor)` seconds. |
| `pts`, `premiumCap` | The premium target grows by `pts` ticks per second of waiting, counting at least one second for this target alone. The actual premium stays below `premiumCap` ticks. |
| `floorCap` | The first sale leaves the floor unchanged. Each later floor increase depends on the lower of two consecutive payments and stays below `floorCap` ticks. |

Both increases can round down to zero. A price of 532 ticks in the [released examples](evm/releases/pulse-core-v2/vectors.json) reopens at 624, with the floor still at 100. If the next buyer pays 226, the floor rises to 155. Buyers with a budget of 150 can no longer buy, however long they wait.

See the [signed rule](docs/evm/pulse-next-design.md) for the equations and the [integration guide](evm/releases/pulse-core-v2/README.md) for the API. Pin the chain, address, runtime hash and version from the [Sepolia record](evm/releases/pulse-core-v2/sepolia.json) and [manifest](evm/releases/pulse-core-v2/manifest.json). Each application must qualify its own inputs and settlement with the [precision checks](docs/evm/pulse-core-v2-precision.md). Ethereum mainnet deployment remains on hold.

## Calibrate an auction

Start with the [pricing guide](evm/playground/docs/calibration-v2.md) or ask an agent in this checkout to use the [Pulse Auction Calibration Skill](.agents/skills/pulse-auction-calibration/SKILL.md).

> Use $pulse-auction-calibration for Core V2. Open at 1,000 ticks with a floor of 100. Keep the other reference settings and compare floor caps. Can all four visitors in the second example still buy? Show what changes for the last buyer.

Run the [worked comparison](.agents/skills/pulse-auction-calibration/references/v2-calibration.md) locally with Node.js 22 from the repository root. This uses the integer model and needs no RPC or wallet.

```sh
node .agents/skills/pulse-auction-calibration/scripts/compare-v2.mjs . < .agents/skills/pulse-auction-calibration/references/v2-example.json
```

## Quick start

Use a checkout with full Git history for the signed design and pinned site documents. Install dependencies and verify the frozen V2 build from the repository root.

```sh
npm ci --prefix evm
npm --prefix evm run check:core:v2
npm test
```

To preview the [Pulse site](evm/playground/README.md), configure a Sepolia RPC as described there, run `npm run playground` and open [localhost](http://127.0.0.1:4173/). The lab keeps hypothetical scenarios in the browser and checks calculations with read-only calls. Site and Core releases are independent.

## Existing integrations

Check the [project directory](evm/playground/projects.json) before choosing a model for an existing auction. A new Core release leaves earlier contracts unchanged.

- [Core V1](evm/releases/pulse-core-v1/) derives an integer anchor from an opening target and sets the next floor to every clearing price, including the first. The documented signatures.gallery Sepolia test uses V1. See the [V1 API](docs/evm/pulse-core-api.md) and [consumer guide](docs/evm/pulse-core-integration.md).
- [Standalone PulseAuction](evm/README.md#legacy-pulseauction-local-devnet-eth-payment) includes settlement and an adapter for delivery. The documented PATH v0.5.0 rehearsal uses this design. Its bid, event and adapter rules belong to that contract.

The [project directory](docs/site/project-listing.md) is optional and manually curated. Applications can use Pulse without registering.

## License

[MIT](LICENSE)
