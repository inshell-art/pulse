# Pulse site and playground

Authority: first-party site behavior. This document describes the simulation and directory, not a live application auction.

## Try the proposition

The playground simulates Pulse Core V2. Visitors adjust six settings, wait and try purchases. The browser computes the scenario in whole payment ticks and seconds. It keeps the scenario and visit history locally under `pulse-core-playground/v2`. These example ticks have no fixed currency value.

The chart counts seconds from opening. The reference example selects second 12. After you buy, the slider starts a new wait at zero and the chart keeps the earlier purchases. If the premium rounds to zero, the purchase marker and current ask share a point on the chart.

The single-auction simulator checks Core V2’s identity on Ethereum Sepolia, verifies the opening state and checks the selected quote after you pause. It records a simulated purchase only when the read-only `advance` result agrees with the browser. The site never connects a wallet, submits a transaction, collects payment or mints an asset.

HTTP 429 means the gateway has limited requests. Wait briefly before retrying. The site reports connection failures and mismatched calculations separately. You can still preview prices locally. A failed purchase check adds no sale, and retrying the connection never buys a copy.

The demo accepts whole inputs from 1 to 1,000,000. A scenario spans up to 24 hours and 100 simulated purchases. These limits belong to the site. “Start again” keeps the current settings. Applying new settings restarts the simulation. Saved V1 scenarios stay separate.

## Compare settings

Open [Compare settings](https://pulse.inshell.art/#compare) to replay the same hypothetical visits in two Core V2 auctions. Edit either set of six inputs and the shared list of visit times and budgets. “My simulation” copies the applied rules from the simulator. The comparison starts both auctions at second zero with no prior sales.

Visit times count whole seconds from opening, in order. Each visitor buys one copy at the ask if it is within their budget. A skip leaves that auction’s clock, previous payment and floor unchanged. Visits in the same second run in list order. The chart shows both asking prices on one clock. Filled dots mark purchases and open circles mark skips. The table gives the exact ask at each visit.

Copies sold counts the purchases in the list. Gross receipts sum the prices paid before any fees. Final floor is the floor after the last visit. The example uses the second budget history in the [pricing guide](calibration-v2.md). Only the floor cap differs. With a cap of 100, two copies sell for 758 ticks in total and the floor ends at 155. With a cap of 35, four sell for 1,052 and the floor ends at 130. These hypothetical results cannot establish demand or qualify a project configuration.

Comparison calculations run locally without Sepolia calls. Edits save the inputs and up to 100 visits in this browser under `pulse-core-playground/v2/compare`, separate from the simulator. Resetting the example affects only the comparison. The same 24-hour horizon applies. Budgets range from 0 to 999,999,999 whole ticks.

## What the six settings change

The opening ask and initial floor set the starting prices. `k` controls how quickly the ask falls. Price–Time Scale (`pts`) and the premium cap control the temporary increase after a purchase. The floor cap limits how much two consecutive payments can lift the floor. The [pricing guide](calibration-v2.md) works through the same four visits with two different budgets.

Only a successful purchase restarts the clock. The first purchase keeps the initial floor. For later purchases the floor step uses the lower of the two latest payments. The next ask already includes the adjustment.

## Privacy

The browser stores scenario history locally. The server does not save that history. A Sepolia check sends individual calculation inputs through the site’s gateway to an RPC provider. Cloudflare and RPC providers process network requests.

Pulse does not ask visitors for analytics consent. Google Analytics and its consent panel have been removed. Pulse retired the Projects browser Web Analytics pilot on December 7, 2026. Browser Web Analytics is off for new page loads. A Projects page opened before the cutoff may still send a final performance report. History from the pilot remains available to site operators.

Cloudflare still processes HTTP requests to the site at its edge. The operations dashboard uses aggregate request, HTML response, and error counts for `/projects/`. Those counts can include automated traffic.

During the pilot, only exact `https://pulse.inshell.art/projects/` with no query or fragment could qualify. Home and the calculator, docs, prompts, downloads, APIs, previews, local and staging environments, known automation, unreadable exclusion storage, and excluded browsers stayed off. Blank or exact safe Projects referrers could qualify. Home-to-Projects entries were excluded. The external-referrer allowlist is empty. A trusted `request.cf.country` had to identify a recognized country outside the fixed 32 denied countries. Missing or unknown values stayed off. This gate checked the request's source country. The coverage was limited to eligible Projects page loads. HTML remains no-store, and raw assets have no country marker.

Qualification covered the observed M3 source and cache behavior, Manual setup without competing injection, and full-document navigation with exclusion on the next document. Retained tests observed cross-tab reload, opaque-origin storage failure, tab-hide/resume, and one back-forward cache restoration followed by a reload that applied exclusion. Broader HTTPS referrer, first-party storage, and lifecycle or cache behavior remain unqualified. The source-country gate provided no guarantee about the receiving data center or worldwide legal eligibility. The private-path final-send failure remains part of the pilot record. Private or same-document routing still needs separate review.

On eligible pilot documents, the loader set a strict-origin document policy before loading one SDK with no-referrer and `spa:false`. HTTP responses kept their no-referrer policy. The measured document used an origin-only default for later requests, and explicit noreferrer links and the SDK file kept stricter policies. Incoming referrers and SDK payload URLs were outside those protections. Ineligible documents received no policy change. Public measurement controls have been removed. Existing exclusions, saved scenarios, analytics preferences, and functional storage are preserved without initialization writes or resets. Any private exclusion change is specific to the origin and browser profile. A same-tab storage edit or script removal could leave an already-loaded SDK running. The controller requested a reload when it observed exclusion on a measured document, and a final report could still be sent. Removing exclusion did not start collection in an already-open document.

The pilot ran in public, so eligible visitors and old documents sharing the receiver could report. Cloudflare received page URL, referrer, performance, and request or browser metadata through the beacon. Diagnostic traffic must remain separate when interpreting historical reports. The pilot introduced no cookies, visitor IDs, custom sender or proxy, or operator allowlist. Calculator inputs travel separately through the site's read-only gateway and its RPC providers.

## Projects and building

The project directory is optional, off-chain, and manually curated. Check each record's status, evidence links, and checkedAt date. A listing does not prove that a project currently uses the shared Core, has a live auction, or has immutable application rules.

Developers can call the released Core contract or import the calculation source. Application contracts own configuration, activation, auction state, payments, delivery, and events. PATH and signatures.gallery maintain their integrations in their own repositories. Their current auction state cannot be read from Pulse Core.

The directory’s dated evidence describes PATH’s standalone auction and signatures.gallery’s Sepolia rehearsal with Core V1. Neither listing establishes a Core V2 deployment or a live auction.

## Read-only service status

GET /api/status reports the gateway's configured network, chain ID, Core address, runtime hash, version, and verification result. It is not an auction quote or application state. Production verification is cached for up to five minutes per Worker instance; the local Node preview verifies on its first gateway request and retains that identity check for the process lifetime. Static documentation remains available without RPC. The response does not provide an observation block or verification timestamp, so do not invent one or claim a fresh, block-specific chain observation.

The browser uses POST /api/call for hypothetical initialize, quote, and advance calculations. Previously opened V1 pages use their original settings and V1 calculator. The status route describes V2. The discovery prompt only authorizes reading indexed GET/HEAD sources; it does not authorize calculator submissions, wallet actions, signatures, purchases, or changes to any application.
