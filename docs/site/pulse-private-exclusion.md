# Private OPS browser exclusion

This is a repository-only operator procedure, not a website asset or hidden settings route. It does not authorize a preference change, a live diagnostic, or a release. Use it only when the operator separately instructs a change in a specified browser profile. The local OPS dashboard cannot directly edit another origin's localStorage.

## Scope and exact semantics

- Browser: regular stable Chrome (`com.google.Chrome`), in the intended profile. Guest, another profile and another device have independent storage. Never use Chrome Beta as a fallback.
- Exact origin: `https://pulse.inshell.art` (not localhost, staging, the parent domain or another subdomain).
- Exact key: `pulse.analytics.excluded.v1`. Preserve its name and all other keys, including legacy analytics preferences, saved scenarios, works, reading and authentication data.
- String `1` excludes. String `0` removes the explicit exclusion but cannot bypass any other eligibility gate. Missing means no explicit exclusion; every other stored value excludes. Unreadable storage remains fail-closed.

## Existing browser-storage procedure

1. Confirm the operator's requested profile, origin and change. Preserve work **before writing**: another open measured Projects document may react to the cross-tab storage event by reloading. Record which relevant documents need a fresh boundary; do not close tabs or discard unsaved work without that scope.
2. In that regular-Chrome profile, use an existing Pulse tab, or the inert existing `https://pulse.inshell.art/projects.json` document if a tab is needed. The inert document does not start the collector or calculator. Open native DevTools **Application → Local Storage → https://pulse.inshell.art**. Verify the exact origin before reading or editing. Do not open an eligible Projects visit merely to test this procedure.
3. Read the exact key and record its exact string, or record that it is absent. If storage cannot be read or the intended origin/profile cannot be verified, stop and report the capability gap. Do not clear data, install tooling, weaken browser protections, request new access or substitute another profile.
4. Only under the separate instruction, edit **that key alone** to string `1` (exclude) or string `0` (remove exclusion). If the requested state already holds, leave it unchanged. Missing storage is not a reason to initialize a default; do not create `0` just because the key is absent. Do not normalize malformed values unless the operator explicitly requested removal of that exclusion. Never clear all site data or delete saved values.
5. Read the key back from the same origin/profile and verify the exact requested string. A failed or unreadable write is not success. Record the failure and leave the other values untouched; do not use a broader reset as recovery.
6. Apply the existing fresh-document boundary after preserving work. Close or reload the relevant old measured Projects documents within the authorized scope. A direct same-tab storage edit does not promise that a loaded SDK has stopped; the ordinary cross-tab listener may request a reload, and already queued/final public beacons can remain. Removing exclusion does not install an SDK into an already excluded document. Any later eligible visit must pass the unchanged origin/path/referrer/region/storage/automation/configuration checks. Do not add a live test visit without its own scope.
7. Record the origin/profile, before value, requested value, exact readback, document-boundary action and outcome. Do not copy unrelated storage or customer data into the handback.

The same-origin Console read `localStorage.getItem('pulse.analytics.excluded.v1')` can inspect the value using existing permitted native tools, after independently checking `location.origin`. A read is not write authority. Do not bypass a browser paste warning or turn this into a cross-origin dashboard control.

## Qualification and lifecycle limits

This local candidate exercises synthetic exact-key reads/writes and fresh-document behavior only. No production preference was read or changed, and the native Application-panel write procedure was not exercised during preparation. Supported native Chrome access must be checked at the time of a separately authorized operation; report an unavailable panel/storage/profile precisely rather than adding a public control or new service.

`createAnalytics` and its stored-exclusion interpretation are unchanged. Existing source controller exclusion handling requests a reload on an already measured document; it cannot recall a beacon already issued or prove cancellation of vendor handlers. Closing/event3/vitals/stay-duration transport remains unqualified. No private/SPA route or new measurement scope is introduced.
