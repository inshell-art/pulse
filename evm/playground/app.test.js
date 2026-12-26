import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { advance, initialize, matches, mountLab, quote, reference, replay, settingsError, targetPremium } from "./app.js";
import { compareVisits, drawComparison, insight, restoreComparison, visitsError } from "./playground.js";
import * as v1 from "../test/helpers/pulseCoreSpecModel.js";
import * as model from "../test/helpers/pulseCoreV2Model.js";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const vectors = JSON.parse(read("../releases/pulse-core-v2/vectors.json"));
const strings = obj => Object.fromEntries(Object.entries(obj).map(([key, value]) => [key, String(value)]));

test("browser replays both released histories including skipped visits and the budget threshold", () => {
  assert.deepEqual(reference, vectors.config);
  for (const [i, visits] of vectors.histories.entries()) {
    let state = initialize(reference);
    const times = [];
    for (const { time, budget, ask, sale } of visits) {
      assert.equal(quote(reference, state, time), ask);
      assert.equal(BigInt(ask) <= BigInt(budget), Boolean(sale));
      if (!sale) continue;
      const result = advance(reference, state, time);
      assert.deepEqual(result, {
        ask: sale.payment, premium: sale.premium, floorIncrease: sale.floorIncrease, nextState: sale.next
      });
      state = result.nextState;
      times.push(+time);
    }
    const { sales } = replay({ config: reference, time: 732, times });
    assert.deepEqual(sales.at(-1).nextState, state);
    assert.equal(sales.reduce((gross, s) => gross + BigInt(s.ask), 0n), i ? 758n : 799n);
  }
  const first = advance(reference, initialize(reference), 12);
  assert.equal(quote(reference, first.nextState, 72), "226");
});

test("preview matches the Core integer model across waits, same-second sales, zero steps and large inputs", () => {
  for (const raw of [model.referenceConfig, { ...model.referenceConfig, premiumCap: 1n, floorCap: 1n },
    { ...model.referenceConfig, k: 100000n }, { ...model.referenceConfig, floorCap: 10n },
    { initAsk: 1000000n, initFloor: 999999n, k: 1000000n, pts: 1000000n, premiumCap: 1000000n, floorCap: 999999n }]) {
    const config = strings(raw);
    assert.equal(settingsError(config), "");
    let state = model.initialize(raw, 0n);
    for (const t of [0n, 0n, 1n, 11n, 12n, 72n, 72n, 372n, 732n, 86400n]) {
      const expected = model.advance(raw, state, t);
      const actual = advance(config, strings(state), Number(t));
      assert.deepEqual(actual, {
        ask: String(expected.payment), premium: String(expected.premium),
        floorIncrease: String(expected.floorIncrease), nextState: strings(expected.next)
      });
      state = expected.next;
    }
  }
});

test("scenario validation rejects mixed histories and strips untrusted extra fields", () => {
  for (const diff of [{ initAsk: "100" }, { floorCap: "101" }, { premiumCap: "99" },
    { pts: "0" }, { k: "0.5" }, { initFloor: "-1" }, { initAsk: "1000001" }]) {
    assert.ok(settingsError({ ...reference, ...diff }));
  }
  const saved = { config: reference, time: 12, times: [12] };
  for (const diff of [{ time: 11 }, { time: 86401 }, { times: [1.2] }, { times: [5, 4] },
    { schema: 1, config: { genesisPrice: "1000" } }, { times: Array(101).fill(12) }]) {
    assert.equal(replay({ ...saved, ...diff }), null);
  }
  const loaded = replay({ ...saved, config: { ...reference, extra: "discard" }, sales: [{ ask: "1" }] });
  assert.deepEqual(loaded.config, reference);
  assert.equal(loaded.sales[0].ask, "532");
});

test("a partial response or one tick of disagreement anywhere prevents a simulated purchase", () => {
  const sale = advance(reference, initialize(reference), 12);
  assert.ok(matches(structuredClone(sale), sale));
  for (const key of ["ask", "premium", "floorIncrease", "nextState"]) {
    assert.equal(matches({ ...sale, [key]: undefined }, sale), false);
  }
  for (const key of Object.keys(sale.nextState)) {
    const result = structuredClone(sale);
    result.nextState[key] = String(BigInt(result.nextState[key]) + 1n);
    assert.equal(matches(result, sale), false);
  }
});

