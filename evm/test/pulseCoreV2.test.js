import { writeFileSync } from "node:fs";
import { expect } from "chai";
import hre from "hardhat";
import { buildEvidence } from "../scripts/lib/build-evidence.js";
import { checkConfig, checkOrdering, referenceProfile, repeatSpread } from "../scripts/check-core-v2-config.js";
import * as model from "./helpers/pulseCoreV2Model.js";
import { setNextBlockTimestamp } from "./helpers/time.js";

const { referenceConfig: config, MAX_PRICE, MAX_TIME } = model;
const SEED = 0x50554c53;

function stateValue({ openingAsk, floorPrice, previousPayment, epochStart }) {
  return { openingAsk, floorPrice, previousPayment, epochStart };
}

function randomNumbers(seed) {
  let x = seed;
  return (limit) => {
    let value = 0n;
    for (let word = 0; word < 4; word++) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      value = (value << 32n) + BigInt(x >>> 0);
    }
    return value % limit;
  };
}

describe("Pulse Core V2 precision gate", function () {
  let connection;
  let ethers;
  let core;
  let parityChecks = 0;

  before(async function () {
    connection = await hre.network.connect();
    ethers = connection.ethers;
    core = await ethers.deployContract("PulseCoreV2");
    await core.waitForDeployment();
  });

  after(async function () {
    if (!process.env.PULSE_V2_TEST_RECEIPT) return;
    const runtime = await ethers.provider.getCode(await core.getAddress());
    const build = await buildEvidence("PulseCoreV2");
    expect(runtime).to.equal(build.artifact.deployedBytecode);
    expect(build.artifact.abi).to.deep.equal((await hre.artifacts.readArtifact("IPulseCoreV2")).abi);
    writeFileSync(process.env.PULSE_V2_TEST_RECEIPT, JSON.stringify({
      build,
      tests: this.test.parent.tests.filter((test) => test.state === "passed").map((test) => test.title),
      parityChecks,
      seed: `0x${SEED.toString(16)}`,
      runtimeKeccak256: ethers.keccak256(runtime),
    }), { flag: "wx" });
  });

  async function compareAdvance(inputs, state, time) {
    const expectedQuote = model.quote(inputs, state, time);
    const actualQuote = await core.quote(inputs, state, time);
    expect(actualQuote).to.equal(expectedQuote);
    expect(await core.quote(inputs, state, state.epochStart)).to.equal(state.openingAsk);
    expect(actualQuote).to.be.at.least(state.floorPrice).and.at.most(state.openingAsk);
    parityChecks++;

    let expected;
    try {
      expected = model.advance(inputs, state, time);
    } catch (error) {
      expect(error.message).to.equal("NextAskOutOfRange");
      await expect(core.advance(inputs, state, time)).to.be.revertedWithCustomError(core, error.message);
      return null;
    }
    const actual = await core.advance(inputs, state, time);
    expect({
      payment: actual.payment,
      premium: actual.premium,
      floorIncrease: actual.floorIncrease,
      next: stateValue(actual.next),
    }).to.deep.equal(expected);
    const { payment, premium, floorIncrease, next } = expected;
    expect(premium).to.be.lessThan(inputs.premiumCap);
    expect(floorIncrease).to.be.lessThan(inputs.floorCap);
    expect(next.floorPrice).to.be.at.least(state.floorPrice).and.at.most(payment);
    if (state.previousPayment === 0n) expect(floorIncrease).to.equal(0n);
    else expect(next.floorPrice).to.be.at.most(state.previousPayment);
    if (time < MAX_TIME) expect(await core.quote(inputs, state, time + 1n)).to.be.at.most(payment);
    return next;
  }

  it("enforces input, state and timestamp bounds", async function () {
    expect(await core.version()).to.equal(ethers.id("pulse-core/2.0.0"));
    const initial = model.initialize(config, 3n);
    expect(stateValue(await core.initialize(config, 3n))).to.deep.equal(initial);
    for (const [field, bad] of [
      ["initFloor", 0n], ["initAsk", config.initFloor], ["k", 0n], ["pts", 0n],
      ["floorCap", 0n], ["floorCap", config.initFloor + 1n], ["premiumCap", config.floorCap - 1n],
    ]) {
      const altered = { ...config, [field]: bad };
      expect(() => model.initialize(altered, 3n)).to.throw("InvalidConfig");
      await expect(core.initialize(altered, 3n)).to.be.revertedWithCustomError(core, "InvalidConfig");
      await expect(core.quote(altered, initial, 3n)).to.be.revertedWithCustomError(core, "InvalidConfig");
      await expect(core.advance(altered, initial, 3n)).to.be.revertedWithCustomError(core, "InvalidConfig");
    }
    for (const bad of [
      { ...initial, floorPrice: 99n }, { ...initial, openingAsk: 99n },
      { ...initial, openingAsk: 999n }, { ...initial, previousPayment: 99n },
      { ...initial, previousPayment: 1001n }, { ...initial, previousPayment: 900n },
    ]) {
      expect(() => model.quote(config, bad, 3n)).to.throw("InvalidState");
      await expect(core.quote(config, bad, 3n)).to.be.revertedWithCustomError(core, "InvalidState");
      await expect(core.advance(config, bad, 3n)).to.be.revertedWithCustomError(core, "InvalidState");
    }
    expect(() => model.quote(config, initial, 2n)).to.throw("TimestampBeforeEpoch");
    await expect(core.quote(config, initial, 2n))
      .to.be.revertedWithCustomError(core, "TimestampBeforeEpoch").withArgs(2n, 3n);
    await expect(core.advance(config, initial, 2n))
      .to.be.revertedWithCustomError(core, "TimestampBeforeEpoch").withArgs(2n, 3n);
    for (const [inputs, t] of [
      [{ ...config, initAsk: MAX_PRICE + 1n }, 0n],
      [{ ...config, pts: -1n }, 0n], [config, MAX_TIME + 1n], [config, -1n],
    ]) {
      expect(() => core.interface.encodeFunctionData("initialize", [inputs, t])).to.throw();
    }
    expect(() => core.interface.encodeFunctionData("quote", [
      config, { ...initial, previousPayment: MAX_PRICE + 1n }, 3n,
    ])).to.throw();
  });

  it("matches integer transitions at same-second, idle and width boundaries", async function () {
    let state = model.initialize(config, 0n);
    state = await compareAdvance(config, state, 0n);
    expect(state).to.deep.equal({ openingAsk: 1050n, floorPrice: 100n, previousPayment: 1000n, epochStart: 0n });
    state = await compareAdvance(config, state, 0n);
    expect(state.floorPrice).to.equal(190n);
    state = await compareAdvance(config, state, MAX_TIME);
    expect(state.previousPayment).to.equal(190n);
    expect(state.openingAsk).to.equal(289n);
    await compareAdvance(config, state, MAX_TIME);

    const coarse = { initAsk: 2n, initFloor: 1n, k: 1n, pts: 1n, premiumCap: 1n, floorCap: 1n };
    const plateau = await compareAdvance(coarse, model.initialize(coarse, 0n), 1n);
    expect(plateau).to.deep.equal({ openingAsk: 1n, floorPrice: 1n, previousPayment: 1n, epochStart: 1n });
    expect(await compareAdvance(coarse, plateau, 1n)).to.deep.equal(plateau);

    const wide = { initAsk: MAX_PRICE, initFloor: 1n, k: MAX_PRICE, pts: MAX_PRICE,
      premiumCap: MAX_PRICE, floorCap: 1n };
    const initial = model.initialize(wide, 0n);
    expect(stateValue(await core.initialize(wide, MAX_TIME))).to.deep.equal(model.initialize(wide, MAX_TIME));
    await expect(core.advance(wide, initial, 0n))
      .to.be.revertedWithCustomError(core, "NextAskOutOfRange").withArgs(MAX_PRICE + MAX_PRICE / 2n);
    await compareAdvance(wide, initial, 0n);
    await compareAdvance(wide, initial, MAX_TIME);

    // Exercise a product near 2^256 in the floor calculation.
    const wideFloor = { ...wide, initFloor: MAX_PRICE / 2n, pts: 1n, premiumCap: MAX_PRICE / 2n,
      floorCap: MAX_PRICE / 2n };
    const prior = { openingAsk: MAX_PRICE - 1n, floorPrice: wideFloor.initFloor,
      previousPayment: MAX_PRICE - 1n, epochStart: 1n };
    expect(await compareAdvance(wideFloor, prior, 1n)).to.deep.equal(model.advance(wideFloor, prior, 1n).next);
    // Long-idle premium uses a mathematical numerator wider than 256 bits and still fits as an ask.
    const widePremium = { ...wide, k: 1n };
    const idle = await compareAdvance(widePremium, model.initialize(widePremium, 0n), MAX_TIME);
    expect(idle.openingAsk).to.be.lessThan(MAX_PRICE);

    const threshold = { ...config, initFloor: 10n, k: 1n, floorCap: 3n };
    for (const [payment, step] of [[14n, 0n], [15n, 1n]]) {
      const previous = { openingAsk: payment, floorPrice: 10n, previousPayment: payment, epochStart: 3n };
      const next = await compareAdvance(threshold, previous, 3n);
      expect(next.floorPrice).to.equal(10n + step);
    }
  });

  it("matches an independent model across seeded trajectories and the wide domain", async function () {
    const random = randomNumbers(SEED);
    for (let scenario = 0; scenario < 24; scenario++) {
      const floor = random(10000n) + 1n;
      const floorCap = random(floor) + 1n;
      const inputs = {
        initAsk: floor + random(50000n) + 1n, initFloor: floor, k: random(1000000n) + 1n,
        pts: random(10000n) + 1n, premiumCap: floorCap + random(10000n), floorCap,
      };
      let state = model.initialize(inputs, random(1000000n));
      for (let visit = 0; visit < 12; visit++) {
        const t = state.epochStart + (visit % 4 === 0 ? 0n : random(10000n));
        state = await compareAdvance(inputs, state, t);
        expect(state).to.not.equal(null);
      }
    }
    for (let sample = 0; sample < 160; sample++) {
      const floor = random(MAX_PRICE - 1n) + 1n;
      const floorCap = random(floor) + 1n;
      const inputs = {
        initAsk: floor + random(MAX_PRICE - floor) + 1n, initFloor: floor, k: random(MAX_PRICE) + 1n,
        pts: random(MAX_PRICE) + 1n, premiumCap: floorCap + random(MAX_PRICE - floorCap + 1n), floorCap,
      };
      const initial = model.initialize(inputs, 0n);
      const time = sample % 2 === 0 ? random(MAX_TIME + 1n) : random(10n);
      const next = await compareAdvance(inputs, initial, time);
      if (next) await compareAdvance(inputs, next, time + random(MAX_TIME - time + 1n));
    }
  });

  async function newConsumer(treasury) {
    const start = BigInt((await ethers.provider.getBlock("latest")).timestamp) + 100n;
    const consumer = await ethers.deployContract("PulseV2ConsumerHarness", [core, treasury, config, start]);
    await consumer.waitForDeployment();
    return { consumer, start };
  }

  async function balance(address) {
    return BigInt(await ethers.provider.send("eth_getBalance", [address, "latest"]));
  }

  it("replays both four-visit examples and the one-tick acceptance fork", async function () {
    const [, treasury] = await ethers.getSigners();
    for (const second of [150n, 225n, 226n, 227n, 250n]) {
      const { consumer, start } = await newConsumer(treasury.address);
      let reference = model.initialize(config, start);
      const startingBalance = await balance(treasury.address);
      const accepted = [];
      const quotes = [];
      for (const [visit, budget] of [[12n, 600n], [72n, second], [372n, 150n], [732n, 150n]]) {
        const time = start + visit;
        const payment = model.quote(config, reference, time);
        expect(await core.quote(config, reference, time)).to.equal(payment);
        quotes.push(payment);
        await setNextBlockTimestamp(ethers.provider, time);
        const sale = consumer.buy(budget, { value: budget, gasLimit: 500000 });
        if (payment > budget) {
          await expect(sale).to.be.revertedWithCustomError(consumer, "AskAboveLimit");
        } else {
          accepted.push(payment);
          await expect(sale).to.emit(consumer, "Sale").withArgs(accepted.length, payment);
          reference = model.advance(config, reference, time).next;
        }
        expect(await consumer.sales()).to.equal(accepted.length);
        expect(stateValue(await consumer.state())).to.deep.equal(reference);
      }
      const stronger = second >= 226n;
      expect(quotes).to.deep.equal(stronger ? [532n, 226n, 182n, 168n] : [532n, 226n, 126n, 141n]);
      expect(accepted).to.deep.equal(stronger ? [532n, 226n] : [532n, 126n, 141n]);
      expect(reference.floorPrice).to.equal(stronger ? 155n : 124n);
      expect(await balance(treasury.address) - startingBalance).to.equal(stronger ? 758n : 799n);
      expect(await balance(await consumer.getAddress())).to.equal(0n);
    }
  });

  it("settles quote ± one tick exactly and rolls back failed settlement", async function () {
    const [, treasury] = await ethers.getSigners();
    const rejectTreasury = await ethers.deployContract("RejectEtherReceiver");
    const rejectRefund = await ethers.deployContract("PulseV2RejectRefundHarness");
    for (const [limit, funds, error] of [
      [531n, 532n, "AskAboveLimit"], [532n, 531n, "InsufficientPayment"],
      [532n, 532n, null], [533n, 533n, null],
      [532n, 532n, "TreasuryTransferFailed"], [533n, 533n, "RefundFailed"],
    ]) {
      const recipient = error === "TreasuryTransferFailed" ? await rejectTreasury.getAddress() : treasury.address;
      const { consumer, start } = await newConsumer(recipient);
      const initial = model.initialize(config, start);
      const time = start + 12n;
      const startingBalance = await balance(recipient);
      await setNextBlockTimestamp(ethers.provider, time);
      const txOptions = { value: funds, gasLimit: 500000 };
      const sale = error === "RefundFailed"
        ? rejectRefund.buy(consumer, limit, txOptions)
        : consumer.buy(limit, txOptions);
      if (error) {
        await expect(sale).to.be.revertedWithCustomError(consumer, error);
        expect(await consumer.sales()).to.equal(0n);
        expect(stateValue(await consumer.state())).to.deep.equal(initial);
        expect(await balance(recipient)).to.equal(startingBalance);
      } else {
        await expect(sale).to.emit(consumer, "Sale").withArgs(1n, 532n);
        expect(await consumer.sales()).to.equal(1n);
        expect(stateValue(await consumer.state())).to.deep.equal(model.advance(config, initial, time).next);
        expect(await balance(recipient) - startingBalance).to.equal(532n);
      }
      expect(await balance(await consumer.getAddress())).to.equal(0n);
    }
  });

  it("checks declared units, movement, headroom and any ordering claim", function () {
    expect(checkConfig(referenceProfile)).to.deep.equal({
      maxAsk: 1396n, maxFloor: 397n, smallestPremium: 50n, minFloorStep: 1n, orderingChecks: null,
    });
    for (const [altered, message] of [
      [{ weiPerTick: 1 }, "weiPerTick must be a decimal string"],
      [{ maxElapsedSeconds: "0" }, "maxElapsedSeconds must be in"],
      [{ startTimestamp: MAX_TIME.toString() }, "Insufficient timestamp headroom"],
      [{ initAsk: MAX_PRICE.toString() }, "Insufficient ask or wei headroom"],
      [{ weiPerTick: ((1n << 256n) - 1n).toString() }, "Insufficient ask or wei headroom"],
      [{ pts: "1" }, "Same-second premium is only 0 ticks"],
      [{ minRepeatExcessTicks: "1" }, "Floor-step lower bound is only 0 ticks"],
      [{ minFloorStepTicks: "0" }, "Document why zero moves are intentional"],
      [{ minRepeatExcessTicks: "0" }, "requires repeat sales"],
    ]) {
      expect(() => checkConfig({ ...referenceProfile, ...altered })).to.throw(message);
    }
    expect(checkConfig({
      ...referenceProfile, pts: "1", minPremiumTicks: "0", minFloorStepTicks: "0",
      allowZeroMoves: "Coarse test unit intentionally permits plateaus",
    }).smallestPremium).to.equal(0n);
    const reversing = { ...config, k: 1000000n, premiumCap: 1000n, pts: 10n };
    expect(repeatSpread(reversing, 1n)).to.equal(2995n);
    expect(repeatSpread(reversing, 2n)).to.equal(3072n);
    expect(() => checkOrdering(reversing, 2n)).to.throw("Local ordering fails at seconds 1 → 2");
    expect(checkConfig({ ...referenceProfile, claimLocalOrdering: true }).orderingChecks).to.be.above(0);

    // Verify that inspecting only premium changes gives the same verdict as every adjacent second.
    const random = randomNumbers(SEED);
    for (let run = 0; run < 100; run++) {
      const profile = { k: random(100n) + 1n, pts: random(20n) + 1n, premiumCap: random(40n) + 1n };
      const horizon = 100n;
      let previous = repeatSpread(profile, 1n);
      let ordered = true;
      for (let time = 2n; time <= horizon; time++) {
        const current = repeatSpread(profile, time);
        if (current > previous) ordered = false;
        previous = current;
      }
      if (ordered) expect(checkOrdering(profile, horizon)).to.be.at.least(0);
      else expect(() => checkOrdering(profile, horizon)).to.throw("Local ordering fails");
    }
  });
});
