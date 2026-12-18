import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkConfig, referenceProfile } from "./check-core-v2-config.js";
import { checkBundle } from "./lib/core-v2-bundle.js";

const evm = fileURLToPath(new URL("../", import.meta.url));
const base = "068b9321769906c0dc9401dc1e808e8dcac60481";
const design = "../docs/evm/pulse-next-design.md";
const files = [
  design, "../docs/evm/pulse-core-v2-precision.md",
  "hardhat.config.js", "package.json", "package-lock.json",
  "hardhat.core-release.config.js", "config/core-build.js",
  "scripts/lib/build-evidence.js", "scripts/lib/core-v2-bundle.js",
  "scripts/check-core-v2.js", "scripts/check-core-v2-config.js",
  "src/core/PulseCoreV2.sol", "src/interfaces/IPulseCoreV2.sol",
  "src/mocks/PulseV2ConsumerHarness.sol", "src/mocks/RejectEtherReceiver.sol",
  "test/pulseCoreV2.test.js", "test/helpers/pulseCoreV2Model.js", "test/helpers/time.js",
];
const required = [
  "enforces input, state and timestamp bounds",
  "matches integer transitions at same-second, idle and width boundaries",
  "matches an independent model across seeded trajectories and the wide domain",
  "replays both four-visit examples and the one-tick acceptance fork",
  "settles quote ± one tick exactly and rolls back failed settlement",
  "checks declared units, movement, headroom and any ordering claim",
];
const testArgs = ["--config", "hardhat.core-release.config.js", "--network", "default", "test", "test/pulseCoreV2.test.js"];

function git(...args) {
  return execFileSync("git", args, { cwd: evm });
}

function snapshot() {
  const revision = git("rev-parse", "HEAD").toString().trim();
  const pinnedDesign = git("show", `${base}:docs/evm/pulse-next-design.md`);
  if (!readFileSync(join(evm, design)).equals(pinnedDesign)) {
    throw new Error("The working design differs from the signed revision");
  }
  const sha256 = Object.fromEntries(files.map((path) => [
    path, createHash("sha256").update(readFileSync(join(evm, path))).digest("hex"),
  ]));
  return { revision, sha256 };
}

function runPrecisionGate(freeze) {
  const start = snapshot();
  if (freeze && git("status", "--porcelain").length) {
    throw new Error("Freeze requires a clean candidate checkout");
  }
  const temporary = mkdtempSync(join(tmpdir(), "pulse-v2-precision-"));
  try {
    const path = join(temporary, "mocha.json");
    const result = spawnSync(process.execPath, [join(evm, "node_modules/.bin/hardhat"), ...testArgs], {
      cwd: evm,
      env: { ...process.env, PULSE_V2_TEST_RECEIPT: path },
      stdio: "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`V2 test command failed (${result.signal ?? result.status})`);
    const { build, ...observed } = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(observed.tests) || !required.every((test) => observed.tests.includes(test)) ||
        !Number.isSafeInteger(observed.parityChecks) || observed.parityChecks < 564 ||
        observed.seed !== "0x50554c53" ||
        !/^0x[0-9a-f]{64}$/.test(observed.runtimeKeccak256)) {
      throw new Error("Required V2 test evidence is missing");
    }
    if (JSON.stringify(start) !== JSON.stringify(snapshot())) {
      throw new Error("The V2 candidate changed while the gate ran");
    }
    const referenceChecks = checkConfig(referenceProfile);
    const manifest = checkBundle(build, observed.runtimeKeccak256, freeze);
    return {
      result: "PASS",
      gate: "Pulse Core V2 build precision",
      signedDesignRevision: base,
      candidate: start,
      checkedAt: new Date().toISOString(),
      node: process.version,
      testCommand: `hardhat ${testArgs.join(" ")}`,
      domain: { priceAndConfig: "uint128 payment ticks", timestamps: "uint64 seconds", round: "floor" },
      referenceProfile,
      referenceChecks,
      compiler: manifest.compiler,
      creationKeccak256: manifest.creationCodeHash,
      abiSha256: manifest.filesSha256["IPulseCoreV2.abi.json"],
      projectAcceptance: "Requires paid settlement and rollback evidence from the exact downstream consumer",
      ...observed,
    };
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

const json = (data) => JSON.stringify(data, (_, value) => typeof value === "bigint" ? value.toString() : value, 2);
const args = process.argv.slice(2);

try {
  if (args.length === 2 && args[0] === "--config") {
    const profile = JSON.parse(readFileSync(args[1], "utf8"));
    console.log(json({
      numericProfile: "PASS",
      checks: checkConfig(profile),
      projectAcceptance: "PENDING: exact consumer, settlement boundaries, replay, and rollback evidence",
    }));
  } else {
    const freeze = args[0] === "--freeze";
    if (freeze) args.shift();
    if (args.length !== 0 && !(args.length === 2 && args[0] === "--receipt")) {
      throw new Error("Usage: check-core-v2.js [--freeze] [--receipt path] or --config profile.json");
    }
    const receipt = json(runPrecisionGate(freeze));
    if (args.length === 2) writeFileSync(args[1], `${receipt}\n`, { flag: "wx" });
    console.log(receipt);
  }
} catch (error) {
  console.error(`Pulse Core V2 gate blocked: ${error.message}`);
  process.exitCode = 1;
}
