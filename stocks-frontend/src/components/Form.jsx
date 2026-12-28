import useResource from '../hooks/useResource';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getSession, inr } from '../services/api';
export default function Form({ stockSymbol, currentPrice, onPlaced }) {
  const [side, setSide] = useState('buy');
  const [mode, setMode] = useState(getSession()?.guest ? 'market' : 'limit');
  const [quantity, setQuantity] = useState('1');
  const [tif, setTif] = useState(getSession()?.guest ? 'IOC' : 'GTC');
  const [stop, setStop] = useState('');
  const [trail, setTrail] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const attempt = useRef(null);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    const body = {
      stock_symbol: stockSymbol,
      quantity: Number(quantity),
      order_type: side,
      order_mode: mode,
      time_in_force: tif,
      trail_percent: side === 'sell' && mode === 'limit' && trail ? Number(trail) : null,
      stop_price: side === 'sell' && mode === 'limit' && stop ? Number(stop) : null,
      price: mode === 'limit' ? Number(price || currentPrice) : null,
    };
    if (
      !window.confirm(
        'Review ' +
          side +
          ' · ' +
          quantity +
          ' ' +
          stockSymbol +
          ' · ' +
          tif +
          ' · ' +
          (mode === 'market' ? 'protected market' : 'limit ' + inr(body.price)) +
          ' · estimated ' +
          inr(estimated) +
          ' before fees. Actual fills depend on available depth.',
      )
    ) {
      setBusy(false);
      return;
    }
    const signature = JSON.stringify(body);
    if (attempt.current?.signature !== signature)
      attempt.current = { signature, key: crypto.randomUUID() };
    try {
      const { order } = await api('/order/place-order', {
        method: 'POST',
        body,
        key: attempt.current.key,
      });
      attempt.current = null;
      setSuccess('Order accepted. Track its fills in your workspace.');
      onPlaced?.();
      for (let i = 0; i < 6; i++) {
        await new Promise((resolve) => setTimeout(resolve, 750));
        const page = await api('/order/all?limit=20').catch(() => null);
        const row = page?.data?.find((o) => o.order_id === order.order_id);
        if (row && row.status !== 'pending') {
          setSuccess(
            row.status.replace('_', ' ') +
              ' · ' +
              row.filled_quantity +
              ' of ' +
              row.quantity +
              ' shares filled' +
              (row.average_price ? ' at ' + inr(row.average_price) : ''),
          );
          onPlaced?.();
          break;
        }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const { data: fees, error: feeError } = useResource('/fees', 60000);
  const cap =
    mode === 'market'
      ? Math.ceil((Math.round(currentPrice * 100) * 115) / 100)
      : Math.round(Number(price || currentPrice) * 100);
  const reserve = fees
    ? ((cap + Math.round((cap * fees.bps) / 10000)) * Number(quantity)) / 100
    : null;
  const estimated =
    Number(quantity) * (mode === 'market' ? currentPrice : Number(price || currentPrice));
  return (
    <section className="card lg:sticky lg:top-24">
      <p className="eyebrow">Order ticket</p>
      <h2 className="mb-5">Trade {stockSymbol}</h2>
      <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl mb-5">
        {['buy', 'sell'].map((value) => (
          <button
            key={value}
            className={`py-2 rounded-lg capitalize font-bold text-sm ${side === value ? (value === 'buy' ? 'bg-emerald-600 text-white' : 'bg-rose-500 text-white') : 'text-slate-500'}`}
            onClick={() => {
              setSide(value);
              setSuccess('');
            }}
          >
            {value}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="space-y-4">
        <label className="field">
          Order mode
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              setTif(e.target.value === 'market' ? 'IOC' : 'GTC');
            }}
          >
            <option value="limit">Limit order</option>
            <option value="market">Protected market order</option>
          </select>
        </label>
        <label className="field">
          Time in force
          <select value={tif} onChange={(e) => setTif(e.target.value)}>
            {mode === 'limit' && <option value="GTC">Good until cancelled</option>}
            <option value="IOC">Immediate or cancel</option>
            <option value="FOK">Fill or kill</option>
          </select>
        </label>
        {side === 'sell' && mode === 'limit' && (
          <label className="field">
            Stop trigger (optional, INR)
            <input
              type="number"
              step="0.01"
              min="0.01"
              max="10000000"
              disabled={!!trail}
              value={stop}
              onChange={(e) => setStop(e.target.value)}
              placeholder="Activate at or below this price"
            />
          </label>
        )}
        {side === 'sell' && mode === 'limit' && (
          <label className="field">
            Trailing stop % (optional)
            <input
              type="number"
              step="0.01"
              min=".1"
              max="50"
              disabled={!!stop}
              value={trail}
              onChange={(e) => setTrail(e.target.value)}
            />
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="field">
            Shares
            <input
              type="number"
              min="1"
              max="100000"
              step="1"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </label>
          <label className="field">
            Limit price (INR)
            <input
              type="number"
              min="0.01"
              max="10000000"
              step="0.01"
              disabled={mode === 'market'}
              required={mode === 'limit'}
              value={mode === 'market' ? '' : price || String(currentPrice)}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="Market"
            />
          </label>
        </div>
        <div className="bg-slate-50 rounded-xl p-4 space-y-3 text-sm">
          <div className="flex justify-between">
            <span className="muted">Estimated value</span>
            <strong>{inr(estimated)}</strong>
          </div>
          <div className="flex justify-between">
            <span className="muted">Reservation</span>
            <strong>
              {side === 'sell' ? `${quantity} shares` : reserve === null ? '—' : inr(reserve)}
            </strong>
          </div>
          <p className="text-xs text-slate-400 leading-5">
            {feeError
              ? 'Fee quote unavailable. Retrying…'
              : fees
                ? 'Brokerage · ' + fees.bps + ' bps per side, rounded per share.'
                : 'Loading brokerage…'}
          </p>
          <p className="text-xs text-slate-400">
            {tif === 'FOK'
              ? 'Fill every share immediately or cancel the entire order.'
              : tif === 'IOC'
                ? 'Fill available shares immediately and cancel the remainder.'
                : 'Remaining shares stay open until cancelled or filled.'}
          </p>
          <p className="text-xs text-slate-400 leading-5">
            {mode === 'market'
              ? 'Market orders have 15% price protection in either direction. Any unfilled quantity expires.'
              : 'A stop activates a sell limit at or below the trigger. Execution is not guaranteed.'}
          </p>
        </div>
        {error && (
          <div className="notice error" role="alert">
            {error}
          </div>
        )}
        {success && (
          <div className="notice success" role="status">
            {success}
          </div>
        )}
        {getSession() ? (
          <button className="btn w-full" disabled={busy || !fees || !!feeError}>
            {busy ? 'Submitting…' : `Place ${side} order`}
          </button>
        ) : (
          <Link to="/login" className="btn w-full">
            Sign in to trade
          </Link>
        )}
      </form>
      <Link to="/dashboard/orders" className="block text-center text-xs text-blue-600 mt-4">
        View order activity →
      </Link>
    </section>
  );
}
