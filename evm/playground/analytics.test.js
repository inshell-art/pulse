// Offline fixtures only: no browser, vendor script, analytics beacon or RPC.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createWorker } from './worker.js';
import { publicAssets } from './public-assets.js';
import { createAnalytics, ANALYTICS_CONFIG, ANALYTICS_ORIGIN, ANALYTICS_EXCLUSION_KEY,
  ANALYTICS_SCRIPT, analyticsEligibility, analyticsKnownAutomation, analyticsReferrerAllowed } from './analytics-core.js';

// Hypothetical qualification exercises the loader contract, not vendor behavior.
const qualified = { enabled: true, production: true, beaconToken: 'a'.repeat(32), reportingSiteTag: 'b'.repeat(32), automaticInjectionDisabled: true,
  sourceCountryPolicyQualified: true, documentLifecycleQualified: true, referrerOrigins: ['https://search.example'] };
const eligible = overrides => analyticsEligibility({ config: qualified, url: `${ANALYTICS_ORIGIN}/projects/`, regionMarker: 'eligible', ...overrides });
class Target {
  handlers = new Map();
  addEventListener(name, fn) { if (!this.handlers.has(name)) this.handlers.set(name, new Set()); this.handlers.get(name).add(fn); }
  removeEventListener(name, fn) { this.handlers.get(name)?.delete(fn); }
  dispatch(name, event = {}) { for (const fn of this.handlers.get(name) ?? []) fn(event); }
}
function fixture({ config = qualified, url = `${ANALYTICS_ORIGIN}/projects/`, regionMarker = 'eligible', referrer = '', automation = {}, existingScript = false, failure } = {}) {
  const win = new Target(), doc = new Target(), data = new Map(), writes = [], scripts = [], policies = [], appended = [];
  let reloads = 0;
  win.location = { href: url, reload() { reloads += 1; } };
  win.navigator = { webdriver: false, userAgent: 'Mozilla/5.0 Chrome/156.0.0.0', ...automation };
  win.fetch = win.sendBeacon = () => { throw new Error('No network permitted'); };
  win.localStorage = {
    getItem(key) { if (failure === 'read') throw Error('blocked'); return data.get(key) ?? null; },
    setItem(key, value) { if (failure === 'write') throw Error('blocked'); writes.push([key, value]); if (failure !== 'silent-write') data.set(key, value); },
    removeItem() { throw Error('Storage deletion forbidden'); }, clear() { throw Error('Storage clear forbidden'); },
  };
  doc.referrer = referrer;
  doc.querySelectorAll = () => regionMarker === null ? [] : [{ getAttribute: () => regionMarker }];
  doc.querySelector = () => existingScript ? {} : null;
  doc.createElement = tag => { assert.ok(['meta', 'script'].includes(tag)); return { tagName: tag.toUpperCase(), attributes: {}, setAttribute(k, v) { this.attributes[k] = v; } }; };
  doc.head = { append(node) { appended.push(node); (node.tagName === 'SCRIPT' ? scripts : policies).push(node); } }; win.document = doc;
  Object.defineProperty(doc, 'cookie', { get() { throw Error('No cookie access'); }, set() { throw Error('No cookie writes'); } });
  return { win, doc, data, writes, scripts, policies, appended, reloads: () => reloads, start: () => createAnalytics({ window: win, document: doc, config }) };
}

test('pilot source values are explicit, but ordinary documents/environments stay OFF regardless of old Allow', () => {
  for (const key of ['enabled', 'production', 'automaticInjectionDisabled', 'sourceCountryPolicyQualified', 'documentLifecycleQualified']) assert.equal(ANALYTICS_CONFIG[key], true);
  assert.match(ANALYTICS_CONFIG.beaconToken, /^[a-f0-9]{32}$/); assert.notEqual(ANALYTICS_CONFIG.beaconToken, '0'.repeat(32)); assert.deepEqual(ANALYTICS_CONFIG.referrerOrigins, []);
  for (const url of [ANALYTICS_ORIGIN, `${ANALYTICS_ORIGIN}/projects/`, 'https://pulse-staging.inshell.art/', 'https://pulse-site.user.workers.dev/',
    'https://preview.pages.dev/', 'http://127.0.0.1:4173/']) {
    const f = fixture({ config: ANALYTICS_CONFIG, url, regionMarker: 'off' });
    f.data.set('pulse.analytics.preference.v1', JSON.stringify({ choice: 'allow', version: 1, expiresAt: 9999999999999 }));
    assert.equal(f.start().status().loaded, false); assert.equal(f.appended.length, 0); assert.equal(f.writes.length, 0);
  }
});

