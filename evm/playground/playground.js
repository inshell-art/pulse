import {
  fields, format, HORIZON, LIMIT, presets, reference, settingsError, initialize, quote, advance,
  chartAxes, drawCurve, duration, loadSimulation, mountLab
} from "./app.js";

const storageKey = "pulse-core-playground/v2/compare";
const sides = ["a", "b"];
const labels = {
  initAsk: "Initial ask", initFloor: "Initial floor", k: "Curve constant", pts: "PTS",
  premiumCap: "Premium cap", floorCap: "Floor cap"
};
const presetNames = { reference: "Reference", slow: "Slower drop", gentle: "Small steps" };
const example = {
  a: reference, b: { ...reference, floorCap: "35" },
  visits: [
    { time: 12, budget: "600" }, { time: 72, budget: "250" },
    { time: 372, budget: "150" }, { time: 732, budget: "150" }
  ]
};

export function visitsError(visits) {
  if (!Array.isArray(visits) || !visits.length || visits.length > LIMIT) return `Use 1 to ${LIMIT} visits.`;
  let previous = 0;
  for (const [i, visit] of visits.entries()) {
    if (!Number.isInteger(visit?.time) || visit.time < 0 || visit.time > HORIZON)
      return `Visit ${i + 1} needs a whole second from 0 to 86,400.`;
    if (visit.time < previous) return `Visit ${i + 1} must be at or after second ${previous}.`;
    if (typeof visit.budget !== "string" || !/^(0|[1-9]\d{0,8})$/.test(visit.budget))
      return `Visit ${i + 1} needs a whole budget from 0 to 999,999,999 ticks.`;
    previous = visit.time;
  }
  return "";
}

// Use the same absolute arrival times even when a sale clears on just one side.
export function compareVisits({ a, b, visits }) {
  const error = settingsError(a) || settingsError(b) || visitsError(visits);
  if (error) throw new RangeError(error);
  function run(config) {
    let state = initialize(config);
    let gross = 0n;
    const sales = [];
    const history = visits.map(({ time, budget }) => {
      const ask = quote(config, state, time);
      const sale = BigInt(ask) <= BigInt(budget) ? advance(config, state, time) : null;
      if (sale) {
        state = sale.nextState;
        sales.push(sale);
        gross += BigInt(ask);
      }
      return { time, budget, ask, sale };
    });
    return { config, history, sales, gross: String(gross), floor: state.floorPrice };
  }
  return { a: run(a), b: run(b) };
}

export function restoreComparison(saved) {
  if (settingsError(saved?.a) || settingsError(saved?.b) || visitsError(saved?.visits)) return null;
  const config = side => Object.fromEntries(fields.map(key => [key, saved[side][key]]));
  return { a: config("a"), b: config("b"), visits: saved.visits.map(({ time, budget }) => ({ time, budget })) };
}

export function insight({ a, b }) {
  const different = i => Boolean(a.history[i].sale) !== Boolean(b.history[i].sale);
  const fork = a.history.findIndex((_, i) => different(i));
  if (fork !== -1) {
    const [buy, skip] = a.history[fork].sale ? ["A", "B"] : ["B", "A"];
    const { budget, ask } = a.history[fork];
    const [paid, missed] = buy === "A" ? [ask, b.history[fork].ask] : [b.history[fork].ask, ask];
    return `At visit ${fork + 1}, a budget of ${format(budget)} ticks buys a copy in ${buy} for ${format(paid)}. In ${skip}, the ask is ${format(missed)}.`;
  }
  if (fields.every(key => a.config[key] === b.config[key])) return "The settings are identical. Change one input to see its effect.";
  const change = a.history.findIndex((v, i) => v.ask !== b.history[i].ask);
  if (change < 0) return "Both auctions quote the same price at every visit. Try another visit or change a setting.";
  return `The first price difference is at visit ${change + 1}. A asks ${format(a.history[change].ask)} ticks and B asks ${format(b.history[change].ask)}. The same visitors buy in both auctions.`;
}

