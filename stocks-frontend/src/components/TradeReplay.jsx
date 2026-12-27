import { useState } from 'react';
import { inr } from '../services/api';
import StockChart from './StockChart';

function candles(data) {
  const bars = new Map();
  for (const { timestamp, price } of data) {
    const minute = Math.floor(Date.parse(timestamp) / 60000) * 60000;
    const bar = bars.get(minute) ?? { minute, open: price, high: price, low: price };
    bar.high = Math.max(bar.high, price);
    bar.low = Math.min(bar.low, price);
    bar.close = price;
    bars.set(minute, bar);
  }
  return [...bars.values()];
}
export default function TradeReplay({ data }) {
  const [position, setPosition] = useState(null);
  const [ohlc, setOhlc] = useState(false);
  const points = position ? position.snapshot.slice(0, position.index) : data;
  const bars = candles(points);
  const min = Math.min(...bars.map((b) => b.low));
  const max = Math.max(...bars.map((b) => b.high));
  const y = (p) => (max === min ? 125 : 230 - (210 * (p - min)) / (max - min));
  const width = 600 / bars.length;
  const last = points.at(-1);
  return (
    <div>
      <div className="flex flex-wrap justify-between my-3 text-sm">
        <button type="button" className="text-blue-600" onClick={() => setOhlc(!ohlc)}>
          {ohlc ? 'Show line' : 'Show 1-minute candles'}
        </button>
        <span>
          {new Date(last.timestamp).toLocaleTimeString()} · {inr(last.price)}
        </span>
      </div>
      {ohlc ? (
        <svg viewBox="0 0 720 260" role="img" aria-label="One-minute open high low close prices">
          {[max, ...(max === min ? [] : [min])].map((p) => (
            <text key={p} x="612" y={y(p) + 5} fill="currentColor" fontSize="12">
              {inr(p)}
            </text>
          ))}
          {bars.map((b, i) => {
            const x = width * (i + 0.5);
            return (
              <g key={b.minute} fill={b.close >= b.open ? '#059669' : '#e11d48'}>
                <title>
                  {new Date(b.minute).toLocaleTimeString()} · Open {inr(b.open)} · High{' '}
                  {inr(b.high)} · Low {inr(b.low)} · Close {inr(b.close)}
                </title>
                <path
                  stroke={b.close >= b.open ? '#059669' : '#e11d48'}
                  d={`M${x} ${y(b.low)}V${y(b.high)}`}
                />
                <rect
                  x={x - Math.min(12, width * 0.35)}
                  width={Math.min(24, width * 0.7)}
                  y={y(Math.max(b.open, b.close))}
                  height={Math.max(2, Math.abs(y(b.open) - y(b.close)))}
                />
              </g>
            );
          })}
        </svg>
      ) : (
        <StockChart chartData={points} />
      )}
      <div className="flex gap-3 text-xs items-center">
        <span>
          Replay {points.length}/{position?.snapshot.length ?? data.length}
        </span>
        <input
          className="flex-1 min-w-0"
          aria-label="Historical execution"
          type="range"
          min={1}
          max={position?.snapshot.length ?? data.length}
          value={points.length}
          onChange={(e) =>
            setPosition({ snapshot: position?.snapshot ?? data, index: Number(e.target.value) })
          }
        />
        <button className="text-blue-600" onClick={() => setPosition(null)}>
          {position ? 'Resume live' : 'Live'}
        </button>
      </div>
    </div>
  );
}
