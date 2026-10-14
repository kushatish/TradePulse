// Polling must be able to replace an older stream event after a disconnect.
export function latestQuote(stock, event) {
  if (!stock) return null;
  const valid =
    event &&
    event.stock === stock.stock_symbol &&
    Number.isFinite(event.timestamp) &&
    Number.isFinite(event.price) &&
    event.price > 0 &&
    Number.isFinite(event.day_high) &&
    Number.isFinite(event.day_low);
  const newer = valid && event.timestamp >= Date.parse(stock.updated_at);
  return newer
    ? { price: event.price, high: event.day_high, low: event.day_low }
    : {
        price: Number(stock.current_price),
        high: Number(stock.day_high),
        low: Number(stock.day_low),
      };
}
