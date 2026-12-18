import { Interface } from "ethers";
import releaseV2 from "../releases/pulse-core-v2/sepolia.json" with { type: "json" };
import abiV2 from "../releases/pulse-core-v2/IPulseCoreV2.abi.json" with { type: "json" };
import releaseV1 from "../releases/pulse-core-v1/sepolia.json" with { type: "json" };
import abiV1 from "../releases/pulse-core-v1/IPulseCore.abi.json" with { type: "json" };

export const currentCore = { release: releaseV2, iface: new Interface(abiV2) };
export const legacyCore = { release: releaseV1, iface: new Interface(abiV1) };
export const coreStatus = {
  network: releaseV2.network, chainId: releaseV2.chainId, address: releaseV2.address,
  runtimeCodeHash: releaseV2.runtimeCodeHash, version: releaseV2.semanticsVersion, verified: true
};
export const errorNames = new Set([...abiV2, ...abiV1].filter(entry => entry.type === "error").map(entry => entry.name));
export const safeErrors = new Set([
  "Invalid unsigned integer input", "Input exceeds its ABI width", "Missing curve settings",
  "Mixed Core settings", "Missing curve state", "Request is too large", "Unknown calculation", ...errorNames
]);

function uint(value, bits) {
  if (typeof value !== "string" || !/^\d{1,78}$/.test(value)) throw new Error("Invalid unsigned integer input");
  const parsed = BigInt(value);
  if (parsed >= 1n << BigInt(bits)) throw new Error("Input exceeds its ABI width");
  return parsed;
}

// Both frozen ABIs use flat tuples of unsigned integers. Accept only their
// declared fields and widths, never a caller-supplied ABI or target address.
function tuple(value, param) {
  return Object.fromEntries(param.components.map(({ name, type }) => [name, uint(value[name], type.slice(4))]));
}

function wireState(value) {
  return Object.fromEntries(Object.entries(value.toObject()).map(([name, number]) => [name, number.toString()]));
}

export async function calculateResponse(body, calculate) {
  const method = body?.function;
  if (!["initialize", "quote", "advance"].includes(method)) throw new Error("Unknown calculation");
  const config = body.config;
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("Missing curve settings");
  // Previously opened V1 pages still use the original genesis fields.
  const legacy = "genesisPrice" in config || "genesisFloor" in config;
  if (legacy && ["initAsk", "initFloor", "premiumCap", "floorCap"].some(key => key in config)) {
    throw new Error("Mixed Core settings");
  }
  const core = legacy ? legacyCore : currentCore;
  const [settingsType, stateType] = core.iface.getFunction("quote").inputs;
  const curve = tuple(config, settingsType);
  if (method === "initialize") {
    const [initial] = await calculate(core, method, [curve, uint(body.startTime, 64)]);
    return { state: wireState(initial) };
  }
  if (!body.state || typeof body.state !== "object" || Array.isArray(body.state)) throw new Error("Missing curve state");
  const result = await calculate(core, method, [curve, tuple(body.state, stateType), uint(body.timestamp, 64)]);
  const ask = result[0].toString();
  if (method === "quote") return { ask };
  if (legacy) return { ask, nextState: wireState(result[1]) };
  return {
    ask, premium: result[1].toString(), floorIncrease: result[2].toString(), nextState: wireState(result[3])
  };
}