test('all production configuration and qualification gates must independently be explicit true', () => {
  assert.equal(eligible(), 'eligible');
  for (const key of ['enabled', 'production', 'automaticInjectionDisabled', 'sourceCountryPolicyQualified', 'documentLifecycleQualified']) {
    for (const value of [false, undefined, 'true', 1]) {
      const config = { ...qualified, [key]: value };
      assert.notEqual(eligible({ config }), 'eligible', `${key}=${value}`);
      const f = fixture({ config }); f.start(); assert.equal(f.appended.length, 0, `${key}=${value}`);
    }
  }
  // An old receiving-colo/manual-mode label is not source-country policy proof.
  assert.equal(Object.hasOwn(ANALYTICS_CONFIG, 'regionalManualModeQualified'), false);
  for (const value of [false, undefined]) {
    assert.equal(eligible({ config: { ...qualified, sourceCountryPolicyQualified: value, regionalManualModeQualified: true } }), 'source-country-unqualified');
  }
  for (const beaconToken of ['', null, '0'.repeat(32), 'G-EXAMPLE', 'ops-analytics-inshell-read', 'https://example.com', 'a'.repeat(33)]) {
    assert.equal(eligible({ config: { ...qualified, beaconToken } }), 'site-unconfigured');
  }
});

test('actual URL boundaries reject every query/fragment and sensitive or unlisted route', () => {
  for (const path of ['/projects/']) assert.equal(eligible({ url: `${ANALYTICS_ORIGIN}${path}` }), 'eligible');
  for (const path of ['/', '/projects.html', '/?', '/#', '/?utm_source=secret', '/#private', '/projects/#private', '/projects/?x=1', '/projects', '/index.html',
    '/docs/agent-index.json', '/docs/agent-prompt.txt', '/docs/documents/core-api.json', '/api/status', '/api/call', '/mint', '/wallet', '/auth/callback',
    '/p/private-handle', '/work/secret', '/projects//', '/projects/%2f', '/privacy-secret']) {
    assert.notEqual(eligible({ url: `${ANALYTICS_ORIGIN}${path}` }), 'eligible', path);
    const f = fixture({ url: `${ANALYTICS_ORIGIN}${path}` }); assert.equal(f.start().status().loaded, false); assert.equal(f.scripts.length, 0);
  }
  for (const url of ['http://pulse.inshell.art/', 'https://pulse.inshell.art.evil.test/', 'https://pulse-staging.inshell.art/',
    'https://user:secret@pulse.inshell.art/', 'https://pulse.inshell.art:8443/', 'invalid']) assert.notEqual(eligible({ url }), 'eligible');
});

test('native referrer safety skips sensitive actual context instead of sanitizing an event label', () => {
  for (const referrer of ['', `${ANALYTICS_ORIGIN}/projects/`, 'https://search.example/']) assert.equal(analyticsReferrerAllowed(referrer, qualified.referrerOrigins), true);
  assert.equal(analyticsReferrerAllowed('https://unknown.example/'), false);
  for (const referrer of [`${ANALYTICS_ORIGIN}/`, `${ANALYTICS_ORIGIN}/#lab`, `${ANALYTICS_ORIGIN}/api/status`, `${ANALYTICS_ORIGIN}/docs/agent-prompt.txt`,
    'https://private.example/work/secret?prompt=SENTINEL#draft', 'https://search.example/?q=secret', 'https://user:secret@search.example/', 'javascript:secret', '/relative']) {
    assert.equal(analyticsReferrerAllowed(referrer), false, referrer);
    const f = fixture({ referrer }); assert.equal(f.start().status().loaded, false); assert.equal(f.scripts.length, 0);
  }
});

test('explicit old exclusion and storage failures prevent script construction with no initial writes', () => {
  for (const stored of ['1', 'true', 'false', '', '{}']) {
    const f = fixture(); f.data.set(ANALYTICS_EXCLUSION_KEY, stored);
    assert.equal(f.start().status().excluded, true); assert.equal(f.scripts.length, 0); assert.equal(f.writes.length, 0);
  }
  const f = fixture({ failure: 'read' }); assert.equal(f.start().status().storageAvailable, false); assert.equal(f.scripts.length, 0);
});

