import { createAnalytics, ANALYTICS_CONFIG } from './analytics-core.js';

// Startup is independent of public controls; the existing guards decide eligibility.
// Initialization reads the stored exclusion without writing or resetting preferences.
createAnalytics({ window, document, config: ANALYTICS_CONFIG });
