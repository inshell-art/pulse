import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../.agents/skills/pulse-auction-calibration/scripts/compare-v1.mjs", import.meta.url));
const model = fileURLToPath(new URL("./helpers/pulseCoreSpecModel.js", import.meta.url));
const sig = {
  policy: "sig",
  genesisPrice: "1000000000000000",
  genesisFloor: "100000000000000",
  kValues: ["100000000000000000"],
  ptsValues: ["100000000"],
  startTime: "1790985600",
};

function run(input) {
  return spawnSync(process.execPath, [script, model], {
    encoding: "utf8", input: JSON.stringify(input),
  });
}

function compare(input) {
  const result = run(input);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).rows;
}

describe("V1 calibration Skill", function () {
  it("applies the Sig grid only to inputs and preserves exact V1 quotes", function () {
    const [row] = compare({
      ...sig,
      opening: ["138", "139"].map(afterSeconds => ({
        label: "collector budget", afterSeconds, maxWei: "500000000000000",
      })),
    });
    assert.equal(row.openingAskWei, "1000900900900900");
    assert.deepEqual(row.checks.map(check => [check.wei, check.withinBounds]), [
      ["501606425702811", false],
      ["500000000000000", true],
    ]);
    assert.equal(row.status, "misses-bounds");
  });

  it("accepts one as a power of ten while preserving Core validity checks", function () {
    const rows = compare({ ...sig, genesisPrice: "10", genesisFloor: "1", kValues: ["1", "10"], ptsValues: ["1"] });
    assert.equal(rows[0].reason, "GenesisGapExceedsK");
    assert.equal(rows[1].status, "passes");
  });

  it("rejects a whole Sig request before returning any off-grid or partial results", function () {
    for (const [change, reason] of [
      [{ genesisPrice: "3000000000000000" }, /requires genesisPrice/],
      [{ genesisFloor: "400000000000000" }, /requires genesisFloor/],
      [{ genesisFloor: "0" }, /requires genesisFloor/],
      [{ genesisFloor: sig.genesisPrice }, /genesisPrice > genesisFloor/],
      [{ genesisFloor: "10000000000000000" }, /genesisPrice > genesisFloor/],
      [{ kValues: [...sig.kValues, "100000000000000001"] }, /requires k/],
      [{ ptsValues: [...sig.ptsValues, "123"] }, /requires pts/],
      [{ policy: "sigs" }, /Unknown calibration policy/],
    ]) {
      const result = run({ ...sig, ...change });
      assert.equal(result.status, 1, JSON.stringify(change));
      assert.equal(result.stdout, "");
      assert.match(result.stderr, reason);
    }
  });

  it("keeps the generic V1 one-minute example available without the Sig policy", function () {
    const [row] = compare({
      genesisPrice: "5500000000000000", genesisFloor: "5000000000000000",
      kValues: ["30000000000000000"], ptsValues: ["100000000000"], startTime: sig.startTime,
      opening: [{ label: "half premium", afterSeconds: "60", maxWei: "5250000000000000" }],
    });
    assert.equal(row.status, "passes");
    assert.equal(row.checks[0].wei, "5250000000000000");
  });
});