test('known automation suppresses even a hypothetically qualified production loader', () => {
  for (const userAgent of ['HeadlessChrome', 'Playwright', 'Googlebot', 'ChatGPT-User', 'Claude-User', 'PerplexityBot', 'OAI-SearchBot']) {
    assert.equal(analyticsKnownAutomation({ userAgent }), true);
    const f = fixture({ automation: { userAgent } }); f.start(); assert.equal(f.scripts.length, 0);
  }
  const f = fixture({ automation: { webdriver: true } }); f.start(); assert.equal(f.scripts.length, 0);
});

test('eligible document gets one origin-only policy immediately before one native loader, whose file fetch stays no-referrer', () => {
  const f = fixture(); const c = f.start(); assert.equal(c.status().loaded, true); assert.equal(f.start(), c);
  assert.equal(f.policies.length, 1); assert.equal(f.policies[0].name, 'referrer'); assert.equal(f.policies[0].content, 'strict-origin');
  assert.deepEqual(f.appended.map(node => node.tagName), ['META', 'SCRIPT']);
  assert.equal(f.appended[0], f.policies[0]); assert.equal(f.appended[1], f.scripts[0]);
  assert.equal(f.scripts.length, 1); assert.equal(f.scripts[0].src, ANALYTICS_SCRIPT);
  assert.equal(f.scripts[0].type, 'module'); assert.equal(f.scripts[0].referrerPolicy, 'no-referrer');
  assert.deepEqual(JSON.parse(f.scripts[0].attributes['data-cf-beacon']), { token: qualified.beaconToken, spa: false });
  assert.notEqual(qualified.beaconToken, qualified.reportingSiteTag);
  assert.notEqual(JSON.parse(f.scripts[0].attributes['data-cf-beacon']).token, qualified.reportingSiteTag);
  const reportingOnly = fixture({ config: { ...qualified, beaconToken: undefined } });
  assert.equal(reportingOnly.start().status().reason, 'site-unconfigured');
  assert.equal(reportingOnly.appended.length, 0);
  assert.equal(f.writes.length, 0);
  const injected = fixture({ existingScript: true }); assert.equal(injected.start().status().loaded, false); assert.equal(injected.appended.length, 0);
});

test('ineligible or unreadable/excluded browsers cannot change document policy or append an SDK', () => {
  for (const options of [
    { url: `${ANALYTICS_ORIGIN}/` }, { url: `${ANALYTICS_ORIGIN}/projects/?private=1` },
    { url: 'https://pulse-staging.inshell.art/projects/' }, { regionMarker: null }, { regionMarker: 'off' },
    { referrer: `${ANALYTICS_ORIGIN}/private` }, { automation: { webdriver: true } }, { failure: 'read' },
  ]) {
    const f = fixture(options); assert.equal(f.start().status().loaded, false); assert.equal(f.appended.length, 0);
  }
  const excluded = fixture(); excluded.data.set(ANALYTICS_EXCLUSION_KEY, '1');
  assert.equal(excluded.start().status().loaded, false); assert.equal(excluded.appended.length, 0);
});

test('exclusion alone changes its existing boolean, preserving saved scenarios, old choices and functional data', () => {
  const f = fixture({ config: ANALYTICS_CONFIG, regionMarker: 'off' });
  const kept = new Map([['pulse-core-playground/v1', '{"scenario":"saved"}'], ['pulse.analytics.preference.v1', '{"choice":"allow"}'], ['auth', 'unchanged']]);
  for (const [key, value] of kept) f.data.set(key, value);
  const c = f.start(); assert.equal(c.setExcluded(true).excluded, true); assert.equal(c.setExcluded(false).excluded, false);
  assert.deepEqual(f.writes, [[ANALYTICS_EXCLUSION_KEY, '1'], [ANALYTICS_EXCLUSION_KEY, '0']]);
  for (const [key, value] of kept) assert.equal(f.data.get(key), value);
  assert.equal(f.scripts.length, 0); assert.equal(f.reloads(), 0);
});

