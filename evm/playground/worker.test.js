import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Interface } from "ethers";
import { createWorker } from "./worker.js";
function fixture(version) {
  const read = name => readFileSync(new URL(`../releases/pulse-core-v${version}/${name}`, import.meta.url), "utf8");
  return {
    iface: new Interface(JSON.parse(read(version === 2 ? "IPulseCoreV2.abi.json" : "IPulseCore.abi.json"))),
    release: JSON.parse(read("sepolia.json")),
    runtime: read(`PulseCoreV${version}.runtime.hex`).trim(),
    vectors: JSON.parse(read("vectors.json"))
  };
}
const v2 = fixture(2), v1 = fixture(1);
const { config, startTime, histories } = v2.vectors;
const state = { openingAsk: "1000", floorPrice: "100", previousPayment: "0", epochStart: "0" };
const numbers = data => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, BigInt(v)]));
const request = (body, extra = {}) => new Request("https://pulse.inshell.art/api/call", {
  method: "POST", headers: { "X-Pulse-Playground": "1", ...extra }, body: JSON.stringify(body)
});
function transport({ wrongChain = false, wrongCode = false, wrongVersion = false, failPrimary = false, revert = false } = {}) {
  const calls = [];
  return { calls, fetch: async (url, options) => {
    const { method, params } = JSON.parse(options.body); calls.push({ url, method, params });
    if (failPrimary && url.includes("publicnode")) return new Response("unavailable", { status: 503 });
    let result;
    if (method === "eth_chainId") result = wrongChain ? "0x1" : "0xaa36a7";
    else {
      const address = method === "eth_getCode" ? params[0] : params[0].to;
      const target = address === v2.release.address ? v2 : v1;
      const { iface, release, runtime, vectors } = target;
      assert.equal(address, release.address);
      assert.equal(params[1], "latest");
      if (method === "eth_getCode") return Response.json({ result: wrongCode ? "0x00" : runtime });
      assert.equal(method, "eth_call");
      const { name, args } = iface.parseTransaction({ data: params[0].data });
      let values;
      if (name === "version") {
        values = [wrongVersion ? "0x" + "00".repeat(32) : release.versionId];
      } else if (revert) {
        return Response.json({ error: { data: iface.encodeErrorResult("InvalidConfig") } });
      } else if (target === v1) {
        assert.deepEqual(args[0].toObject(), numbers(vectors.configs.base));
        values = name === "initialize" ? [vectors.states.initial] : name === "quote" ? [937n] : [937n, vectors.states.afterTen];
      } else {
        assert.deepEqual(args[0].toObject(), numbers(config));
        if (name === "initialize") {
          assert.equal(args[1], BigInt(startTime));
          values = [state];
        } else {
          const visit = histories[1].find(entry => entry.time === args[2].toString());
          assert.deepEqual(args[1].toObject(), numbers(visit === histories[1][0] ? state : histories[1][0].sale.next));
          const { payment, premium, floorIncrease, next } = visit.sale;
          values = name === "quote" ? [visit.ask] : [payment, premium, floorIncrease, next];
        }
      }
      result = iface.encodeFunctionResult(name, values);
    }
    return Response.json({ result });
  } };
}
test("V2 identity and two consecutive payments use only pinned read-only RPC calls", async () => {
  const rpc = transport(); const worker = createWorker(rpc.fetch);
  const status = await worker.fetch(new Request("https://pulse.inshell.art/api/status"));
  assert.deepEqual(await status.json(), {
    verified: true, network: "Ethereum Sepolia", chainId: 11155111, version: "2.0.0",
    address: v2.release.address, runtimeCodeHash: v2.release.runtimeCodeHash
  });
  const initial = await worker.fetch(request({ function: "initialize", config, startTime }));
  assert.deepEqual(await initial.json(), { state });
  let current = state;
  for (const { time, ask, sale } of histories[1].slice(0, 2)) {
    const args = { config, state: current, timestamp: time };
    const quote = await worker.fetch(request({ function: "quote", ...args }));
    assert.deepEqual(await quote.json(), { ask });
    const response = await worker.fetch(request({ function: "advance", ...args }));
    const result = await response.json();
    assert.deepEqual(result, { ask, premium: sale.premium, floorIncrease: sale.floorIncrease, nextState: sale.next });
    current = result.nextState;
  }
  assert.equal(rpc.calls.filter(c => c.method === "eth_chainId").length, 1);
  assert(rpc.calls.every(c => ["eth_chainId", "eth_getCode", "eth_call"].includes(c.method)));
});
test("old V1 pages retain their response shape with independent code and version checks", async () => {
  const rpc = transport(); const worker = createWorker(rpc.fetch);
  await worker.fetch(new Request("https://pulse.inshell.art/api/status"));
  const { configs, states } = v1.vectors;
  const args = { config: configs.base, startTime: "1000", state: states.initial, timestamp: "1010" };
  const call = async method => (await worker.fetch(request({ function: method, ...args }))).json();
  assert.deepEqual(await call("initialize"), { state: states.initial });
  assert.deepEqual(await call("quote"), { ask: "937" });
  assert.deepEqual(await call("advance"), { ask: "937", nextState: states.afterTen });
  for (const target of [v2, v1]) {
    assert(rpc.calls.some(c => c.method === "eth_getCode" && c.params[0] === target.release.address));
    assert(rpc.calls.some(c => c.method === "eth_call" && c.params[0].to === target.release.address &&
      c.params[0].data === target.iface.encodeFunctionData("version")));
  }
});
test("reject mismatched chain, bytecode and version; fail over on transport failure", async () => {
  for (const option of ["wrongChain", "wrongCode", "wrongVersion"]) {
    const response = await createWorker(transport({ [option]: true }).fetch).fetch(new Request("https://pulse.inshell.art/api/status"));
    assert.equal(response.status, 503); assert.equal((await response.json()).error, "Sepolia calculation failed");
  }
  const rpc = transport({ failPrimary: true });
  assert.equal((await createWorker(rpc.fetch).fetch(new Request("https://pulse.inshell.art/api/status"))).status, 200);
  assert(rpc.calls.some(c => c.url.includes("tenderly")));
});
test("reject invalid inputs, cross-origin requests, oversized bodies and arbitrary methods before RPC", async () => {
  const rpc = transport(); const worker = createWorker(rpc.fetch);
  for (const [req, expected] of [
    [request({ function: "sendTransaction", config }), 400],
    [request({ function: "initialize", config: { ...config, k: "-1" }, startTime: "1000" }), 400],
    [request({ function: "initialize", config: { ...config, ...v1.vectors.configs.base }, startTime }), 400],
    [request({ function: "initialize", config: { ...config, initFloor: 100 }, startTime }), 400],
    [request({ function: "initialize", config, startTime: (2n**64n).toString() }), 400],
    ...Object.keys(config).map(key => [request({
      function: "initialize", config: { ...config, [key]: (2n**128n).toString() }, startTime
    }), 400]),
    ...Object.keys(state).map(key => [request({
      function: "quote", config, state: { ...state, [key]: (2n**(key === "epochStart" ? 64n : 128n)).toString() }, timestamp: "0"
    }), 400]),
    [request({ function: "advance", config, state, timestamp: (2n**64n).toString() }), 400],
    [request({}, { Origin: "https://foreign.example" }), 403],
    [request({}, { "X-Pulse-Playground": "0" }), 403],
    [request({ padding: "x".repeat(16385) }), 400]
  ]) assert.equal((await worker.fetch(req)).status, expected);
  assert.equal(rpc.calls.length, 0);
});
test("surface only approved Core errors and bound repeated API requests", async () => {
  const worker = createWorker(transport({ revert: true }).fetch);
  const body = { function: "initialize", config, startTime: "1000" };
  const response = await worker.fetch(request(body));
  assert.equal(response.status, 400); assert.equal((await response.json()).error, "InvalidConfig");
  for (let i = 1; i < 120; i++) await worker.fetch(request(body));
  assert.equal((await worker.fetch(request(body))).status, 429);
});
test("only public asset paths are served, with security headers", async () => {
  const worker = createWorker();
  const env = { ASSETS: { fetch: async req => new Response(new URL(req.url).pathname) } };
  const page = await worker.fetch(new Request("https://pulse.inshell.art/projects"), env);
  assert.equal(await page.text(), "/projects.html");
  assert.match(page.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
  // Only the documented native CF hosts are allowed; authored collection stays off.
  assert.equal(page.headers.get("Content-Security-Policy"), "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self'; connect-src 'self' https://cloudflareinsights.com; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'");
  assert.equal(page.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal((await worker.fetch(new Request("https://pulse.inshell.art/server.js"), env)).status, 404);
});
