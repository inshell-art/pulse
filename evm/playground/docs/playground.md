# Pulse site and playground

Authority: first-party site behavior. This document describes the simulation and directory, not a live application auction.

## Try the proposition

The playground makes hypothetical calculations using the released Pulse Core V1 on Ethereum Sepolia. It does not connect a wallet, take payment, mint an asset, or submit a purchase transaction. A simulated purchase calculates an ask and a proposed next state; its history belongs to the visitor's browser.

The browser draws previews and calls the site's read-only gateway for Core calculations. Individual calculation inputs reach an RPC provider. The site does not persist scenario history. Cloudflare and RPC providers still process network requests.

Pulse does not ask visitors for analytics consent. Google Analytics and its consent panel have been removed. Pulse retired the Projects browser Web Analytics pilot on December 7, 2026. Browser Web Analytics is off for new page loads. A Projects page opened before the cutoff may still send a final performance report. History from the pilot remains available to site operators.

Cloudflare still processes HTTP requests to the site at its edge. The operations dashboard uses aggregate request, HTML response, and error counts for `/projects/`. Those counts can include automated traffic.

During the pilot, only exact `https://pulse.inshell.art/projects/` with no query or fragment could qualify. Home and the calculator, docs, prompts, downloads, APIs, previews, local and staging environments, known automation, unreadable exclusion storage, and excluded browsers stayed off. Blank or exact safe Projects referrers could qualify. Home-to-Projects entries were excluded. The external-referrer allowlist is empty. A trusted `request.cf.country` had to identify a recognized country outside the fixed 32 denied countries. Missing or unknown values stayed off. This gate checked the request's source country. The coverage was limited to eligible Projects page loads. HTML remains no-store, and raw assets have no country marker.

Qualification covered the observed M3 source and cache behavior, Manual setup without competing injection, and full-document navigation with exclusion on the next document. Retained tests observed cross-tab reload, opaque-origin storage failure, tab-hide/resume, and one back-forward cache restoration followed by a reload that applied exclusion. Broader HTTPS referrer, first-party storage, and lifecycle or cache behavior remain unqualified. The source-country gate provided no guarantee about the receiving data center or worldwide legal eligibility. The private-path final-send failure remains part of the pilot record. Private or same-document routing still needs separate review.

On eligible pilot documents, the loader set a strict-origin document policy before loading one SDK with no-referrer and `spa:false`. HTTP responses kept their no-referrer policy. The measured document used an origin-only default for later requests, and explicit noreferrer links and the SDK file kept stricter policies. Incoming referrers and SDK payload URLs were outside those protections. Ineligible documents received no policy change. Public measurement controls have been removed. Existing exclusions, saved scenarios, analytics preferences, and functional storage are preserved without initialization writes or resets. Any private exclusion change is specific to the origin and browser profile. A same-tab storage edit or script removal could leave an already-loaded SDK running. The controller requested a reload when it observed exclusion on a measured document, and a final report could still be sent. Removing exclusion did not start collection in an already-open document.

The pilot ran in public, so eligible visitors and old documents sharing the receiver could report. Cloudflare received page URL, referrer, performance, and request or browser metadata through the beacon. Diagnostic traffic must remain separate when interpreting historical reports. The pilot introduced no cookies, visitor IDs, custom sender or proxy, or operator allowlist. Calculator inputs travel separately through the site's read-only gateway and its RPC providers.

The interactive lab presents the scenario, controls, results, and local-preview or service-failure notices. The following Pulse Core implementation section holds the Core V1/Sepolia explanation, verification status, explorer link, and RPC details. The lab links to that section and keeps a brief privacy notice beside its results.

The controls are Genesis price, Genesis floor, Initial time to halfway, and Price–Time Scale (PTS). The first, second, and fourth correspond to Core configuration fields. Initial time to halfway is a convenience control used to derive k. Changing a rule starts a new hypothetical scenario; it does not change a deployed auction's rules.

Genesis price is a target; integer rounding can change the opening ask. Core V1 counts waiting from the last purchase, or opening for the first purchase, with a one-second minimum for the increase calculation. Rounding can make the actual increase exceed the PTS target; targets above k are capped by the curve. Read the indexed Core API for the exact algorithms.

## Projects and building

The project directory is optional, off-chain, and manually curated. Check each record's status, evidence links, and checkedAt date. A listing does not prove that a project currently uses the shared Core, has a live auction, or has immutable application rules.

Developers can call the released Core contract or import the calculation source. Application contracts own configuration, activation, auction state, payments, delivery, and events. PATH and signatures.gallery maintain their integrations in their own repositories. Their current auction state cannot be read from Pulse Core.

Inshell's documentation about its PATH/Pulse application describes that application's integration. It is not a substitute for the shared Core V1 specification.

## Read-only service status

GET /api/status reports the gateway's configured network, chain ID, Core address, runtime hash, version, and verification result. It is not an auction quote or application state. Production verification is cached for up to five minutes per Worker instance; the local Node preview verifies on its first gateway request and retains that identity check for the process lifetime. Static documentation remains available without RPC. The response does not provide an observation block or verification timestamp, so do not invent one or claim a fresh, block-specific chain observation.

The browser uses POST /api/call for hypothetical initialize, quote, and advance calculations. The discovery prompt only authorizes reading indexed GET/HEAD sources; it does not authorize calculator submissions, wallet actions, signatures, purchases, or changes to any application.