test("the current playground, release links and calibration prompt agree on V2", () => {
  const html = read("./index.html");
  const release = JSON.parse(read("../releases/pulse-core-v2/sepolia.json"));
  assert.ok(html.includes(release.explorer.url));
  assert.match(html, /data-ask-question>[^<]*Core V2[^<]*calibration-v2[^<]*core-v2-vectors/);
  assert.match(html, /href="\/docs\/calibration-v2\.md"/);
  for (const key of Object.keys(reference)) assert.ok(html.includes(`<input id="${key}"`));
  const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, anchor] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(anchor), anchor);
  for (const [, id] of (read("./app.js") + read("./playground.js")).matchAll(/\$\("([a-z-]+)"\)/g)) assert.ok(ids.includes(id), id);
});

test("only the premium target counts a full second at opening", () => {
  const state = initialize(reference);
  for (const [elapsed, ask] of [[0, "1000"], [1, "925"]]) {
    assert.equal(targetPremium(reference, elapsed), 100n);
    const sale = advance(reference, state, elapsed);
    assert.equal(sale.ask, ask);
    assert.equal(sale.premium, "50");
  }
  const html = read("./index.html");
  assert.match(html, /target premium = PTS × max\(1, seconds waited\)/);
  assert.match(html, /premium rounds down to zero/);
  assert.match(read("./docs/pulse.md"), /premium can round down to zero/);
});

test("matched opening inputs yield different quotes in V1 and V2", () => {
  const start = 1000n;
  const c = model.referenceConfig;
  const legacy = { genesisPrice: c.initAsk, genesisFloor: c.initFloor, k: c.k, pts: c.pts };
  const oldState = v1.initialize(legacy, start);
  const newState = model.initialize(c, start);
  assert.equal(oldState.anchorTime, 989n);
  for (const [elapsed, oldAsk, newAsk] of [[0n, 1009n, 1000n], [12n, 534n, 532n]]) {
    assert.equal(v1.quote(legacy, oldState, start + elapsed), oldAsk);
    assert.equal(model.quote(c, newState, start + elapsed), newAsk);
    assert.equal(quote(reference, strings(newState), start + elapsed), String(newAsk));
  }
  const html = read("./index.html");
  assert.match(html, /V1 opens at 1,009 and quotes 534.*V2 opens at 1,000 and quotes 532/);
  assert.match(html, /Same hypothetical payment/);
});

// Exercise the actual event handlers, SVG and HTTP status handling without
// a network connection, browser dependency or wall-clock delays.
async function labFixture(t, { width = 624, config = reference, failure = {} } = {}) {
  function element(tag) {
    return {
      tag, children: [], attrs: {}, handlers: {},
      get valueAsNumber() { return Number(this.value); },
      setAttribute(name, value) { this.attrs[name] = String(value); },
      addEventListener(name, fn) { this.handlers[name] = fn; },
      replaceChildren() { this.children = []; },
      prepend(item) { this.children.unshift(item); },
      append(...items) { this.children.push(...items); },
      querySelector() { return submit; }
    };
  }
  const submit = element("button");
  const nodes = new Map();
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, element(id));
    return nodes.get(id);
  };
  Object.assign(get("chart"), { clientWidth: width, clientHeight: width < 450 ? 250 : 270 });
  let saved = { config, times: [], time: 12 };
  const globals = {
    document: { getElementById: get, querySelectorAll: () => [], createElement: element,
      createElementNS: (_, tag) => element(tag) },
    localStorage: { getItem: () => JSON.stringify(saved), setItem: (_, value) => { saved = JSON.parse(value); } },
    ResizeObserver: class { observe() {} }
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  let pending;
  const delayed = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => {
    if (ms !== 350) return delayed(fn, ms, ...args);
    pending = fn;
  });
  const calls = [];
  const release = JSON.parse(read("../releases/pulse-core-v2/sepolia.json"));
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const body = options.body && JSON.parse(options.body);
    const method = body?.function ?? "status";
    calls.push(method);
    if (failure[method]) return new Response(null, { status: failure[method] });
    if (url === "/api/status") return Response.json({ ...release, version: release.semanticsVersion, verified: true });
    if (method === "initialize") return Response.json({ state: initialize(body.config) });
    if (method === "quote") return Response.json({ ask: quote(body.config, body.state, body.timestamp) });
    const result = advance(body.config, body.state, body.timestamp);
    if (failure.mismatch) result.premium = "999";
    return Response.json(result);
  });
  await mountLab();
  return { get, calls, click: id => get(id).handlers.click(), saved: () => saved, checkQuote: () => pending() };
}

