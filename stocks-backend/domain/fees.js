// Lock the rate at order admission. Per-share rounding makes splitting fills cost neutral.
function rate() {
  const raw = process.env.PAPER_FEE_BPS ?? '0';
  if (!/^([0-9]|[1-9][0-9]|100)$/.test(raw))
    throw Error('PAPER_FEE_BPS must be an integer from 0 through 100');
  return Number(raw);
}
function fee(price, bps) {
  return Number((BigInt(price) * BigInt(bps) + 5000n) / 10000n);
}
module.exports = { rate, fee };
