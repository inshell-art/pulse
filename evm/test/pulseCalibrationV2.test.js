import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MAX_PRICE, MAX_TIME } from "./helpers/pulseCoreV2Model.js";

const root = new URL("../../", import.meta.url);
const skill = new URL(".agents/skills/pulse-auction-calibration/", root);
const script = fileURLToPath(new URL("scripts/compare-v2.mjs", skill));
const example = JSON.parse(readFileSync(new URL("references/v2-example.json", skill)));
const vectors = JSON.parse(readFileSync(new URL("evm/releases/pulse-core-v2/vectors.json", root)));
const baseline = { grid: vectors.config, startTimestamp: vectors.startTime };

function run(input) {
  return spawnSync(process.execPath, [script, fileURLToPath(root)], {
    encoding: "utf8", input: JSON.stringify(input), maxBuffer: 4 * 1024 * 1024,
  });
}

function compare(input) {
  const result = run(input);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.projectAcceptance, "pending");
  return report.rows;
}

describe("V2 calibration Skill", function () {
  it("matches every quote and transition in both released histories", function () {
    for (const history of vectors.histories) {
      const visits = history.map(({ time, budget }) => ({ afterSeconds: time, budget }));
      const [row] = compare({ ...baseline, visits });
      assert.deepEqual(row.history, history);
      assert.equal(row.numericProfile.status, "not_checked");
    }
  });

  it("replays the downstream effect of changing the second budget by a tick", function () {
    for (const [budget, sold, gross, floor] of [["225", "3", "799", "124"], ["226", "2", "758", "155"], ["227", "2", "758", "155"]]) {
      const visits = structuredClone(example.visits);
      visits[1].budget = budget;
      const [row] = compare({ ...baseline, visits });
      assert.deepEqual([row.sold, row.gross, row.finalFloor], [sold, gross, floor]);
    }
  });

  it("separates owner bounds and numeric checks across every legal reference floor cap", function () {
    const grid = { ...vectors.config, floorCap: Array.from({ length: 100 }, (_, i) => String(i + 1)) };
    const rows = compare({ ...example, grid });
    assert.equal(rows.length, 100);
    assert.deepEqual(rows.filter(row => row.meetsBounds && row.numericProfile.status === "passed")
      .map(row => row.config.floorCap), ["35", "36", "37", "38", "39"]);
    assert.match(rows[9].numericProfile.reason, /Floor-step/);
    assert.equal(rows[9].meetsBounds, true);
    assert.equal(rows[39].meetsBounds, false);
    assert.equal(rows[39].numericProfile.status, "passed");
    assert.deepEqual(compare(example), [rows[9], rows[34], rows[38], rows[39], rows[99]]);
  });

  it("keeps quiet checkpoints separate from purchases and uses actual elapsed time", function () {
    const opening = [{ afterSeconds: "0" }, { afterSeconds: "1", maxAsk: "924" }];
    const visits = ["0", "0", "1"].map(afterSeconds => ({ afterSeconds, budget: "2000" }));
    const [row] = compare({ ...baseline, startTimestamp: "9007199254740993", opening, visits });
    assert.deepEqual(row.quiet.map(x => x.ask), ["1000", "925"]);
    assert.equal(row.meetsBounds, false);
    assert.equal(row.history[2].time, "9007199254740994");
    assert.deepEqual(row.history.map(x => x.sale.premium), ["50", "50", "50"]);
    assert.deepEqual(row.history.map(x => x.sale.floorIncrease), ["0", "90", "81"]);
  });

  it("reports zero moves and invalid combinations individually, including a next-ask overflow", function () {
    const grid = { ...vectors.config, premiumCap: ["1", "100"], floorCap: ["1", "100"] };
    const rows = compare({ ...baseline, grid, visits: example.visits });
    assert.equal(rows.length, 4);
    assert.equal(rows[0].history[0].sale.next.openingAsk, "532");
    assert.equal(rows[0].history[1].sale.floorIncrease, "0");
    assert.equal(rows[1].invalid, "InvalidConfig");
    const [overflow] = compare({ ...baseline, grid: { ...vectors.config, initAsk: String(MAX_PRICE) },
      visits: [{ afterSeconds: "0", budget: String(MAX_PRICE) }] });
    assert.equal(overflow.invalid, "NextAskOutOfRange");
  });

  it("blocks unsupported numeric claims even if the model produces a history", function () {
    for (const change of [{ expectedSales: "2" }, { maxElapsedSeconds: "359" },
      { minPremiumTicks: "0" }, { minPremiumTicks: "51" }, { weiPerTick: 1 }]) {
      const [row] = compare({ ...example, grid: { ...vectors.config, floorCap: "35" },
        precision: { ...example.precision, ...change } });
      assert.equal(row.sold, "4");
      assert.equal(row.numericProfile.status, "blocked");
    }
  });

  it("rejects unsafe or ambiguous input instead of silently narrowing the comparison", function () {
    const valid = { ...baseline, visits: example.visits };
    for (const change of [
      { grid: { ...vectors.config, k: 10000 } }, { grid: { ...vectors.config, pts: ["1", "1"] } },
      { startTimestamp: String(MAX_TIME) }, { visits: [...example.visits].reverse() },
      { visits: [{ afterSeconds: "1", bugdet: "1000" }] }, { precision: { floorCap: "35" } },
      { opening: [{ afterSeconds: "0", minAsk: "101", maxAsk: "100" }] },
    ]) {
      const result = run({ ...valid, ...change });
      assert.equal(result.status, 1, JSON.stringify(change));
      assert.equal(result.stdout, "");
    }
  });
});
