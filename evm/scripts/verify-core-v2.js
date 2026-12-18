import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Contract, JsonRpcProvider } from "ethers";
import { verifyCore, verifyDeploymentReceipt } from "./lib/core-release.js";
import { frozenV2 } from "./lib/core-v2-bundle.js";

function stateValue({ openingAsk, floorPrice, previousPayment, epochStart }) {
  return { openingAsk, floorPrice, previousPayment, epochStart };
}

async function replay(core, vectors) {
  const { config, startTime, histories } = vectors;
  const results = [];
  for (const history of histories) {
    let state = stateValue(await core.initialize(config, startTime));
    assert.deepEqual(state, {
      openingAsk: config.initAsk, floorPrice: config.initFloor, previousPayment: 0n, epochStart: startTime,
    });
    const payments = [];
    for (const { time, budget, ask, sale } of history) {
      assert.equal(await core.quote(config, state, time), ask);
      assert.equal(ask <= budget, sale !== null);
      if (!sale) continue;
      const [payment, premium, floorIncrease, next] = await core.advance(config, state, time);
      assert.equal(payment, ask);
      state = stateValue(next);
      assert.deepEqual({ payment, premium, floorIncrease, next: state }, sale);
      payments.push(payment);
    }
    results.push({ payments, finalFloor: state.floorPrice, gross: payments.reduce((sum, price) => sum + price, 0n) });
  }
  assert.deepEqual(results, [
    { payments: [532n, 126n, 141n], finalFloor: 124n, gross: 799n },
    { payments: [532n, 226n], finalFloor: 155n, gross: 758n },
  ]);
  return results;
}

async function deployOnAnvil(provider, frozen) {
  const client = await provider.send("web3_clientVersion", []);
  assert.match(client, /anvil/i);
  const signer = await provider.getSigner(0);
  const tx = await signer.sendTransaction({ chainId: 31337, data: frozen.creationCode });
  const receipt = await tx.wait(1, 30000);
  assert(receipt?.contractAddress, "Missing Anvil deployment");
  return { chainId: 31337, address: receipt.contractAddress, deployment: { transactionHash: tx.hash } };
}

async function main() {
  const mode = process.argv[2];
  assert(["anvil", "sepolia"].includes(mode), "Choose anvil or sepolia");
  const local = mode === "anvil";
  const chainId = local ? 31337 : 11155111;
  const url = local ? process.env.PULSE_ANVIL_RPC_URL ?? "http://127.0.0.1:8545" : process.env.PULSE_RPC_URL;
  assert(url, "Set PULSE_RPC_URL to a Sepolia RPC");
  if (local) assert(["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname), "Local Anvil only");
  const frozen = frozenV2();
  const provider = new JsonRpcProvider(url);
  try {
    assert.equal((await provider.getNetwork()).chainId, BigInt(chainId), "Wrong chain");
    const record = local ? await deployOnAnvil(provider, frozen) :
      JSON.parse(readFileSync(new URL("../releases/pulse-core-v2/sepolia.json", import.meta.url), "utf8"));
    assert.equal(record.chainId, chainId);
    const identity = await verifyCore(provider, record.address, chainId, frozen);
    const deployment = await verifyDeploymentReceipt(provider, identity.address, record.deployment.transactionHash, frozen);
    if (!local) {
      assert.equal(record.runtimeCodeHash, identity.runtimeCodeHash);
      assert.equal(record.creationCodeHash, frozen.manifest.creationCodeHash);
      assert.equal(record.versionId, identity.versionId);
      assert.deepEqual(deployment, record.deployment);
      const finalized = await provider.getBlock("finalized");
      assert(finalized && finalized.number >= deployment.blockNumber, "Deployment awaiting finality");
    }
    const core = new Contract(identity.address, frozen.abi, provider);
    const histories = await replay(core, frozen.vectors);
    console.log(JSON.stringify({ status: "passed", ...identity, deployment, histories },
      (_, value) => typeof value === "bigint" ? value.toString() : value, 2));
  } finally {
    provider.destroy();
  }
}

main().catch((error) => {
  console.error(error.code === "ERR_ASSERTION" ? error.message : `V2 verification failed (${error.code ?? error.name})`);
  process.exitCode = 1;
});