test('exclusion removal and old consent storage events cannot activate an existing document', () => {
  const f = fixture(); f.data.set(ANALYTICS_EXCLUSION_KEY, '1'); const c = f.start();
  c.setExcluded(false); f.win.dispatch('storage', { key: 'pulse.analytics.preference.v1' });
  assert.equal(f.scripts.length, 0); assert.equal(c.status().loaded, false);
});

test('hypothetical loaded-document withdrawal requests a real boundary, never pretends script removal stops handlers', () => {
  for (const event of ['exclude', 'storage', 'hashchange', 'popstate']) {
    const f = fixture(); f.data.set('pulse-core-playground/v1', 'saved'); const c = f.start();
    if (event === 'exclude') c.setExcluded(true);
    else if (event === 'storage') { f.data.set(ANALYTICS_EXCLUSION_KEY, '1'); f.win.dispatch('storage', { key: ANALYTICS_EXCLUSION_KEY }); }
    else { f.win.location.href += '#private'; f.win.dispatch(event); }
    assert.equal(c.status().reloadRequired, true); assert.equal(f.reloads(), 1); assert.equal(f.data.get('pulse-core-playground/v1'), 'saved');
    if (event === 'exclude' || event === 'storage') {
      const next = fixture(); for (const [key, value] of f.data) next.data.set(key, value);
      assert.equal(next.start().status().reason, 'browser-excluded'); assert.equal(next.scripts.length, 0);
      assert.equal(next.data.get('pulse-core-playground/v1'), 'saved'); assert.equal(next.writes.length, 0);
    }
    // Offline reload intent and next-document gate only, not native final-send cancellation.
    assert.equal(ANALYTICS_CONFIG.documentLifecycleQualified, true); // Bounded contract; not cancellation proof.
  }
});

test('failed or silently dropped exclusion writes are reported, never clear stored data', () => {
  for (const failure of ['write', 'silent-write']) {
    const f = fixture({ config: ANALYTICS_CONFIG, failure, regionMarker: 'off' }); f.data.set('saved', 'keep');
    const state = f.start().setExcluded(true); assert.equal(state.storageAvailable, false); assert.equal(f.data.get('saved'), 'keep'); assert.equal(f.appended.length, 0);
  }
});

test('public pages omit measurement controls while retaining guarded startup and ordinary privacy copy', () => {
  const htmlFiles = new Set([...publicAssets.values()].filter(([, type]) => type.startsWith('text/html')).map(([file]) => file));
  assert.deepEqual([...htmlFiles].sort(), ['index.html', 'projects.html']);
  for (const file of htmlFiles) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /Google Analytics|gtag|googletagmanager|analytics-notice|analytics-settings|data-privacy-|privacy-info|id="privacy"|<summary>Privacy<\/summary>|Exclude this browser|Remove browser exclusion/);
    assert.match(text, /src="\/analytics.js"/);
    assert.doesNotMatch(text, /<meta\b[^>]*name=["']referrer["']/);
    const footer = text.match(/<footer\b[\s\S]*?<\/footer>/)[0];
    assert.doesNotMatch(footer, /privacy|measurement|exclusion/i);
  }
  assert.match(readFileSync(new URL('index.html', import.meta.url), 'utf8'), /Your scenario history stays in this browser/);
  const entry = readFileSync(new URL('analytics.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /data-privacy|querySelector|addEventListener|setExcluded/);
  for (const file of ['README.md', 'docs/playground.md']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(text, /Home-to-Projects/); assert.match(text, /external.*allowlist is empty/);
    assert.match(text, /cross-tab/i); assert.match(text, /final.*report/);
    assert.match(text, /private-path final-send.*(?:FAIL|failure)/);
  }
  for (const file of ['worker.js', 'server.js']) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /google-analytics|googletagmanager|analytics\.google/);
    assert.match(text, /script-src 'self' https:\/\/static\.cloudflareinsights\.com;/);
    assert.match(text, /connect-src 'self' https:\/\/cloudflareinsights\.com;/);
    assert.match(text, /"Referrer-Policy": "no-referrer"/);
  }
});

async function runEntry(f, label) {
  const oldWindow = globalThis.window, oldDocument = globalThis.document;
  globalThis.window = f.win; globalThis.document = f.doc;
  try { await import(`./analytics.js?m7-${label}`); }
  finally {
    if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
    if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
  }
  assert.ok(f.win.__pulseMeasurementController, `${label}: guarded controller must initialize without UI`);
  return f.win.__pulseMeasurementController;
}

