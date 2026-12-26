import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Use a trusted Pulse checkout. The Skill never maintains a second copy of the math.
if (process.argv.length !== 3) throw new Error("Usage: node compare-v2.mjs <pulse-root> < scenario.json");
const source = path => pathToFileURL(resolve(process.argv[2], "evm", path)).href;
const { initialize, quote, advance, MAX_TIME, MAX_PRICE } = await import(source("test/helpers/pulseCoreV2Model.js"));
const { checkConfig } = await import(source("scripts/check-core-v2-config.js"));
const inputs = ["initAsk", "initFloor", "k", "pts", "premiumCap", "floorCap"];

function fields(value, name, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(name + " must be an object");
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error("Unknown field " + name + "." + key);
  }
}

function uint(value, name, max) {
  if (typeof value !== "string" || value.length > String(max).length ||
      !/^(0|[1-9][0-9]*)$/.test(value) || BigInt(value) > max) {
    throw new Error(name + " must be a decimal integer string between 0 and " + max);
  }
  return BigInt(value);
}

function candidates(grid) {
  fields(grid, "grid", inputs);
  let rows = [{}];
  for (const name of inputs) {
    const values = Array.isArray(grid[name]) ? grid[name] : [grid[name]];
    if (!values.length || rows.length * values.length > 10000) throw new Error("Supply 1 to 10000 combinations per run");
    if (new Set(values).size !== values.length) throw new Error("Duplicate candidate for " + name);
    for (const value of values) uint(value, name, MAX_PRICE);
    rows = rows.flatMap(row => values.map(value => ({ ...row, [name]: value })));
  }
  return rows;
}

function compare(input) {
  fields(input, "scenario", ["grid", "startTimestamp", "opening", "visits", "minSales", "precision"]);
  const { grid, startTimestamp, opening = [], visits = [], minSales, precision } = input;
  const start = uint(startTimestamp, "startTimestamp", MAX_TIME);
  if (!Array.isArray(opening) || !Array.isArray(visits) || !(opening.length + visits.length)) {
    throw new Error("Supply at least one opening checkpoint or visit");
  }
  const configs = candidates(grid);
  if (configs.length * (opening.length + visits.length) > 100000) throw new Error("Split runs above 100000 observations");
  const minimum = minSales === undefined ? 0n : uint(minSales, "minSales", BigInt(visits.length));
  if (precision !== undefined) {
    fields(precision, "precision", ["weiPerTick", "maxElapsedSeconds", "expectedSales", "minPremiumTicks",
      "minFloorStepTicks", "minRepeatExcessTicks", "claimLocalOrdering", "allowZeroMoves"]);
  }

  const elapsed = x => uint(x.afterSeconds, "afterSeconds", MAX_TIME - start);
  const checkpoints = opening.map(point => {
    fields(point, "opening", ["afterSeconds", "minAsk", "maxAsk"]);
    const min = point.minAsk === undefined ? 0n : uint(point.minAsk, "minAsk", MAX_PRICE);
    const max = point.maxAsk === undefined ? MAX_PRICE : uint(point.maxAsk, "maxAsk", MAX_PRICE);
    if (min > max) throw new Error("minAsk exceeds maxAsk");
    return { afterSeconds: elapsed(point), min, max };
  });
  let last = 0n;
  const opportunities = visits.map(visit => {
    fields(visit, "visit", ["afterSeconds", "budget"]);
    const afterSeconds = elapsed(visit);
    if (afterSeconds < last) throw new Error("Visits must be in chronological order");
    last = afterSeconds;
    return { time: start + afterSeconds, budget: uint(visit.budget, "budget", MAX_PRICE) };
  });

  function preflight(config, longestWait, sold) {
    if (!precision) return { status: "not_checked" };
    try {
      const checks = checkConfig({ ...config, startTimestamp, ...precision });
      if (longestWait > BigInt(precision.maxElapsedSeconds) || sold > BigInt(precision.expectedSales)) {
        return { status: "blocked", reason: "Replay exceeds declared waiting time or sale count" };
      }
      return { status: "passed", checks };
    } catch (error) {
      return { status: "blocked", reason: error.message };
    }
  }

  function replay(config) {
    const c = Object.fromEntries(inputs.map(name => [name, BigInt(config[name])]));
    let state = initialize(c, start);
    let longestWait = 0n;
    let sold = 0n;
    let gross = 0n;
    // Each quiet checkpoint is independent of the budget-driven history.
    const quiet = checkpoints.map(({ afterSeconds, min, max }) => {
      const ask = quote(c, state, start + afterSeconds);
      if (afterSeconds > longestWait) longestWait = afterSeconds;
      return { afterSeconds, ask, withinBounds: min <= ask && ask <= max };
    });
    const history = opportunities.map(({ time, budget }) => {
      const wait = time - state.epochStart;
      if (wait > longestWait) longestWait = wait;
      const ask = quote(c, state, time);
      const sale = ask <= budget ? advance(c, state, time) : null;
      if (sale) {
        state = sale.next;
        sold++;
        gross += sale.payment;
      }
      return { time, budget, ask, sale };
    });
    return { config, quiet, history, sold, gross, finalFloor: state.floorPrice,
      meetsBounds: sold >= minimum && quiet.every(point => point.withinBounds),
      numericProfile: preflight(config, longestWait, sold) };
  }

  const rows = configs.map(config => {
    try {
      return replay(config);
    } catch (error) {
      if (!["InvalidConfig", "NextAskOutOfRange"].includes(error.message)) throw error;
      return { config, invalid: error.message };
    }
  });
  return { version: "Core V2", unit: "ticks", startTimestamp, minSales, precision,
    projectAcceptance: "pending", rows };
}

try {
  const result = compare(JSON.parse(readFileSync(0, "utf8")));
  console.log(JSON.stringify(result, (_, value) => typeof value === "bigint" ? String(value) : value, 2));
} catch (error) {
  console.error("Cannot compare V2 settings. " + error.message);
  process.exitCode = 1;
}
