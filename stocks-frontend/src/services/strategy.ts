export type Tick = { timestamp: string; price: number };

// Inputs are chronological. Signals only see completed ticks, execution is one tick later.
export function replay(
  ticks: Tick[],
  feeBps: number,
  windowSize = 5,
  slippageBps = 0,
  contrarian = false,
) {
  if (
    !Number.isInteger(windowSize) ||
    windowSize < 2 ||
    ![feeBps, slippageBps].every((x) => Number.isInteger(x) && x >= 0 && x <= 100)
  )
    throw RangeError('Invalid strategy parameters');
  const prices = ticks.map(({ price }) => {
    if (!Number.isFinite(price) || price < 0.01 || price > 1e9) throw RangeError('Invalid price');
    return Math.round(price * 100);
  });
  function amount(price: number, buy: boolean) {
    const execution = Math.max(
      1,
      Math.round((price * (10000 + (buy ? 1 : -1) * slippageBps)) / 10000),
    );
    return execution + (buy ? 1 : -1) * Math.round((execution * feeBps) / 10000);
  }
  let basis = 0,
    net = 0,
    trades = 0,
    wins = 0,
    peak = 0,
    drawdown = 0,
    sum = 0;
  for (let i = 0; i < prices.length; i++) {
    const price = prices[i];
    if (i >= windowSize) {
      const diff = prices[i - 1] * windowSize - sum;
      const signal = contrarian ? diff < 0 : diff > 0;
      if (basis && (!signal || i === prices.length - 1)) {
        const gain = amount(price, false) - basis;
        net += gain;
        if (gain > 0) wins++;
        basis = 0;
        trades++;
      } else if (!basis && signal && i < prices.length - 1) basis = amount(price, true);
      const equity = net + (basis ? amount(price, false) - basis : 0);
      peak = Math.max(peak, equity);
      drawdown = Math.max(drawdown, peak - equity);
      sum -= prices[i - windowSize];
    }
    sum += price;
  }
  const benchmark =
    prices.length > windowSize + 1
      ? (amount(prices[prices.length - 1], false) - amount(prices[windowSize], true)) / 100
      : null;
  return { profit: net / 100, trades, wins, drawdown: drawdown / 100, benchmark };
}