export function drawComparison(chart, result) {
  const high = Math.max(...sides.flatMap(side => [Number(result[side].config.initAsk),
    ...result[side].sales.map(s => Number(s.nextState.openingAsk))]));
  const last = result.a.history.at(-1).time;
  const step = last >= 600 ? 120 : last >= 60 ? 20 : 4;
  const end = Math.min(HORIZON, Math.ceil((last + 1) / step) * step);
  const axes = chartAxes(chart, high, end);
  const { x, y, add } = axes;
  chart.setAttribute("aria-label", `Asks through ${duration(end)}. A sold ${result.a.sales.length} copies, B sold ${result.b.sales.length}. Prices for each visit are listed below.`);
  const colors = { a: "var(--chart-active)", b: "var(--chart-floor)" };
  for (const side of sides) drawCurve(axes, result[side].config, result[side].sales, colors[side], side === "b");
  for (const side of sides) {
    for (const [i, visit] of result[side].history.entries()) {
      // Keep the curve at the exact time. When dots would overlap, connect
      // them to that instant from opposite sides so a skip stays visible.
      const close = Math.abs(y(result.a.history[i].ask) - y(result.b.history[i].ask)) < 10;
      const cx = x(visit.time), cy = y(visit.ask);
      const offset = close ? (side === "a" ? -5 : 5) : 0;
      if (close) add("line", { x1: cx, y1: cy, x2: cx + offset, y2: cy, stroke: colors[side] });
      add("circle", { cx: cx + offset, cy, r: 3.5,
        stroke: colors[side], "stroke-width": 1.6, fill: visit.sale ? colors[side] : "var(--panel)" });
    }
  }
}

const $ = id => document.getElementById(id);

function cell(row, text) {
  const td = row.insertCell();
  if (text !== undefined) td.textContent = text;
  return td;
}

function numberInput(row, label, max, min = 0) {
  const input = document.createElement("input");
  Object.assign(input, { type: "number", inputMode: "numeric", min, max, step: 1, required: true });
  input.setAttribute("aria-label", label);
  cell(row).append(input);
  return input;
}

