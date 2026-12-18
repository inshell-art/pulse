import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { id, keccak256 } from "ethers";
import { coreReleaseSolidity } from "../../config/core-build.js";
import { advance, initialize, quote, referenceConfig } from "../../test/helpers/pulseCoreV2Model.js";

const root = new URL("../../", import.meta.url);
const bundle = new URL("releases/pulse-core-v2/", root);
const read = (file) => readFileSync(new URL(file, root), "utf8");
const json = (value) => JSON.stringify(value, (_, v) => typeof v === "bigint" ? v.toString() : v, 2) + "\n";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function visits(secondBudget) {
  let state = initialize(referenceConfig, 0n);
  const offers = [[12n, 600n], [72n, secondBudget], [372n, 150n], [732n, 150n]];
  return offers.map(([time, budget]) => {
    const ask = quote(referenceConfig, state, time);
    const sale = ask <= budget ? advance(referenceConfig, state, time) : null;
    if (sale) state = sale.next;
    return { time, budget, ask, sale };
  });
}

// Only called after the freshly deployed optimized build passes the precision gate.
export function checkBundle(build, testedRuntimeHash, freeze) {
  const { artifact } = build;
  assert.equal(build.compiler, "0.8.24+commit.e11b9ed9");
  assert.equal(artifact.contractName, "PulseCoreV2");
  assert.equal(keccak256(artifact.deployedBytecode), testedRuntimeHash);
  assert.deepEqual(Object.keys(build.sourceHashes).sort(), ["src/core/PulseCoreV2.sol", "src/interfaces/IPulseCoreV2.sol"]);
  for (const [key, expected] of Object.entries(coreReleaseSolidity.settings)) {
    assert.deepEqual(build.settings[key], expected, `Release setting differs: ${key}`);
  }
  for (const field of ["linkReferences", "deployedLinkReferences", "immutableReferences"]) {
    assert.deepEqual(artifact[field], {}, `Unexpected ${field}`);
  }

  const files = {
    "standard-input.json": json(build.standardInput),
    "IPulseCoreV2.abi.json": json(artifact.abi),
    "IPulseCoreV2.sol": read("src/interfaces/IPulseCoreV2.sol"),
    "PulseCoreV2.creation.hex": artifact.bytecode + "\n",
    "PulseCoreV2.runtime.hex": artifact.deployedBytecode + "\n",
    "vectors.json": json({ config: referenceConfig, startTime: 0n, histories: [visits(150n), visits(250n)] }),
  };
  const lock = read("package-lock.json");
  const manifest = {
    schema: "pulse-core-reviewed-build/v2",
    semanticsVersion: "2.0.0",
    versionId: id("pulse-core/2.0.0"),
    contract: artifact.contractName,
    compiler: build.compiler,
    settings: build.settings,
    sourceSha256: build.sourceHashes,
    packageLockSha256: sha256(lock),
    hardhatVersion: JSON.parse(lock).packages["node_modules/hardhat"].version,
    creationBytes: (artifact.bytecode.length - 2) / 2,
    runtimeBytes: (artifact.deployedBytecode.length - 2) / 2,
    creationCodeHash: keccak256(artifact.bytecode),
    runtimeCodeHash: testedRuntimeHash,
    filesSha256: Object.fromEntries(Object.entries(files).map(([name, data]) => [name, sha256(data)])),
  };
  files["manifest.json"] = json(manifest);
  if (freeze) {
    assert(!existsSync(bundle), "A frozen V2 bundle already exists");
    const staging = mkdtempSync(new URL("releases/.pulse-v2-", root));
    try {
      for (const [name, data] of Object.entries(files)) writeFileSync(`${staging}/${name}`, data);
      renameSync(staging, bundle);
    } finally {
      if (existsSync(staging)) rmSync(staging, { recursive: true });
    }
  }
  for (const [name, data] of Object.entries(files)) {
    assert.equal(readFileSync(new URL(name, bundle), "utf8"), data, `Frozen V2 file differs: ${name}`);
  }
  return manifest;
}

export function frozenV2() {
  const manifest = JSON.parse(readFileSync(new URL("manifest.json", bundle), "utf8"));
  assert.equal(manifest.schema, "pulse-core-reviewed-build/v2");
  assert.equal(manifest.versionId, id("pulse-core/2.0.0"));
  function checked(name) {
    const data = readFileSync(new URL(name, bundle), "utf8");
    assert.equal(sha256(data), manifest.filesSha256[name], `Frozen V2 file differs: ${name}`);
    return data;
  }
  const creationCode = checked("PulseCoreV2.creation.hex").trim();
  const runtimeCode = checked("PulseCoreV2.runtime.hex").trim();
  assert.equal(keccak256(creationCode), manifest.creationCodeHash);
  assert.equal(keccak256(runtimeCode), manifest.runtimeCodeHash);
  const abi = JSON.parse(checked("IPulseCoreV2.abi.json"));
  const vectors = JSON.parse(checked("vectors.json"), (_, value) =>
    typeof value === "string" && /^\d+$/.test(value) ? BigInt(value) : value);
  return { manifest, abi, creationCode, runtimeCode, vectors };
}
