# Inbox

- Review the three Gitleaks false positives from public on-chain values; add only exact-value exceptions if a clean scan is needed, then rerun the scan.
- Verify the Pulse Core contract before publishing its frozen source and build input to Sepolia Etherscan; request explicit authorization before submission.
- OPS handoff, October 31, 2026: GA4 release follow-up (docs and records after the consent-first GA4 release). Details and status: [docs/ops-handoff-2026-10-31-ga4.md](docs/ops-handoff-2026-10-31-ga4.md).
- OPS handoff, October 31, 2026: name the optional Google Analytics in the public privacy text (`docs/playground.md`), with a new digest and index revision, released through staging and then production with the operator's yes. Details and status: [docs/ops-handoff-2026-10-31-privacy-ga4.md](docs/ops-handoff-2026-10-31-privacy-ga4.md).
- Implement [Pulse Core V2](docs/evm/pulse-next-design.md) with the [integer precision gate](docs/evm/pulse-next-design.md#integer-precision-gate). Require passing evidence before freezing the build and again before accepting a project configuration.
