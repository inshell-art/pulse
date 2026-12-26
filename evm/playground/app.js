// The browser uses decimal strings at the gateway boundary and integer math
// for prices. Only chart coordinates, slider positions and labels use Number.
const STORAGE_KEY = "pulse-core-playground/v2";
export const LIMIT = 100;
export const HORIZON = 86400;
export const reference = { initAsk: "1000", initFloor: "100", k: "10000", pts: "100", premiumCap: "100", floorCap: "100" };
export const presets = {
  reference,
  slow: { ...reference, k: "100000" },
  gentle: { ...reference, floorCap: "10" }
};
export const fields = Object.keys(reference);
export const format = value => BigInt(value).toLocaleString("en-US");

export function settingsError(config) {
  if (fields.some(key => typeof config?.[key] !== "string" || !/^(?:[1-9]\d{0,5}|1000000)$/.test(config[key]))) {
    return "For this demo, enter whole numbers from 1 to 1,000,000.";
  }
  if (BigInt(config.initAsk) <= BigInt(config.initFloor)) return "Set the initial ask above the initial floor.";
  if (BigInt(config.floorCap) > BigInt(config.initFloor) || BigInt(config.floorCap) > BigInt(config.premiumCap)) {
    return "The floor cap can’t exceed the initial floor or the premium cap.";
  }
  return "";
}

export function initialize(config) {
  return { openingAsk: config.initAsk, floorPrice: config.initFloor, previousPayment: "0", epochStart: "0" };
}

export function quote(config, state, time) {
  const gap = BigInt(state.openingAsk) - BigInt(state.floorPrice);
  const elapsed = BigInt(time) - BigInt(state.epochStart);
  if (elapsed < 0n) throw new RangeError("Time precedes this auction");
  const k = BigInt(config.k);
  return String(BigInt(state.floorPrice) + k * gap / (k + elapsed * gap));
}

export function targetPremium(config, wait) {
  return BigInt(config.pts) * (BigInt(wait) || 1n);
}

export function advance(config, state, time) {
  const ask = quote(config, state, time);
  const wait = BigInt(time) - BigInt(state.epochStart);
  const target = targetPremium(config, wait);
  const cap = BigInt(config.premiumCap);
  const premium = cap * target / (cap + target);
  const previous = BigInt(state.previousPayment);
  const lower = previous < BigInt(ask) ? previous : BigInt(ask);
  const floor = BigInt(state.floorPrice);
  const increase = lower ? BigInt(config.floorCap) * (lower - floor) / lower : 0n;
  return {
    ask, premium: String(premium), floorIncrease: String(increase),
    nextState: {
      openingAsk: String(BigInt(ask) + premium), floorPrice: String(floor + increase),
      previousPayment: ask, epochStart: String(time)
    }
  };
}

export function matches(actual, expected) {
  return Object.entries(expected).every(([key, value]) => typeof value === "object"
    ? matches(actual?.[key], value) : actual?.[key] === value);
}

// Persist only settings and times. Rebuild derived states instead of trusting
// cached amounts or forwarding arbitrary fields from browser storage.
export function replay(saved) {
  if (settingsError(saved?.config) || !Array.isArray(saved.times) || saved.times.length > LIMIT) return null;
  const config = Object.fromEntries(fields.map(key => [key, saved.config[key]]));
  const sales = [];
  let state = initialize(config);
  const validTime = t => Number.isInteger(t) && t >= Number(state.epochStart) && t <= HORIZON;
  for (const time of saved.times) {
    if (!validTime(time)) return null;
    const sale = advance(config, state, time);
    sales.push(sale);
    state = sale.nextState;
  }
  return validTime(saved.time) ? { config, sales, time: saved.time } : null;
}

export function duration(seconds) {
  const pieces = [];
  if (seconds >= 3600) pieces.push(Math.floor(seconds / 3600) + "h");
  if (seconds % 3600 >= 60) pieces.push(Math.floor(seconds % 3600 / 60) + "m");
  if (seconds % 60 || !pieces.length) pieces.push(seconds % 60 + "s");
  return pieces.join(" ");
}

