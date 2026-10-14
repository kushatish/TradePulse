import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latestQuote } from '../src/services/quotes.js';
const stock = {
  stock_symbol: 'NOVA',
  current_price: '100.00',
  day_high: '110.00',
  day_low: '90.00',
  updated_at: '2026-10-14T12:00:00.000Z',
};
const event = {
  stock: 'NOVA',
  price: 105,
  day_high: 110,
  day_low: 90,
  timestamp: Date.parse('2026-10-14T12:00:01.000Z'),
};
test('new stream events update the displayed quote', () =>
  assert.equal(latestQuote(stock, event).price, 105));
test('a newer authoritative snapshot replaces stale stream data after reconnect', () =>
  assert.equal(
    latestQuote(
      { ...stock, current_price: '120.00', updated_at: '2026-10-14T12:00:02.000Z' },
      event,
    ).price,
    120,
  ));
test('another instrument or malformed quote never overrides the snapshot', () => {
  for (const invalid of [
    { ...event, stock: 'ATLAS' },
    { ...event, price: NaN },
    { ...event, timestamp: 'bad' },
    null,
  ])
    assert.equal(latestQuote(stock, invalid).price, 100);
});
test('quotes are unavailable until the instrument snapshot arrives', () =>
  assert.equal(latestQuote(null, event), null));
