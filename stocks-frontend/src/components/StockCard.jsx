import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowUpRight, FiStar } from 'react-icons/fi';
import { api, getSession, inr, percent } from '../services/api';
export default function StockCard({ stock, watchlisted = false, onWatchChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function toggle() {
    setBusy(true);
    setError('');
    try {
      await api(watchlisted ? `/user/wishlist/${stock.stock_symbol}` : '/user/wishlist/add', {
        method: watchlisted ? 'DELETE' : 'POST',
        body: watchlisted ? undefined : { stockSymbol: stock.stock_symbol },
      });
      onWatchChange?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="card hover:border-blue-200 transition-colors">
      <div className="flex justify-between items-start">
        <Link
          to={`/stock/${stock.stock_symbol}`}
          className="w-11 h-11 bg-blue-50 text-blue-600 flex items-center justify-center font-bold rounded-xl"
        >
          {stock.stock_symbol.slice(0, 2)}
        </Link>
        {getSession() && (
          <button
            aria-label={`${watchlisted ? 'Remove' : 'Add'} ${stock.stock_symbol} ${watchlisted ? 'from' : 'to'} watchlist`}
            aria-pressed={watchlisted}
            disabled={busy}
            onClick={toggle}
            className={watchlisted ? 'text-amber-500' : 'text-slate-300'}
          >
            <FiStar fill={watchlisted ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>
      <Link to={`/stock/${stock.stock_symbol}`} className="block mt-5">
        <div className="flex justify-between">
          <h3>{stock.stock_symbol}</h3>
          <FiArrowUpRight className="text-slate-400" />
        </div>
        <p className="muted text-xs mt-1">{stock.company_name}</p>
        <div className="flex justify-between items-end mt-6">
          <span className="number text-xl">{inr(stock.current_price)}</span>
          <span
            className={`text-sm font-semibold ${stock.price_change_percentage >= 0 ? 'positive' : 'negative'}`}
          >
            {percent(stock.price_change_percentage)}
          </span>
        </div>
        <div className="border-t mt-4 pt-3 flex justify-between text-xs text-slate-400">
          <span>{stock.sector || 'Equity'}</span>
          <span>{stock.exchange}</span>
        </div>
      </Link>
      {error && (
        <p className="negative text-xs mt-3" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}