export function chartAxes(chart, high, end) {
  const width = Math.max(240, chart.clientWidth);
  const height = chart.clientHeight || 270;
  const top = 16, bottom = height - 27, right = width - 14;
  const magnitude = 10 ** Math.floor(Math.log10(high / 4));
  const step = Math.max(1, Math.ceil(high / 4 / magnitude) * magnitude);
  const left = 12 + format(step * 4).length * 7;
  const x = t => left + (right - left) * t / end;
  const y = amount => bottom - (bottom - top) * Number(amount) / (step * 4);
  function add(tag, attrs, text) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text !== undefined) el.textContent = text;
    chart.append(el);
  }
  chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
  chart.replaceChildren();
  for (let i = 0; i <= 4; i++) {
    const level = step * i;
    add("line", { x1: left, x2: right, y1: y(level), y2: y(level), stroke: "var(--chart-grid)", "stroke-width": .7 });
    add("text", { x: left - 9, y: y(level) + 4, "text-anchor": "end" }, format(level));
  }
  const divisions = width < 450 ? 2 : 4;
  for (let i = 0; i <= divisions; i++) {
    const second = Math.round(i * end / divisions);
    add("text", { x: x(second), y: height - 5, "text-anchor": i === divisions ? "end" : i ? "middle" : "start" }, duration(second));
  }

  return { add, x, y, width, top, bottom, end };
}

// Both modes use the same sampled price path, including the exact purchase
// and next opening at each vertical jump.
export function drawCurve(axes, config, sales, stroke, dashed = false) {
  const { add, x, y, width, end } = axes;
  const states = [initialize(config), ...sales.map(sale => sale.nextState)];
  let floors = "";
  states.forEach((state, index) => {
    const start = Number(state.epochStart);
    const finish = sales[index] ? Number(sales[index].nextState.epochStart) : end;
    floors += (index ? "V" + y(state.floorPrice) : `M${x(start)} ${y(state.floorPrice)}`) + "H" + x(finish);
    let path = `M${x(start)} ${y(state.openingAsk)}`;
    // Always sample the first second and the exact endpoints of each auction.
    const stride = Math.max(1, Math.floor(end / width));
    for (let t = start + 1; t < finish; t += stride) path += `L${x(t)} ${y(quote(config, state, t))}`;
    path += `L${x(finish)} ${y(quote(config, state, finish))}`;
    if (sales[index]) path += "V" + y(states[index + 1].openingAsk);
    add("path", { d: path, fill: "none", stroke, "stroke-dasharray": dashed ? "6 4" : "none", "stroke-width": 2.2, "stroke-linejoin": "round" });
  });
  return floors;
}

function drawChart(chart, scenario, end) {
  const { config, sales, time } = scenario;
  const states = [initialize(config), ...sales.map(sale => sale.nextState)];
  const high = Math.max(...states.map(state => Number(state.openingAsk)));
  const axes = chartAxes(chart, high, end);
  const { add, x, y, top, bottom } = axes;
  const current = states.at(-1);
  const price = quote(config, current, time);
  chart.setAttribute("aria-label", `At ${duration(time)}, ask ${price} ticks, floor ${current.floorPrice}. ${sales.length} simulated purchase${sales.length === 1 ? "" : "s"}. Chart spans ${duration(end)} from opening.`);
  const floors = drawCurve(axes, config, sales, "var(--chart-active)");
  add("path", { d: floors, fill: "none", stroke: "var(--chart-floor)", "stroke-width": 2, "stroke-dasharray": "6 4" });
  add("line", { x1: x(time), x2: x(time), y1: top, y2: bottom, stroke: "var(--chart-cursor)", "stroke-dasharray": "3 4" });
  for (const sale of sales) {
    add("circle", { cx: x(sale.nextState.epochStart), cy: y(sale.ask), r: 4, fill: "var(--orange)", stroke: "var(--panel)" });
  }
  // With a zero premium the purchase and current ask occupy the same point.
  add("circle", { cx: x(time), cy: y(price), r: 6, fill: "none", stroke: "var(--chart-active)", "stroke-width": 2 });
}

const mismatch = "Core V2 and the preview disagree.";
function requestFailure(error) {
  const status = error?.cause?.status;
  if (status === 429) return "The playground has reached its request limit. Wait a moment and retry.";
  if (status === 503) return "The playground couldn’t verify the calculation with Sepolia.";
  return "The playground couldn’t complete the request.";
}

async function request(body) {
  const options = { signal: AbortSignal.timeout(25000) };
  if (body) Object.assign(options, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Pulse-Playground": "1" },
    body: JSON.stringify(body)
  });
  const response = await fetch(body ? "/api/call" : "/api/status", options);
  if (!response.ok) throw new Error("Gateway request failed", { cause: response });
  return response.json();
}

export function loadSimulation() {
  try { return replay(JSON.parse(localStorage.getItem(STORAGE_KEY))); }
  catch { return null; }
}

