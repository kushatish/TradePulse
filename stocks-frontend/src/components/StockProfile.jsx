import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import useResource from '../hooks/useResource';
import { API_BASE, inr, percent } from '../services/api';
import Feedback from './Feedback';
import TradeReplay from './TradeReplay';
import Form from './Form';
import { latestQuote } from '../services/quotes';
export default function StockProfile() {
  const { stockSymbol } = useParams();
  const details = useResource(`/stock/${stockSymbol}`, 10000);
  const history = useResource(`/stock/data-points/${stockSymbol}`, 10000);
  const book = useResource(`/stock/${stockSymbol}/book`, 10000);
  const [quote, setQuote] = useState(null);
  const [connected, setConnected] = useState(false);
  const refreshHistory = history.refresh;
  const refreshBook = book.refresh;
  useEffect(() => {
    setQuote(null);
    setConnected(false);
    const source = new EventSource(`${API_BASE}/stock/${stockSymbol}/events`);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    source.onmessage = (event) => {
      try {
        setQuote(JSON.parse(event.data));
        refreshHistory();
        refreshBook();
      } catch {
        /* malformed events do not corrupt the view */
      }
    };
    return () => source.close();
  }, [stockSymbol, refreshHistory, refreshBook]);
  const snapshot = details.data?.data.stock;
  const stock = !details.error && snapshot?.stock_symbol === stockSymbol ? snapshot : null;
  const latest = latestQuote(stock, quote);
  const current = latest?.price ?? 0;
  const high = latest?.high ?? 0;
  const low = latest?.low ?? 0;
  const change = stock?.closing_price
    ? ((current - stock.closing_price) / stock.closing_price) * 100
    : 0;
  const chart = history.data?.data.history || [];
  const range = high - low;
  const position = range ? Math.max(0, Math.min(100, ((current - low) / range) * 100)) : 50;
  return (
    <div className="container">
      <Link to="/" className="muted text-xs">
        ← Back to markets
      </Link>
      <Feedback loading={details.loading} error={details.error} retry={details.refresh} />
      {stock && (
        <div className="grid lg:grid-cols-[1fr_360px] gap-6 mt-6">
          <div className="min-w-0 space-y-6">
            <section className="card">
              <div className="flex flex-wrap justify-between gap-5">
                <div>
                  <p className="eyebrow">
                    {stock.exchange} · {stock.sector}
                  </p>
                  <h1>{stock.stock_symbol}</h1>
                  <p className="muted mt-2">{stock.company_name}</p>
                </div>
                <div className="text-right">
                  <div className="number text-3xl">{inr(current)}</div>
                  <div
                    className={`mt-2 text-sm font-bold ${change >= 0 ? 'positive' : 'negative'}`}
                  >
                    {percent(change)} vs previous close
                  </div>
                  <p className="muted text-xs mt-3">
                    <span
                      className={`inline-block w-1.5 h-1.5 rounded-full mr-2 ${connected ? 'bg-emerald-500' : 'bg-amber-500'}`}
                    />
                    {connected ? 'Live execution stream' : 'Refreshing every 10 seconds'}
                  </p>
                </div>
              </div>
              <div className="border-t mt-6 pt-6">
                <p className="eyebrow">Execution history · latest 500 trades</p>
                <Feedback loading={history.loading} error={history.error} retry={history.refresh} />
                {chart.length ? (
                  <TradeReplay key={stockSymbol} data={chart} />
                ) : (
                  !history.loading && (
                    <div className="empty">The chart begins with the first settled trade.</div>
                  )
                )}
              </div>
              <div className="mt-5">
                <div className="flex justify-between muted text-xs">
                  <span>Day low · {inr(low)}</span>
                  <span>Day high · {inr(high)}</span>
                </div>
                <div className="relative bg-slate-100 rounded-full h-1.5 mt-3">
                  <span
                    className="absolute rounded-full bg-blue-600 w-3 h-3 -top-[3px] -translate-x-1/2"
                    style={{ left: `${position}%` }}
                  />
                </div>
              </div>
            </section>
            <section className="card">
              <div className="flex justify-between mb-5">
                <h2>Order book</h2>
                <span className="muted text-xs">10 price levels · limit orders</span>
              </div>
              <Feedback loading={book.loading} error={book.error} retry={book.refresh} />
              {book.data && (
                <div className="grid grid-cols-2 gap-6">
                  {[
                    ['bids', 'Buy bids', 'positive'],
                    ['asks', 'Sell asks', 'negative'],
                  ].map(([key, label, color]) => (
                    <div key={key}>
                      <h3 className={`text-sm mb-3 ${color}`}>{label}</h3>
                      <table>
                        <thead>
                          <tr>
                            <th>Price</th>
                            <th>Shares</th>
                          </tr>
                        </thead>
                        <tbody>
                          {book.data[key].map((level) => (
                            <tr key={level.price}>
                              <td className={color}>{inr(level.price)}</td>
                              <td
                                className="number"
                                style={{
                                  background:
                                    'linear-gradient(to right, ' +
                                    (key === 'bids' ? '#10b98125' : '#f43f5e25') +
                                    ' ' +
                                    (100 * level.quantity) /
                                      Math.max(...book.data[key].map((l) => l.quantity)) +
                                    '%, transparent 0)',
                                }}
                              >
                                {level.quantity}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!book.data[key].length && (
                        <p className="muted text-xs py-4">No resting orders</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="card">
              <p className="eyebrow">About the instrument</p>
              <h2>{stock.company_name}</h2>
              <p className="muted leading-7 mt-3">{stock.company_description}</p>
              <div className="grid grid-cols-3 gap-4 mt-6">
                {[
                  ['Open', inr(stock.opening_price)],
                  ['Previous close', inr(stock.closing_price)],
                  ['Traded shares', Number(stock.volume).toLocaleString('en-IN')],
                ].map(([label, value]) => (
                  <div key={label}>
                    <p className="eyebrow">{label}</p>
                    <p className="number">{value}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
          <div>
            <Form
              key={stockSymbol}
              stockSymbol={stockSymbol}
              currentPrice={current}
              onPlaced={book.refresh}
            />
          </div>
        </div>
      )}
    </div>
  );
}
