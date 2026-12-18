export const MAX_PRICE = (1n << 128n) - 1n;
export const MAX_TIME = (1n << 64n) - 1n;

export const referenceConfig = Object.freeze({
  initAsk: 1000n, initFloor: 100n, k: 10000n, pts: 100n, premiumCap: 100n, floorCap: 100n,
});

export function initialize(config, epochStart) {
  const { initAsk, initFloor, k, pts, premiumCap, floorCap } = config;
  const inputs = Object.values(config);
  if (inputs.some((value) => value <= 0n || value > MAX_PRICE) ||
      initAsk <= initFloor || floorCap > initFloor || floorCap > premiumCap) {
    throw new Error("InvalidConfig");
  }
  return { openingAsk: initAsk, floorPrice: initFloor, previousPayment: 0n, epochStart };
}

export function quote(config, state, timestamp) {
  const initial = initialize(config, state.epochStart);
  const { openingAsk, floorPrice, previousPayment, epochStart } = state;
  const first = previousPayment === 0n;
  const validFirst = openingAsk === initial.openingAsk && floorPrice === initial.floorPrice;
  const validLater = floorPrice >= initial.floorPrice && previousPayment >= floorPrice &&
    openingAsk >= previousPayment && openingAsk - previousPayment < config.premiumCap;
  if (!(first ? validFirst : validLater)) throw new Error("InvalidState");
  if (timestamp < epochStart) throw new Error("TimestampBeforeEpoch");

  const spread = openingAsk - floorPrice;
  return floorPrice + (config.k * spread) / (config.k + (timestamp - epochStart) * spread);
}

export function advance(config, state, timestamp) {
  const payment = quote(config, state, timestamp);
  const { pts, premiumCap, floorCap } = config;
  const wait = timestamp === state.epochStart ? 1n : timestamp - state.epochStart;
  const target = pts * wait;
  const premium = (premiumCap * target) / (premiumCap + target);
  const lower = payment < state.previousPayment ? payment : state.previousPayment;
  const floorIncrease = lower === 0n ? 0n : (floorCap * (lower - state.floorPrice)) / lower;
  const openingAsk = payment + premium;
  if (openingAsk > MAX_PRICE) throw new Error("NextAskOutOfRange");
  return {
    payment, premium, floorIncrease,
    next: {
      openingAsk,
      floorPrice: state.floorPrice + floorIncrease,
      previousPayment: payment,
      epochStart: timestamp,
    },
  };
}
