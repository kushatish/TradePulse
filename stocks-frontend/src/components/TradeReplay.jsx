import { replay } from '../services/strategy.ts';
import { useState } from 'react';
import { inr } from '../services/api';
import StockChart from './StockChart';

function candles(data, interval) {
  const bars = new Map();
  for (const { timestamp, price } of data) {
    const minute = Math.floor(Date.parse(timestamp) / interval) * interval;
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
  const [minutes, setMinutes] = useState(1),
    [fee, setFee] = useState(5);
  const bars = candles(points, minutes * 60000);
  const result = replay(points, fee);
  const min = Math.min(...bars.map((b) => b.low));
  const max = Math.max(...bars.map((b) => b.high));
  const y = (p) => (max === min ? 125 : 230 - (210 * (p - min)) / (max - min));
  const width = 600 / bars.length;
  const last = points.at(-1);
  return (
    <div>
      <div className="flex flex-wrap justify-between my-3 text-sm">
        <button type="button" className="text-blue-600" onClick={() => setOhlc(!ohlc)}>
          {ohlc ? 'Show line' : 'Show candles'}
        </button>
        <span>
          {new Date(last.timestamp).toLocaleTimeString()} · {inr(last.price)}
        </span>
      </div>
      <div className="flex gap-2 my-3">
        {[1, 5, 15, 60, 1440].map((n) => (
          <button
            key={n}
            className={minutes === n && ohlc ? 'tag bg-blue-100' : 'tag'}
            aria-pressed={minutes === n && ohlc}
            onClick={() => {
              setMinutes(n);
              setOhlc(true);
            }}
          >
            {n === 1440 ? '1D' : n === 60 ? '1h' : n + 'm'}
          </button>
        ))}
      </div>
      <details className="my-3 text-sm">
        <summary>Backtest · 5-trade moving average</summary>
        <p className="muted">
          Buy one share on the next trade after a close above the average. Exit below or at the
          average, or at the end. Uses displayed executions only. No slippage model.
        </p>
        <label>
          Simulated brokerage per side{' '}
          <select value={fee} onChange={(e) => setFee(Number(e.target.value))}>
            {[0, 5, 10, 20].map((f) => (
              <option value={f} key={f}>
                {f} bps
              </option>
            ))}
          </select>
        </label>
        <p>
          {result.trades} round trips · net {inr(result.profit)}
        </p>
      </details>
      {ohlc ? (
        <svg
          viewBox="0 0 720 260"
          role="img"
          aria-label={minutes + ' minute open high low close prices'}
        >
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