export function mountLab(onApply = () => {}) {
  const $ = id => document.getElementById(id);
  const slider = $("time-slider");
  const waitButtons = document.querySelectorAll("[data-wait]");
  const presetButtons = document.querySelectorAll("[data-preset]");
  const buy = $("buy-button");
  let scenario = loadSimulation() ?? replay({ config: reference, times: [], time: 12 });
  onApply(scenario.config);
  let ready = false, busy = false;
  let generation = 0, quoteId = 0, timer;
  let end = chartEnd(scenario.time);

  // Keep the full sequence on one timeline. Only the latest auction can be scrubbed.
  function chartEnd(time) {
    return Math.min(HORIZON, Math.ceil((time + 60) / 120) * 120);
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        config: scenario.config, time: scenario.time,
        times: scenario.sales.map(s => Number(s.nextState.epochStart))
      }));
      $("save-help").textContent = "";
    } catch {
      $("save-help").textContent = "This browser can’t save your simulation. It will last until you leave the page.";
    }
  }
  function current() {
    return scenario.sales.at(-1)?.nextState ?? initialize(scenario.config);
  }
  function displaySettings(preset) {
    for (const key of fields) $(key).value = preset[key];
    updateSettings();
  }
  function draft() {
    return Object.fromEntries(fields.map(key => [key, String($(key).valueAsNumber)]));
  }
  function updateSettings() {
    const config = draft();
    for (const button of presetButtons) {
      const selected = matches(config, presets[button.dataset.preset]);
      button.classList.toggle("active", selected);
      button.setAttribute("aria-pressed", String(selected));
    }
    const error = settingsError(config);
    const initial = initialize(config);
    $("settings-preview").textContent = error ||
      `After one quiet minute, the ask would be ${format(quote(config, initial, 60))} ticks. Buying then would add a premium of ${format(advance(config, initial, 60).premium)} ticks.`;
    $("settings").querySelector("[type=submit]").disabled = Boolean(error);
  }
  function history() {
    $("history-details").hidden = !scenario.sales.length;
    $("sale-count").textContent = scenario.sales.length;
    $("story-list").replaceChildren();
    scenario.sales.forEach((sale, i) => {
      const row = document.createElement("div");
      row.className = "story-item";
      const num = document.createElement("span");
      num.className = "story-index";
      num.textContent = String(i + 1).padStart(2, "0");
      const copy = document.createElement("div");
      copy.className = "story-copy";
      const main = document.createElement("strong");
      main.textContent = `${duration(Number(sale.nextState.epochStart))} · Paid ${format(sale.ask)} ticks`;
      const changes = document.createElement("span");
      changes.textContent = `Premium +${format(sale.premium)} → ask ${format(sale.nextState.openingAsk)} · Floor +${format(sale.floorIncrease)} → ${format(sale.nextState.floorPrice)}`;
      copy.append(main, changes);
      row.append(num, copy);
      $("story-list").prepend(row);
    });
  }
  function setEnabled() {
    const full = scenario.sales.length >= LIMIT;
    buy.disabled = busy || !ready || full;
    buy.textContent = busy ? "Checking purchase…" : "Simulate purchase";
    slider.disabled = busy || Number(current().epochStart) === HORIZON;
    for (const button of waitButtons) button.disabled = busy || scenario.time + Number(button.dataset.wait) > HORIZON;
    if (full) $("action-help").textContent = "This demo holds 100 purchases. Start again to try another sequence.";
  }
  function render() {
    const { time, sales, config } = scenario;
    const state = current();
    const last = sales.at(-1);
    const purchased = last && Number(state.epochStart) === time;
    const before = purchased ? (sales.at(-2)?.nextState ?? initialize(config)) : state;
    const sale = purchased ? last : advance(config, state, time);
    const wait = time - Number(before.epochStart);
    $("ask-value").textContent = format(quote(config, state, time));
    $("floor-readout").textContent = format(state.floorPrice);
    const elapsed = time - Number(state.epochStart);
    $("time-label").textContent = sales.length ? "Wait since last purchase" : "Wait since opening";
    $("time-value").textContent = duration(elapsed);
    slider.max = end - Number(state.epochStart);
    slider.value = elapsed;
    slider.setAttribute("aria-valuetext", duration(elapsed));
    const next = sale.nextState;
    const floorMessage = before.previousPayment === "0" ? "The first purchase leaves the floor unchanged."
      : sale.floorIncrease === "0" ? "The floor stays level."
      : `The floor ${purchased ? "rose" : "would rise"} by ${format(sale.floorIncrease)} to ${format(next.floorPrice)}.`;
    $("pulse-summary").textContent = (purchased
      ? `You paid ${format(sale.ask)} ticks. The next auction opened at ${format(next.openingAsk)}. `
      : `Buy at ${format(sale.ask)} and the next auction opens at ${format(next.openingAsk)}. `) + floorMessage;
    $("projection-mode").textContent = purchased ? "Your last simulated purchase" : "If you buy at this moment";
    $("wait-readout").textContent = duration(wait);
    $("payment-readout").textContent = format(sale.ask);
    $("pump-readout").textContent = format(targetPremium(config, wait));
    $("actual-pump-readout").textContent = format(sale.premium);
    $("next-ask-readout").textContent = format(next.openingAsk);
    $("lower-readout").textContent = before.previousPayment === "0" ? "First purchase" : format(Math.min(+before.previousPayment, +sale.ask));
    $("step-readout").textContent = format(sale.floorIncrease);
    $("next-floor-readout").textContent = format(next.floorPrice);
    setEnabled();
    drawChart($("chart"), scenario, end);
  }

  function status(kind, message) {
    $("network-dot").className = "network-dot " + kind;
    $("network-status").textContent = message;
    $("retry").hidden = kind !== "error";
  }
  function pause(message) {
    ready = busy = false;
    status("error", message);
    $("action-help").textContent = message + " Purchases are paused. You can still preview prices.";
    $("readout-sub").textContent = "Local preview only.";
    setEnabled();
  }
  function scheduleQuote() {
    clearTimeout(timer);
    const id = ++quoteId;
    if (!ready) return;
    const { time, config } = scenario;
    const state = current();
    const ask = quote(config, state, time);
    $("readout-sub").textContent = "Checking the current ask…";
    timer = setTimeout(async () => {
      try {
        const result = await request({ function: "quote", config, state, timestamp: String(time) });
        if (id !== quoteId) return;
        if (result.ask !== ask) return pause(mismatch);
        $("readout-sub").textContent = "Current ask matches Core V2 on Sepolia.";
      } catch (error) {
        if (id === quoteId) pause(requestFailure(error));
      }
    }, 350);
  }
  async function connect() {
    const id = ++generation;
    ready = busy = false;
    scheduleQuote();
    setEnabled();
    status("", "Checking Core V2 on Sepolia…");
    $("action-help").textContent = "Connecting to Sepolia for read-only calculations…";
    $("readout-sub").textContent = "Local preview while connecting.";
    try {
      const identity = await request();
      if (id !== generation) return;
      if (!identity.verified || identity.chainId !== 11155111 || identity.version !== "2.0.0" ||
          identity.address !== "0x8aB06DDE94897891C17723C893e8E8856Ee6eD28" ||
          identity.runtimeCodeHash !== "0x4516fcd2ad8974da669601947671be29c3e61b6fa39d30a40d662062efc347e9") return pause(mismatch);
      const result = await request({ function: "initialize", config: scenario.config, startTime: "0" });
      if (id !== generation) return;
      if (!matches(result.state, initialize(scenario.config))) return pause(mismatch);
      ready = true;
      status("ready", "Core V2 connected on Sepolia");
      $("action-help").textContent = "";
      setEnabled();
      scheduleQuote();
    } catch (error) {
      if (id === generation) pause(requestFailure(error));
    }
  }
  async function purchase() {
    if (busy || !ready || scenario.sales.length >= LIMIT) return;
    const id = generation;
    busy = true;
    quoteId++;
    clearTimeout(timer);
    setEnabled();
    const { config, time } = scenario;
    const state = current();
    const sale = advance(config, state, time);
    try {
      const result = await request({ function: "advance", config, state, timestamp: String(time) });
      if (id !== generation) return;
      if (!matches(result, sale)) return pause(mismatch);
      scenario.sales.push(sale);
      busy = false;
      end = Math.max(end, chartEnd(time));
      render();
      history();
      save();
      scheduleQuote();
    } catch (error) {
      if (id === generation) pause(requestFailure(error));
    }
  }
  function move(time) {
    if (busy || time < Number(current().epochStart) || time > HORIZON) return;
    scenario.time = time;
    if (time > end) end = chartEnd(time);
    render();
    save();
    scheduleQuote();
  }
  function restart(config) {
    scenario = replay({ config, time: 12, times: [] });
    onApply(scenario.config);
    end = chartEnd(scenario.time);
    displaySettings(config);
    history();
    render();
    save();
    connect();
  }
  slider.addEventListener("input", () => move(Number(current().epochStart) + Number(slider.value)));
  for (const button of waitButtons) button.addEventListener("click", () => move(scenario.time + Number(button.dataset.wait)));
  for (const button of presetButtons) button.addEventListener("click", () => displaySettings(presets[button.dataset.preset]));
  $("settings").addEventListener("input", updateSettings);
  $("settings").addEventListener("submit", event => {
    event.preventDefault();
    if (settingsError(draft())) return;
    restart(draft());
    $("rules").open = false;
    slider.focus({ preventScroll: true });
    $("lab").scrollIntoView();
  });
  buy.addEventListener("click", purchase);
  $("retry").addEventListener("click", connect);
  $("reset-button").addEventListener("click", () => restart(scenario.config));
  displaySettings(scenario.config);
  history();
  render();
  new ResizeObserver(() => drawChart($("chart"), scenario, end)).observe($("chart"));
  return connect();
}