function mountComparison(simulationSettings) {
  const chart = $("compare-chart");
  const rules = $("rule-inputs");
  const visits = $("visit-inputs");
  const inputs = { a: {}, b: {} };
  let result;
  let rows = [];

  function ruleRow(label) {
    const row = rules.insertRow();
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = label;
    row.append(th);
    return row;
  }

  const presetRow = ruleRow("Preset");
  for (const side of sides) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", `Auction ${side.toUpperCase()} preset`);
    for (const [key, value] of Object.entries({ "": "Load…", ...presetNames, simulation: "My simulation" })) {
      const option = new Option(value, key);
      option.disabled = !key;
      select.add(option);
    }
    select.value = "";
    cell(presetRow).append(select);
    select.addEventListener("change", () => {
      setRules(side, select.value === "simulation" ? simulationSettings() : presets[select.value]);
      select.value = "";
      render(true);
    });
  }
  for (const key of fields) {
    const row = ruleRow(labels[key]);
    for (const side of sides) {
      inputs[side][key] = numberInput(row, `Auction ${side.toUpperCase()} ${labels[key]}`, 1000000, 1);
    }
  }

  function setRules(side, config) {
    for (const key of fields) inputs[side][key].value = config[key];
  }

  function readRules(side) {
    return Object.fromEntries(fields.map(key => [key, String(inputs[side][key].valueAsNumber)]));
  }

  function appendVisit({ time, budget }) {
    const row = visits.insertRow();
    const seconds = numberInput(row, "", HORIZON);
    const limit = numberInput(row, "", 999999999);
    seconds.value = time;
    limit.value = budget;
    const prices = { a: cell(row), b: cell(row) };
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-visit";
    remove.textContent = "×";
    cell(row).append(remove);
    const entry = { seconds, limit, prices, remove };
    rows.push(entry);
    remove.addEventListener("click", () => {
      const i = rows.indexOf(entry);
      rows.splice(i, 1);
      row.remove();
      render(true);
      rows[Math.min(i, rows.length - 1)].seconds.focus();
    });
    return entry;
  }

  function showPrices(prices, i) {
    for (const side of sides) {
      const visit = result?.[side].history[i];
      prices[side].textContent = visit ? format(visit.ask) : "—";
      if (visit) {
        const action = document.createElement("span");
        action.textContent = visit.sale ? "Bought" : "Skipped";
        action.className = visit.sale ? `series-${side}` : "skipped";
        prices[side].append(action);
      }
    }
  }

  function render(save) {
    const data = { a: readRules("a"), b: readRules("b"),
      visits: rows.map(({ seconds, limit }) => ({ time: seconds.valueAsNumber, budget: String(limit.valueAsNumber) })) };
    const ruleError = sides.filter(side => settingsError(data[side]))
      .map(side => side.toUpperCase() + " · " + settingsError(data[side])).join(" ");
    const visitError = visitsError(data.visits);
    $("rule-error").textContent = ruleError;
    $("visit-error").textContent = visitError;
    $("add-visit").disabled = rows.length >= LIMIT || Boolean(visitError);
    result = ruleError || visitError ? null : compareVisits(data);
    const changes = fields.filter(key => data.a[key] !== data.b[key]);
    for (const side of sides) {
      const run = result?.[side];
      const preset = Object.keys(presets).find(name => fields.every(k => presets[name][k] === data[side][k]));
      const label = run && changes.length === 1 ? `${labels[changes[0]]} ${format(data[side][changes[0]])}` :
        presetNames[preset] ?? "Custom";
      $("name-" + side).textContent = run ? label : "";
      $("sold-" + side).textContent = run ? run.sales.length : "—";
      $("gross-" + side).textContent = run ? format(run.gross) : "—";
      $("floor-" + side).textContent = run ? format(run.floor) : "—";
    }
    rows.forEach(({ seconds, limit, prices, remove }, i) => {
      seconds.setAttribute("aria-label", `Visit ${i + 1} time in seconds`);
      limit.setAttribute("aria-label", `Visit ${i + 1} budget in ticks`);
      remove.setAttribute("aria-label", `Remove visit ${i + 1}`);
      remove.disabled = rows.length === 1;
      showPrices(prices, i);
    });
    $("compare-insight").textContent = result ? insight(result) : (ruleError || visitError);
    if (!result) {
      chart.replaceChildren();
      chart.setAttribute("aria-label", "Correct the inputs to see the price curves.");
      return;
    }
    drawComparison(chart, result);
    if (!save) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(data));
      $("compare-storage").textContent = "";
    } catch {
      $("compare-storage").textContent = "This comparison will last until you leave the page.";
    }
  }

  function populate(data, save) {
    for (const side of sides) setRules(side, data[side]);
    visits.replaceChildren();
    rows = [];
    data.visits.forEach(appendVisit);
    render(save);
  }

  rules.addEventListener("input", event => { if (event.target.tagName === "INPUT") render(true); });
  visits.addEventListener("input", () => render(true));
  $("add-visit").addEventListener("click", () => {
    const last = rows.at(-1);
    const next = appendVisit({ time: Math.min(HORIZON, last.seconds.valueAsNumber + 60), budget: last.limit.value });
    render(true);
    next.seconds.focus();
    next.seconds.select();
  });
  $("reset-comparison").addEventListener("click", () => populate(example, true));
  let saved;
  try { saved = restoreComparison(JSON.parse(localStorage.getItem(storageKey))); } catch { /* No usable storage. */ }
  populate(saved ?? example, false);
  new ResizeObserver(() => {
    if (result && chart.clientWidth) drawComparison(chart, result);
  }).observe(chart);
}

function mountPlayground() {
  const nav = $("lab-modes");
  nav.hidden = false;
  let hasSimulation = false, hasComparison = false;
  let applied;
  function show() {
    const compare = location.hash === "#compare";
    $("comparison").hidden = !compare;
    $("simulation").hidden = compare;
    $("simulator-status").hidden = compare;
    for (const link of nav.querySelectorAll("a")) {
      if (link.hash === (compare ? "#compare" : "#lab")) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    }
    if (compare && !hasComparison) {
      mountComparison(() => applied ?? loadSimulation()?.config ?? reference);
      hasComparison = true;
    } else if (!compare && !hasSimulation) {
      mountLab(config => { applied = config; });
      hasSimulation = true;
    }
  }
  show();
  window.addEventListener("hashchange", () => {
    if (location.hash === "#lab" || location.hash === "#compare") show();
  });
}

if (typeof document !== "undefined") mountPlayground();