const savedData = new Map([
  ['pulse-core-playground/v1', '{"scenario":"synthetic-saved"}'],
  ['pulse.analytics.preference.v1', '{"choice":"allow","version":1}'],
  ['pulse.analytics.storage-probe.v1', 'legacy-probe'],
  ['auth.session', 'synthetic-auth'], ['reading.position', 'synthetic-reading'], ['saved.work', 'synthetic-work'],
]);

test('actual entry initializes once without public controls and preserves every gate and saved value', async () => {
  const cases = [
    ['missing', {}, undefined, true], ['zero', {}, '0', true],
    ...['1', 'true', 'false', '', '{}', '0.0'].map((value, i) => [`excluded-${i}`, {}, value, false]),
    ['unreadable', { failure: 'read' }, undefined, false],
    ['home', { url: `${ANALYTICS_ORIGIN}/` }, '0', false],
    ['query', { url: `${ANALYTICS_ORIGIN}/projects/?private=1` }, '0', false],
    ['fragment', { url: `${ANALYTICS_ORIGIN}/projects/#private` }, undefined, false],
    ['staging', { url: 'https://pulse-staging.inshell.art/projects/' }, '0', false],
    ['preview', { url: 'http://127.0.0.1:4173/projects/' }, undefined, false],
    ['region-off', { regionMarker: 'off' }, '0', false],
    ['region-missing', { regionMarker: null }, undefined, false],
    ['webdriver', { automation: { webdriver: true } }, '0', false],
    ['bot', { automation: { userAgent: 'ChatGPT-User' } }, undefined, false],
    ['home-referrer', { referrer: `${ANALYTICS_ORIGIN}/` }, '0', false],
    ['external-referrer', { referrer: 'https://search.example/' }, undefined, false],
    ['existing-sdk', { existingScript: true }, '0', false],
  ];
  for (const [label, options, excluded, loaded] of cases) {
    const f = fixture({ config: ANALYTICS_CONFIG, ...options });
    for (const [key, value] of savedData) f.data.set(key, value);
    if (excluded !== undefined) f.data.set(ANALYTICS_EXCLUSION_KEY, excluded);
    const before = new Map(f.data);
    const c = await runEntry(f, label);
    assert.equal(c.status().loaded, loaded, label);
    await runEntry(f, `${label}-again`);
    assert.equal(f.scripts.length, loaded ? 1 : 0, label);
    assert.deepEqual(f.appended.map(node => node.tagName), loaded ? ['META', 'SCRIPT'] : [], label);
    if (loaded) assert.deepEqual(JSON.parse(f.scripts[0].attributes['data-cf-beacon']), { token: ANALYTICS_CONFIG.beaconToken, spa: false });
    assert.deepEqual(f.data, before, `${label}: storage must remain byte-for-byte unchanged`);
    assert.deepEqual(f.writes, [], label); assert.equal(f.reloads(), 0, label);
  }
});

test('server marker is mandatory and composes with every existing browser gate, never grants qualification', () => {
  for (const regionMarker of [null, '', 'off', 'US', 'true', 'Eligible']) {
    assert.equal(eligible({ regionMarker }), 'server-region-off');
    const f = fixture({ regionMarker }); f.start(); assert.equal(f.scripts.length, 0);
  }
  const duplicates = fixture(); duplicates.doc.querySelectorAll = () => [{ getAttribute: () => 'eligible' }, { getAttribute: () => 'eligible' }];
  duplicates.start(); assert.equal(duplicates.scripts.length, 0);
  const f = fixture({ regionMarker: 'eligible', config: ANALYTICS_CONFIG }); f.start(); assert.equal(f.scripts.length, 1);
  for (const regionMarker of [null, 'off', 'eligible']) {
    const tab = fixture({ regionMarker }); tab.data.set(ANALYTICS_EXCLUSION_KEY, '1'); tab.data.set('saved', 'keep'); tab.start();
    assert.equal(tab.scripts.length, 0); assert.equal(tab.data.get('saved'), 'keep'); assert.equal(tab.writes.length, 0);
  }
});


