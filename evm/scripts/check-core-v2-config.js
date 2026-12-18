const MAX_PRICE = (1n << 128n) - 1n;
const MAX_TIME = (1n << 64n) - 1n;
const MAX_WEI = (1n << 256n) - 1n;
const MAX_ORDERING_CHECKS = 100_000;

function integer(profile, field, low, high) {
  const input = profile[field];
  if (typeof input !== "string" || !/^(0|[1-9][0-9]*)$/.test(input) ||
      input.length > high.toString().length) {
    throw new Error(`${field} must be a decimal string in [${low}, ${high}]`);
  }
  const value = BigInt(input);
  if (value < low || value > high) throw new Error(`${field} must be in [${low}, ${high}]`);
  return value;
}

function premiumAt(config, seconds) {
  const target = config.pts * seconds;
  return (config.premiumCap * target) / (config.premiumCap + target);
}

export function repeatSpread(config, wait, premium = premiumAt(config, wait)) {
  let low = 0n;
  let high = config.k / wait + 1n;
  while (low + 1n < high) {
    const spread = (low + high) / 2n;
    if (wait * spread * (spread + premium) <= config.k * premium) low = spread;
    else high = spread;
  }
  return low;
}

// Within a constant-premium interval the feasible spread can only shrink.
export function checkOrdering(config, horizon) {
  let time = 1n;
  let checks = 0;
  while (time < horizon && time < config.k) {
    const premium = premiumAt(config, time);
    const nextPremium = premium + 1n;
    if (nextPremium === config.premiumCap) break;

    const numerator = config.premiumCap * nextPremium;
    const denominator = config.pts * (config.premiumCap - nextPremium);
    const nextTime = (numerator + denominator - 1n) / denominator;
    if (nextTime > horizon || nextTime >= config.k) break;

    if (checks === MAX_ORDERING_CHECKS) {
      throw new Error("Local ordering unverified within the check limit");
    }
    checks++;
    const before = repeatSpread(config, nextTime - 1n, premium);
    const after = repeatSpread(config, nextTime);
    if (after > before) {
      throw new Error(`Local ordering fails at seconds ${nextTime - 1n} → ${nextTime} (${before} → ${after} ticks)`);
    }
    time = nextTime;
  }
  return checks;
}

export function checkConfig(profile) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    throw new Error("Configuration profile must be a JSON object");
  }
  const config = Object.fromEntries(
    ["initAsk", "initFloor", "k", "pts", "premiumCap", "floorCap"]
      .map((field) => [field, integer(profile, field, 1n, MAX_PRICE)]),
  );
  const weiPerTick = integer(profile, "weiPerTick", 1n, MAX_WEI);
  const maxElapsedSeconds = integer(profile, "maxElapsedSeconds", 1n, MAX_TIME);
  const expectedSales = integer(profile, "expectedSales", 1n, MAX_TIME);
  const minPremiumTicks = integer(profile, "minPremiumTicks", 0n, MAX_PRICE);
  const minFloorStepTicks = integer(profile, "minFloorStepTicks", 0n, MAX_PRICE);
  const minRepeatExcessTicks = integer(profile, "minRepeatExcessTicks", 0n, MAX_PRICE);
  const startTimestamp = integer(profile, "startTimestamp", 0n, MAX_TIME);
  const { initAsk, initFloor, floorCap, premiumCap } = config;
  if (initAsk <= initFloor || floorCap > initFloor || floorCap > premiumCap) {
    throw new Error("Require initAsk > initFloor and floorCap ≤ min(initFloor, premiumCap)");
  }
  if (typeof profile.claimLocalOrdering !== "boolean") {
    throw new Error("Declare claimLocalOrdering as true or false");
  }
  if ((minPremiumTicks === 0n || minFloorStepTicks === 0n) &&
      !(typeof profile.allowZeroMoves === "string" && profile.allowZeroMoves.trim())) {
    throw new Error("Document why zero moves are intentional in allowZeroMoves");
  }
  if (startTimestamp + expectedSales * maxElapsedSeconds > MAX_TIME) {
    throw new Error("Insufficient timestamp headroom for the declared sale count and elapsed time");
  }

  const maxAsk = initAsk + expectedSales * (premiumCap - 1n);
  const maxFloor = initFloor + (expectedSales - 1n) * (floorCap - 1n);
  const smallestPremium = premiumAt(config, 1n);
  if (maxAsk > MAX_PRICE || maxAsk * weiPerTick > MAX_WEI) {
    throw new Error("Insufficient ask or wei headroom for the declared sale count");
  }
  if (smallestPremium < minPremiumTicks) {
    throw new Error(`Same-second premium is only ${smallestPremium} ticks`);
  }
  if (minFloorStepTicks > 0n && (expectedSales < 2n || minRepeatExcessTicks === 0n)) {
    throw new Error("A positive floor-step claim requires repeat sales and a positive qualifying excess");
  }
  // At most expectedSales - 2 increases can precede a qualifying sale in this range.
  const maxPriorFloor = expectedSales === 1n ? initFloor : maxFloor - (floorCap - 1n);
  const minFloorStep = (floorCap * minRepeatExcessTicks) / (maxPriorFloor + minRepeatExcessTicks);
  if (minFloorStep < minFloorStepTicks) {
    throw new Error(`Floor-step lower bound is only ${minFloorStep} ticks at the declared excess`);
  }
  if (minFloorStepTicks > 0n && maxPriorFloor + minRepeatExcessTicks > maxAsk) {
    throw new Error("Qualifying repeat price exceeds the declared ask headroom");
  }

  const orderingChecks = profile.claimLocalOrdering ? checkOrdering(config, maxElapsedSeconds) : null;
  return { maxAsk, maxFloor, smallestPremium, minFloorStep, orderingChecks };
}

export const referenceProfile = Object.freeze({
  initAsk: "1000", initFloor: "100", k: "10000", pts: "100", premiumCap: "100", floorCap: "100",
  startTimestamp: "0", weiPerTick: "1", maxElapsedSeconds: "732", expectedSales: "4",
  minPremiumTicks: "50", minFloorStepTicks: "1", minRepeatExcessTicks: "5", claimLocalOrdering: false,
});
