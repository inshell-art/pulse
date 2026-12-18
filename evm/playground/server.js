import assert from "node:assert/strict";
import { calculateResponse, coreStatus, currentCore, legacyCore, errorNames, safeErrors } from "./core-api.js";
import { publicAssets as files } from "./public-assets.js";
import { generateKnowledge } from "./generate-knowledge.js";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { Contract, JsonRpcProvider, keccak256 } from "ethers";

function rpcUrl() {
  const direct = process.env.PULSE_RPC_URL ?? process.env.SEPOLIA_RPC_URL;
  if (direct) return direct;
  const envPath = process.env.PULSE_SEPOLIA_ENV_FILE ?? `${homedir()}/.opsec/path/env/sepolia.env`;
  const entries = {};
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.trim().match(/^(?:export\s+)?(PULSE_RPC_URL|SEPOLIA_RPC_URL)=(.*)$/);
    if (match) entries[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, "");
  }
  const value = entries.PULSE_RPC_URL ?? entries.SEPOLIA_RPC_URL;
  assert(value, "Set PULSE_RPC_URL or SEPOLIA_RPC_URL for the local playground");
  return value;
}

function limited(promise, milliseconds = 8000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Sepolia RPC timed out")), milliseconds); })
  ]).finally(() => clearTimeout(timer));
}

function reply(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self'; connect-src 'self' https://cloudflareinsights.com; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'"
  });
  res.end(body);
}

async function readBody(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 16_384) throw new Error("Request is too large");
  }
  return JSON.parse(body);
}

function createGateway({ release, iface }, version, sample) {
  const manifest = JSON.parse(readFileSync(new URL(`../releases/pulse-core-${version}/manifest.json`, import.meta.url), "utf8"));
  assert.equal(release.chainId, 11155111);
  assert.equal(release.runtimeCodeHash, manifest.runtimeCodeHash);
  assert.equal(release.versionId, manifest.versionId);
  const connections = [];
  let verification;
  let retryAfter = 0;
  async function ensureConnections() {
    if (verification) return verification;
    if (connections.length) return;
    if (Date.now() < retryAfter) throw new Error("Sepolia unavailable");
    verification = verifyConnections();
    try { await verification; }
    catch (error) { retryAfter = Date.now() + 5000; throw error; }
    finally { verification = undefined; }
  }
  async function verifyConnections() {
    const configuredRpc = rpcUrl();
    const rpcHosts = [configuredRpc];
    if (new URL(configuredRpc).hostname === "ethereum-sepolia-rpc.publicnode.com") {
      rpcHosts.push("https://sepolia.gateway.tenderly.co");
    }
    for (const url of rpcHosts) {
      const provider = new JsonRpcProvider(url);
      try {
        const network = await limited(provider.getNetwork());
        assert.equal(network.chainId, 11155111n, "The configured RPC is not Sepolia");
        const code = await limited(provider.getCode(release.address));
        assert.notEqual(code, "0x", "Pulse Core is missing at the released address");
        assert.equal(keccak256(code), release.runtimeCodeHash, "Pulse Core runtime hash differs from the release");
        const core = new Contract(release.address, iface, provider);
        assert.equal(await limited(core.version()), release.versionId, "Pulse Core version differs from the release");
        await limited(core.initialize(sample, BigInt(Math.floor(Date.now() / 1000))));
        connections.push({ provider, core });
      } catch {
        provider.destroy();
      }
    }
    assert(connections.length > 0, "No verified Sepolia RPC answered the Pulse Core calculation");
  }
  let activeConnection = 0;
  async function calculate(method, args) {
    await ensureConnections();
    if (!method) return;
    let lastError;
    for (let attempt = 0; attempt < connections.length; attempt++) {
      const index = (activeConnection + attempt) % connections.length;
      try {
        const result = await limited(connections[index].core[method].staticCallResult(...args));
        activeConnection = index;
        return result;
      } catch (error) {
        if (errorNames.has(error?.revert?.name)) throw error;
        lastError = error;
      }
    }
    throw lastError ?? new Error("Sepolia calculation failed");
  }

  return { calculate, close: () => connections.forEach(({ provider }) => provider.destroy()) };
}

async function main() {
  const gateways = new Map([
    [currentCore, createGateway(currentCore, "v2", { initAsk: 1000n, initFloor: 100n, k: 10000n, pts: 100n, premiumCap: 100n, floorCap: 100n })],
    [legacyCore, createGateway(legacyCore, "v1", { k: 600n, genesisPrice: 1000n, genesisFloor: 900n, pts: 1n })]
  ]);
  const calculate = (core, method, args) => gateways.get(core).calculate(method, args);
  const { files: generated } = generateKnowledge();
  let rateWindowStart = Date.now();
  let callCount = 0;
  let activeCalls = 0;
  const callsByAddress = new Map();

  function admitCall(req) {
    const now = Date.now();
    if (now - rateWindowStart >= 60_000) {
      rateWindowStart = now;
      callCount = 0;
      callsByAddress.clear();
    }
    const address = req.socket.remoteAddress ?? "unknown";
    const count = callsByAddress.get(address) ?? 0;
    if (callCount >= 300 || count >= 120 || activeCalls >= 16) return false;
    callCount++;
    activeCalls++;
    callsByAddress.set(address, count + 1);
    return true;
  }

  const server = createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/api/status") {
        if (!admitCall(req)) return reply(res, 429, JSON.stringify({ error: "Too many calculations. Wait a moment and try again." }));
        try { await calculate(currentCore); }
        finally { activeCalls--; }
        return reply(res, 200, JSON.stringify(coreStatus));
      }
      if (req.method === "POST" && req.url === "/api/call") {
        if (req.headers["x-pulse-playground"] !== "1") {
          return reply(res, 403, JSON.stringify({ error: "Use the Pulse site to call this endpoint" }));
        }
        if (!admitCall(req)) return reply(res, 429, JSON.stringify({ error: "Too many calculations. Wait a moment and try again." }));
        try {
          const result = await calculateResponse(await readBody(req), calculate);
          return reply(res, 200, JSON.stringify(result));
        } finally {
          activeCalls--;
        }
      }
      const file = files.get(req.url);
      if (["GET", "HEAD"].includes(req.method) && file) {
        return reply(res, 200, req.method === "HEAD" ? "" : generated.get(file[0]) ?? readFileSync(new URL(file[0], import.meta.url)), file[1]);
      }
      reply(res, 404, JSON.stringify({ error: "Page not found" }));
    } catch (error) {
      const domainName = error?.revert?.name;
      const message = errorNames.has(domainName) ? domainName :
        safeErrors.has(error?.message) ? error.message : "Sepolia calculation failed";
      reply(res, message === "Sepolia calculation failed" && !(error instanceof SyntaxError) ? 503 : 400, JSON.stringify({ error: message }));
    }
  });
  const port = Number(process.env.PORT ?? process.env.PULSE_PLAYGROUND_PORT ?? 4173);
  const host = process.env.PULSE_SITE_HOST ?? "127.0.0.1";
  assert(Number.isInteger(port) && port > 0 && port < 65536, "Invalid site port");
  server.listen(port, host, () => {
    console.log(`Pulse site listening on ${host}:${port}`);
    console.log("Public documents are ready; Sepolia identity is checked when the gateway is requested.");
  });
  server.on("close", () => gateways.forEach(gateway => gateway.close()));
}

main().catch((error) => {
  console.error(`Playground could not start: ${error.message.replace(/https?:\/\/\S+/g, "[RPC URL]")}`);
  process.exitCode = 1;
});