test('actual pilot config composes with Worker document gating; no real SDK or transport executes', async () => {
  const html = readFileSync(new URL('projects.html', import.meta.url), 'utf8');
  const runtime = createWorker(() => { throw Error('No RPC or network permitted'); });
  for (const [host, path, country, binding, expected] of [
    [ANALYTICS_ORIGIN, '/projects/', 'SG', undefined, false],
    ['https://pulse-staging.inshell.art', '/projects/', 'SG', 'production', false],
    [ANALYTICS_ORIGIN, '/projects/', 'SG', 'production', true],
    [ANALYTICS_ORIGIN, '/projects/', 'GB', 'production', false],
    [ANALYTICS_ORIGIN, '/projects/', undefined, 'production', false],
    [ANALYTICS_ORIGIN, '/projects/?', 'SG', 'production', false],
  ]) {
    const req = new Request(host + path);
    if (country !== undefined) Object.defineProperty(req, 'cf', { value: { country } });
    const env = { ASSETS: { fetch: async () => new Response(html) } };
    if (binding !== undefined) env.PULSE_MEASUREMENT_DOCUMENT_ENV = binding;
    const response = await runtime.fetch(req, env);
    const marker = (await response.text()).match(/name="pulse-measurement-region" content="([^"]+)"/)[1];
    const f = fixture({ config: ANALYTICS_CONFIG, url: host + path, regionMarker: marker });
    assert.equal(f.start().status().loaded, expected, `${host}${path}/${country}/${binding}`);
    assert.equal(f.scripts.length, expected ? 1 : 0); assert.equal(f.policies.length, expected ? 1 : 0);
    assert.equal(f.writes.length, 0);
  }
  for (const referrer of ['', `${ANALYTICS_ORIGIN}/projects/`]) {
    const f = fixture({ config: ANALYTICS_CONFIG, referrer }); assert.equal(f.start().status().loaded, true);
  }
  for (const referrer of ['https://search.example/', `${ANALYTICS_ORIGIN}/`, `${ANALYTICS_ORIGIN}/projects/?secret=1`, `${ANALYTICS_ORIGIN}/projects/#private`]) {
    const f = fixture({ config: ANALYTICS_CONFIG, referrer }); assert.equal(f.start().status().loaded, false); assert.equal(f.appended.length, 0);
  }
  const wrangler = readFileSync(new URL('wrangler.jsonc', import.meta.url), 'utf8');
  assert.doesNotMatch(wrangler, /PULSE_MEASUREMENT_DOCUMENT_ENV/);
});

test('private exact-key edits require a fresh document and never reset unrelated storage', async () => {
  const f = fixture({ config: ANALYTICS_CONFIG });
  for (const [key, value] of savedData) f.data.set(key, value);
  f.data.set(ANALYTICS_EXCLUSION_KEY, '1');
  const old = await runEntry(f, 'private-before');
  assert.equal(old.status().loaded, false);
  f.win.localStorage.setItem(ANALYTICS_EXCLUSION_KEY, '0');
  assert.equal(f.win.localStorage.getItem(ANALYTICS_EXCLUSION_KEY), '0');
  assert.equal(old.status().loaded, false); // No SDK starts in the already excluded document.
  const next = fixture({ config: ANALYTICS_CONFIG });
  for (const [key, value] of f.data) next.data.set(key, value);
  await runEntry(next, 'private-fresh-included'); assert.equal(next.scripts.length, 1);
  next.win.localStorage.setItem(ANALYTICS_EXCLUSION_KEY, '1');
  assert.equal(next.win.localStorage.getItem(ANALYTICS_EXCLUSION_KEY), '1');
  assert.equal(next.reloads(), 0); // Same-tab storage editing is not a revocation/stop API.
  const excluded = fixture({ config: ANALYTICS_CONFIG });
  for (const [key, value] of next.data) excluded.data.set(key, value);
  await runEntry(excluded, 'private-fresh-excluded'); assert.equal(excluded.scripts.length, 0);
  assert.deepEqual(next.writes, [[ANALYTICS_EXCLUSION_KEY, '1']]);
  assert.deepEqual(f.writes, [[ANALYTICS_EXCLUSION_KEY, '0']]);
  for (const tab of [f, next, excluded]) for (const [key, value] of savedData) assert.equal(tab.data.get(key), value);
});
