export type Tick = { timestamp: string; price: number };
export function replay(ticks: Tick[], feeBps: number) {
  // Decide at close, execute on next tick. Start and finish flat.
  let held = false,
    basis = 0,
    profit = 0,
    trades = 0;
  for (let i = 5; i < ticks.length; i++) {
    const signal = ticks[i - 1].price > ticks.slice(i - 5, i).reduce((a, b) => a + b.price, 0) / 5;
    const p = ticks[i].price;
    if (held && (!signal || i === ticks.length - 1)) {
      profit += p * (1 - feeBps / 10000) - basis;
      held = false;
      trades++;
    } else if (!held && signal && i < ticks.length - 1) {
      basis = p * (1 + feeBps / 10000);
      held = true;
    }
  }
  return { profit: Math.round(profit * 100) / 100, trades };
}