for (const width of [256, 624]) {
  test(`zero premium leaves a visible purchase inside the current ask at width ${width}`, async t => {
    const config = { ...reference, premiumCap: "1", floorCap: "1" };
    const { get, click, saved } = await labFixture(t, { config, width });
    await click("buy-button");
    assert.deepEqual(saved().times, [12]);
    assert.equal(get("payment-readout").textContent, "532");
    assert.equal(get("ask-value").textContent, "532");
    assert.equal(get("actual-pump-readout").textContent, "0");
    const [sale, ring] = get("chart").children.filter(n => n.tag === "circle").map(n => n.attrs);
    assert.equal(sale.fill, "var(--orange)");
    assert.equal(ring.fill, "none");
    assert.equal(ring.cx, sale.cx);
    assert.equal(ring.cy, sale.cy);
    assert.ok(Number(ring.r) - Number(ring["stroke-width"]) / 2 > Number(sale.r));
  });
}

test("throttled identity, initialization, quote and purchase keep the preview and never retry a sale", async t => {
  const failure = { status: 429 };
  const { get, click, saved, calls, checkQuote } = await labFixture(t, { failure });
  const paused = pattern => {
    assert.match(get("network-status").textContent, pattern);
    assert.match(get("action-help").textContent, /still preview/);
    assert.equal(get("buy-button").disabled, true);
    assert.equal(get("time-slider").disabled, false);
    assert.equal(get("retry").hidden, false);
    assert.deepEqual(saved().times, []);
  };
  paused(/request limit/);
  delete failure.status;
  failure.initialize = 429;
  await click("retry");
  paused(/request limit/);
  delete failure.initialize;
  failure.quote = 429;
  await click("retry");
  await checkQuote();
  paused(/request limit/);
  delete failure.quote;
  failure.advance = 429;
  await click("retry");
  await click("buy-button");
  paused(/request limit/);
  get("time-slider").value = 1;
  get("time-slider").handlers.input();
  assert.equal(get("ask-value").textContent, "925");
  delete failure.advance;
  await click("retry");
  await checkQuote();
  assert.equal(calls.filter(method => method === "advance").length, 1);
  assert.equal(get("buy-button").disabled, false);
  assert.deepEqual(saved().times, []);
  failure.advance = 503;
  await click("buy-button");
  paused(/couldn’t verify.*Sepolia/);
  delete failure.advance;
  failure.mismatch = true;
  await click("retry");
  await click("buy-button");
  paused(/disagree/);
  delete failure.mismatch;
  await click("retry");
  await click("buy-button");
  assert.deepEqual(saved().times, [1]);
});

const visitsFrom = history => history.map(({ time, budget }) => ({ time: Number(time), budget }));
const sharedVisits = visitsFrom(vectors.histories[1]);
const comparison = { a: reference, b: { ...reference, floorCap: "35" }, visits: sharedVisits };

test("comparison replays each released history independently on both sides", () => {
  for (const history of vectors.histories) {
    const result = compareVisits({ a: reference, b: reference, visits: visitsFrom(history) });
    assert.deepEqual(result.a, result.b);
    assert.notEqual(result.a.sales, result.b.sales);
    assert.match(insight(result), /identical/);
    for (const [i, entry] of result.a.history.entries()) {
      const expected = history[i];
      assert.equal(entry.ask, expected.ask);
      assert.equal(entry.time, +expected.time);
      assert.deepEqual(entry.sale?.nextState ?? null, expected.sale?.next ?? null);
    }
  }
});

test("the shared budget fork changes later asks without resetting skipped auctions", () => {
  for (const [budget, sold, gross, floor] of [["225", 3, "799", "124"], ["226", 2, "758", "155"], ["227", 2, "758", "155"]]) {
    const input = structuredClone(comparison);
    input.visits[1].budget = budget;
    const snapshot = structuredClone(input);
    const result = compareVisits(input);
    assert.deepEqual(input, snapshot);
    assert.deepEqual([result.a.sales.length, result.a.gross, result.a.floor], [sold, gross, floor]);
    assert.deepEqual(result.a.history.map(x => x.time), result.b.history.map(x => x.time));
  }
  const result = compareVisits(comparison);
  assert.match(insight(result), /visit 3.*150.*B for 147.*182/);
  assert.deepEqual([result.b.sales.length, result.b.gross, result.b.floor], [4, "1052", "130"]);
  assert.deepEqual(result.b.history.map(x => x.ask), ["532", "226", "147", "147"]);
  const swapped = compareVisits({ ...comparison, a: comparison.b, b: comparison.a });
  assert.deepEqual(swapped, { a: result.b, b: result.a });
  assert.match(insight(swapped), /A for 147/);
});

