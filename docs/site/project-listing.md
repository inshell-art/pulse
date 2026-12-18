# Pulse project directory

The Pulse site may show projects experimenting with the auction mechanism. Listing is optional. An application can import Pulse calculation source or call a released Core contract without registering with Pulse or appearing on this site. The directory is maintained off-chain by editing [`projects.json`](../../evm/playground/projects.json); it is not a contract registry or a source of auction state.

## Suggest a project

Use the [public project suggestion issue](https://github.com/inshell-art/pulse/issues/new). The repository includes a dedicated issue form for this workflow once the site changes are published. A GitHub issue is public, so send public URLs and addresses only. A maintainer reviews the evidence and edits the JSON by hand. A project's own site and application contract remain the source of its current availability, ask, payments, delivery and sale history.

## Record and display rules

Each JSON entry has a stable `id`, public `name`, `summary`, optional `shortSummary` for the homepage, canonical `url`, `stage` and `stageLabel`, `integration` and `integrationLabel`, `evidenceUrl`, `auctionUrl` or `null`, and `checkedAt`. The file also has an `updatedAt` date. Name the actual contract or Core version in the integration label and homepage summary. A new Core release does not migrate existing projects.

- `exploring` means no working Pulse auction is asserted.
- `local-rehearsal` means a local development path exists, with no public auction implied.
- `testnet-rehearsal` records a documented test deployment. Link the project's test record and keep `auctionUrl` null. The record alone does not establish current availability.
- `public-testnet` or `live` requires a public application address, chain ID, auction page, and evidence of the asserted Pulse integration. A Core address alone does not prove an application has made a sale.
- `integration` distinguishes a source import, a call to shared Core, an older standalone Pulse auction, and no integration yet. None is automatically a safer or approved project.
- Set `auctionUrl` only to the project's actual auction page after checking its public application contract and status. Keep it `null` otherwise.

Before adding or promoting an entry, open its public links and compare its claim with the project's own public source or deployment record. If it claims the shared Core, check the chain, address and runtime code hash against the corresponding Pulse release. If it claims live bidding, check the application address and its documented read/sale path; Core quotes alone are hypothetical calculations. Record the check date and revisit stale or disputed entries. A listing is editorial discovery, not certification or an endorsement of a project's contracts, payments, or promises.

## Sources checked on 2026-12-18

- [PATH v0.5.0](https://github.com/inshell-art/path/blob/8d33ea1f34b5d0cc09a09eec4180d4ee4a8b13a7/releases/v0.5.0/DOWNSTREAM_HANDOFF.md) uses the standalone `PulseAuction` contract in its local rehearsal.
- [signatures.gallery’s Sepolia test](https://github.com/agent-art-work/Agent-Art-signatures.gallery/blob/6f3e4b3547c13c063fb5fda23c31c1eeaaa971cf/docs/pulse-sepolia-admin-test.md) uses Pulse Core V1 for the paid phase. Its [consumer lock](https://github.com/agent-art-work/Agent-Art-signatures.gallery/blob/6f3e4b3547c13c063fb5fda23c31c1eeaaa971cf/contracts/vendor/pulse-core-v1.0.0/consumer-lock.json) matches the [V1 Sepolia record](../../evm/releases/pulse-core-v1/sepolia.json) on chain ID, address and runtime hash. The [public release](https://github.com/agent-art-work/Agent-Art-signatures.gallery/blob/6f3e4b3547c13c063fb5fda23c31c1eeaaa971cf/README.md) offers previews only.

Neither record establishes a live auction or a Core V2 integration.
