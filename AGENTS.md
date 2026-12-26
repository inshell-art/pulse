# AGENTS

## Scope
- This repository maintains the current [Pulse Core V2](evm/releases/pulse-core-v2/), frozen [Core V1](evm/releases/pulse-core-v1/), their integration documentation, the [calibration Skill](.agents/skills/pulse-auction-calibration/SKILL.md) and the first-party site in `evm/playground/`.
- Pulse Core stores no application configuration or auction state. Downstream applications own activation, state, payments, delivery and sale events. Check each application's release before choosing a model. The [project directory](evm/playground/projects.json) records signatures.gallery's Sepolia test on V1 and PATH v0.5.0 on standalone PulseAuction.
- The site is a product maintained here. Its lab makes read-only Core calculations and keeps hypothetical scenarios in the user's browser; it does not run a live auction. Its project directory is optional, off-chain, and manually curated, not an auction registry.
- `evm/src/PulseAuction.sol` and `IPulseAdapter` remain as legacy standalone-auction/reference code. Do not treat them as the shared Core integration surface.
- Do not put project-specific minting or allowlist assumptions into Pulse Core.

## Commands
- Use Node.js 22 and full Git history for pinned source checks. From the root install EVM dependencies with `npm ci --prefix evm`.
- Compile: `npm run compile:evm` or `cd evm && npm run compile`.
- Test: `npm test` or `cd evm && npm test`.
- Site and lab: `npm run playground` after installing EVM dependencies.
- V2 build and integer precision gate from `evm/` — `npm run check:core:v2`. The separate `npm run check:core:v2 -- --config /path/to/profile.json` checks numeric limits only.
- V1 release verification from `evm/` — `npm run test:core:release` and `npm run check:core:release`.
- For version-specific rehearsals and standalone ETH devnet commands see [the EVM guide](evm/README.md).

## Shared release invariants
- `initialize`, `quote`, `advance`, and `version` are pure calculations. The core keeps no auction state, collects no payment, and emits no sale events.
- Preserve both frozen ABIs, numerical behavior, release bundles and hashes. A changed implementation requires a newly reviewed release identity and deployment address.
- Consumers pin an approved chain ID, Core address, and runtime code hash. The lab labels every simulated purchase as hypothetical. Project cards must not claim live auctions without public application-level evidence.

## Version-specific pricing
- V2 follows the [signed rule](docs/evm/pulse-next-design.md). Use six positive uint128 inputs, whole payment ticks and uint64 seconds. Require `initAsk > initFloor` and `floorCap ≤ min(initFloor, premiumCap)`. Open exactly at `initAsk`. Only the premium target counts at least one second.
- The first V2 payment leaves the floor unchanged. Later floor steps use the lower of two consecutive payments. Both moves can round to zero. A successful sale reopens at payment plus premium. Rejected visits preserve the previous payment and epoch start.
- Use the [V2 precision guide](docs/evm/pulse-core-v2-precision.md) for build and consumer evidence. A passing model comparison leaves project settlement, replay and rollback checks pending.
- V1 uses an integer anchor derived from a target and sets the next floor to each clearing price. Keep the [V1 API](docs/evm/pulse-core-api.md) and its model separate from V2.

## Legacy PulseAuction Invariants
- `openTime` is canonical. Bids before `openTime` must revert, and pre-open price reads must be pinned to the open-time ask.
- The first public bid is not a genesis sale. It is a normal sale in epoch 0.
- Each successful bid closes the current epoch and starts the next epoch.
- `maxPrice` is a slippage ceiling only: the sale must satisfy `ask <= maxPrice`.
- In native ETH mode, `msg.value` is the attached payment: it must satisfy `msg.value >= ask`; the treasury receives exactly `ask`; excess ETH is refunded.
- In ERC20 mode, `msg.value` must be zero and the contract transfers exactly `ask`.
- The mint adapter is one-shot: constructor-set adapter cannot be replaced; zero-constructor adapter can only be initialized by the deployer before `openTime`.
- One bid per block is enforced by `lastBlock`.
- Sale reconstruction must be possible from `Sale` events plus `getConfig()` / `getState()`.
- Keep event field names and semantics stable: `price`, `timestamp`, `nextAnchorA`, `nextFloorB`, and `epochIndex` are frontend/indexer inputs.

## Test Expectations
- Any pricing change must update model-backed Core tests in `evm/test/`; do not rely only on spot values.
- Legacy adapter, payment, or event changes must update their related tests in `evm/test/`.
- Playground changes should verify the read-only Sepolia call path and desktop/mobile chart behavior.
- Add rollback tests when a downstream call can fail.
- Add ETH and ERC20 coverage when settlement semantics change.

## Security
- Do not add secrets, live RPC keys, private keys, mnemonics, or real operator material.
- Treat deployment outputs as local/generated unless deliberately reviewed.
- Before commit, inspect staged diff and run `gitleaks detect --no-git --redact` when available.