test("the comparison agrees with the independent V2 model across all 100 reference floor caps", () => {
  for (let cap = 1; cap <= 100; cap++) {
    const config = { ...model.referenceConfig, floorCap: BigInt(cap) };
    const { b } = compareVisits({ ...comparison, b: strings(config) });
    let state = model.initialize(config, 0n), total = 0n;
    for (const row of b.history) {
      const price = model.quote(config, state, BigInt(row.time));
      assert.equal(row.ask, String(price));
      if (price > BigInt(row.budget)) {
        assert.equal(row.sale, null);
      } else {
        state = model.advance(config, state, BigInt(row.time)).next;
        assert.deepEqual(row.sale.nextState, strings(state));
        total += price;
      }
    }
    assert.equal(b.gross, String(total));
    assert.equal(b.floor, String(state.floorPrice));
  }
});

test("same-second visits, zero lift, no buyers and long waits keep their own clocks", () => {
  const visits = [0, 0, 86400].map(time => ({ time, budget: "1000" }));
  const result = compareVisits({ ...comparison, b: { ...reference, premiumCap: "1", floorCap: "1" }, visits });
  assert.deepEqual(result.a.history.map(x => x.ask), ["1000", "1050", "100"]);
  assert.deepEqual(result.b.history.map(x => x.ask), ["1000", "1000", "100"]);
  const none = compareVisits({ ...comparison, visits: [{ time: 86400, budget: "0" }] });
  assert.deepEqual([none.a.gross, none.b.floor, none.a.sales.length], ["0", "100", 0]);
  const full = compareVisits({ ...comparison, visits: Array(100).fill({ time: 0, budget: "999999999" }) });
  assert.equal(full.a.sales.length, 100);
});

test("comparison storage accepts only valid inputs and recomputes derived values", () => {
  const dirty = { ...comparison, a: { ...reference, extra: "ignored" }, gross: "1",
    visits: sharedVisits.map(v => ({ ...v, ask: "1" })) };
  assert.deepEqual(restoreComparison(dirty), comparison);
  assert.equal(compareVisits(restoreComparison(dirty)).a.gross, "758");
  for (const visits of [null, [], [null], Array(101).fill(sharedVisits[0]), [...sharedVisits].reverse(),
    ...[-1, 0.5, 86401, "0", NaN].map(time => [{ time, budget: "100" }]),
    ...["-1", "1.1", "1000000000", "", 200].map(budget => [{ time: 0, budget }])]) {
    assert.ok(visitsError(visits));
    assert.equal(restoreComparison({ ...comparison, visits }), null);
    assert.throws(() => compareVisits({ ...comparison, visits }), RangeError);
  }
  assert.equal(restoreComparison({ ...comparison, b: { ...reference, floorCap: "101" } }), null);
  assert.equal(restoreComparison({ config: reference, times: [12], time: 12 }), null);
});

for (const width of [256, 624]) {
  test("comparison chart distinguishes skips from purchases at width " + width, async t => {
    const { get, calls } = await labFixture(t, { width });
    const before = calls.slice();
    const chart = get("compare-chart");
    Object.assign(chart, { clientWidth: width, clientHeight: 186 });
    for (const visits of [sharedVisits, [{ time: 0, budget: "0" }], [{ time: 86400, budget: "100" }]]) {
      drawComparison(chart, compareVisits({ ...comparison, visits }));
      const dots = chart.children.filter(n => n.tag === "circle").map(n => n.attrs);
      assert.equal(dots.length, visits.length * 2);
      for (const dot of dots) assert.ok(+dot.cx > 4 && +dot.cx < width - 4 && +dot.cy >= 4 && +dot.cy < 186);
      const paths = chart.children.filter(n => n.tag === "path").map(n => n.attrs);
      assert.ok(paths.every(path => !/NaN|Infinity/.test(path.d)));
      assert.deepEqual(new Set(paths.map(p => p["stroke-dasharray"])), new Set(["none", "6 4"]));
      if (visits === sharedVisits) {
        assert.equal(dots[2].fill, "var(--panel)");
        assert.equal(dots[6].fill, "var(--chart-floor)");
        assert.ok(Math.abs(dots[2].cx - dots[6].cx) > 8);
      }
    }
    assert.deepEqual(calls, before);
  });
}
