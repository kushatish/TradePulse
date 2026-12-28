import Guest from './Guest';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FiArrowUpRight, FiSearch, FiLayers, FiShield, FiZap } from 'react-icons/fi';
import useResource from '../hooks/useResource';
import Feedback from './Feedback';
import StockCard from './StockCard';
import { getSession, inr } from '../services/api';
export default function Home() {
  const [params, setParams] = useSearchParams();
  const search = params.get('search') || '';
  const { data, loading, error, refresh } = useResource('/stock', 10000);
  const watch = useResource(getSession() ? '/user/wishlist' : null);
  const stocks = data?.data || [];
  const [sector, setSector] = useState('All sectors');
  const [sort, setSort] = useState('Symbol');
  const filtered = stocks.filter((s) =>
    `${s.stock_symbol} ${s.company_name} ${s.sector}`.toLowerCase().includes(search.toLowerCase()),
  );
  const visible = filtered
    .filter((s) => sector === 'All sectors' || s.sector === sector)
    .sort((a, b) =>
      sort === 'Price'
        ? a.current_price - b.current_price
        : sort === 'Change'
          ? b.price_change_percentage - a.price_change_percentage
          : a.stock_symbol.localeCompare(b.stock_symbol),
    );
  const leaders = [...stocks]
    .sort((a, b) => b.price_change_percentage - a.price_change_percentage)
    .slice(0, 3);
  return (
    <div className="container">
      <section className="bg-[#142440] rounded-[24px] p-7 sm:p-10 text-white grid lg:grid-cols-[1.5fr_1fr] gap-10 mb-8 relative overflow-hidden">
        <div>
          <p className="eyebrow !text-blue-300">Your market, in focus</p>
          <h1 className="max-w-xl">
            Practice trading.
            <br />
            See every fill.
          </h1>
          <p className="text-slate-300 mt-5 max-w-md text-sm leading-7">
            Trade fictional stocks against other participants and automated traders. Follow each
            fill with transparent execution and a portfolio you can follow.
          </p>
          {!getSession() ? (
            <Guest />
          ) : (
            <Link to="/dashboard/portfolio" className="btn mt-7">
              Open workspace <FiArrowUpRight />
            </Link>
          )}
        </div>
        <div className="bg-white/5 border border-white/10 rounded-2xl p-5 flex flex-col justify-center">
          <p className="eyebrow !text-slate-400">Market snapshot</p>
          {leaders.map((s) => (
            <Link
              key={s.stock_symbol}
              to={`/stock/${s.stock_symbol}`}
              className="flex items-center justify-between border-b border-white/10 py-4 last:border-0"
            >
              <div>
                <div className="font-bold">{s.stock_symbol}</div>
                <div className="text-xs text-slate-400 mt-1">{s.company_name}</div>
              </div>
              <div className="text-right">
                <div className="number">{inr(s.current_price)}</div>
                <div
                  className={`text-xs mt-1 ${s.price_change_percentage >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}
                >
                  {s.price_change_percentage >= 0 ? '+' : ''}
                  {s.price_change_percentage}%
                </div>
              </div>
            </Link>
          ))}
          {!stocks.length && (
            <p className="text-slate-300 text-sm">Seed the demo to start exploring.</p>
          )}
        </div>
      </section>
      <div className="grid sm:grid-cols-3 gap-4 mb-9">
        {[
          [FiLayers, 'Price-time priority', 'See how bids and asks meet.'],
          [FiShield, 'Reserved funds & shares', 'Every accepted order is backed.'],
          [FiZap, 'Streaming quotes', 'Follow executed trades as they happen.'],
        ].map(([Icon, title, body]) => (
          <div key={title} className="flex gap-3 items-center">
            <Icon className="text-blue-600 text-xl shrink-0" />
            <div>
              <h3 className="text-sm">{title}</h3>
              <p className="muted text-xs mt-1">{body}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-4 justify-between items-end mb-6">
        <div>
          <p className="eyebrow">Discover</p>
          <h2 className="text-2xl">Market explorer</h2>
          <p className="muted mt-2">
            {stocks.length} listed instruments · Quotes reflect simulated trades
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            [
              sector,
              setSector,
              ['All sectors', ...new Set(stocks.map((s) => s.sector).filter(Boolean))],
            ],
            [sort, setSort, ['Symbol', 'Price', 'Change']],
          ].map(([value, set, opts], i) => (
            <select
              className="card !p-2"
              key={i}
              aria-label={i ? 'Sort by' : 'Sector'}
              value={value}
              onChange={(e) => set(e.target.value)}
            >
              {opts.map((opt) => (
                <option key={opt}>{opt}</option>
              ))}
            </select>
          ))}
        </div>
        <label className="relative w-full sm:w-72">
          <FiSearch className="absolute left-3 top-4 text-slate-400" />
          <input
            aria-label="Search stocks"
            className="search !pl-10"
            placeholder="Search symbol or company"
            value={search}
            onChange={(e) =>
              setParams(e.target.value ? { search: e.target.value } : {}, { replace: true })
            }
          />
        </label>
      </div>
      <Feedback loading={loading} error={error} retry={refresh} />
      {!loading && !error && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {visible.map((s) => (
            <StockCard
              key={s.stock_symbol}
              stock={s}
              watchlisted={watch.data?.wishlist.includes(s.stock_symbol)}
              onWatchChange={watch.refresh}
            />
          ))}
        </div>
      )}
      {!loading && !error && !visible.length && (
        <div className="card empty">No instruments match your search.</div>
      )}
    </div>
  );
}
