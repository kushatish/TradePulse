import Insights from './Insights';
import { Link } from 'react-router-dom';
import useResource from '../hooks/useResource';
import { inr } from '../services/api';
import Feedback from './Feedback';
import StockCard from './StockCard';
export default function Portfolio() {
  const summary = useResource('/user/portfolio/summary', 10000);
  const holdings = useResource('/user/portfolio/holdings', 10000);
  const history = useResource('/user/portfolio/trade-history', 10000);
  const watch = useResource('/user/wishlist');
  const s = summary.data;
  return (
    <div className="space-y-6">
      <Feedback loading={summary.loading} error={summary.error} retry={summary.refresh} />
      {s && (
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[
            ['Portfolio value', s.totalPortfolioValue, 'Current value of your holdings'],
            ['Cost basis', s.totalInvestment, 'Weighted average purchase cost'],
            ['Unrealized P&L', s.unrealizedPL, s.unrealizedPLPercent],
            ['Realized P&L', s.realizedPL, 'Profit / loss on settled sales'],
          ].map(([label, value, sub]) => (
            <div key={label} className="card">
              <p className="eyebrow">{label}</p>
              <div
                className={`stat number ${label.includes('P&L') ? (value >= 0 ? 'positive' : 'negative') : ''}`}
              >
                {inr(value)}
              </div>
              <p className="muted text-xs mt-2">{sub}</p>
            </div>
          ))}
        </div>
      )}
      {s?.totalPortfolioValue > 0 && holdings.data?.length > 0 && (
        <section className="card">
          <h2>Portfolio allocation</h2>
          {holdings.data.map((h) => {
            const weight = (h.totalValue / s.totalPortfolioValue) * 100;
            return (
              <div key={h.stockSymbol} className="mt-3">
                <div className="flex justify-between text-sm">
                  <span>{h.stockSymbol}</span>
                  <span>{weight.toFixed(1)}%</span>
                </div>
                <div className="rounded bg-slate-100 mt-1">
                  <div
                    className="h-2 bg-blue-600 rounded"
                    style={{ width: Math.min(100, weight) + '%' }}
                  />
                </div>
              </div>
            );
          })}
        </section>
      )}
      <section className="card">
        <h2 className="mb-5">Your holdings</h2>
        <Feedback loading={holdings.loading} error={holdings.error} retry={holdings.refresh} />
        {holdings.data && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Instrument</th>
                  <th>Shares / reserved</th>
                  <th>Avg. cost</th>
                  <th>Market price</th>
                  <th>Value</th>
                  <th>Unrealized P&L</th>
                </tr>
              </thead>
              <tbody>
                {holdings.data.map((h) => (
                  <tr key={h.stockSymbol}>
                    <td>
                      <Link className="font-bold text-blue-600" to={`/stock/${h.stockSymbol}`}>
                        {h.stockSymbol}
                      </Link>
                      <p className="muted text-xs mt-1">{h.companyName}</p>
                    </td>
                    <td className="number">
                      {h.quantity}
                      <p className="muted text-xs">{h.reservedQuantity} reserved</p>
                    </td>
                    <td>{inr(h.purchasePrice)}</td>
                    <td>{inr(h.currentPrice)}</td>
                    <td className="number">{inr(h.totalValue)}</td>
                    <td className={h.unrealizedPL >= 0 ? 'positive' : 'negative'}>
                      {inr(h.unrealizedPL)}
                      <p className="text-xs mt-1">{h.unrealizedPLPercent}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!holdings.data.length && (
              <div className="empty">
                Your first investment starts here.{' '}
                <Link to="/" className="text-blue-600">
                  Explore the market →
                </Link>
              </div>
            )}
          </div>
        )}
      </section>
      <Insights />
      <section className="card">
        <h2>Recent executions</h2>
        {history.data?.length > 0 && (
          <a
            className="text-blue-600 text-sm"
            download="executions.csv"
            href={
              'data:text/csv;charset=utf-8,' +
              encodeURIComponent(
                [
                  Object.keys(history.data[0]).join(','),
                  ...history.data.map((t) => Object.values(t).join(',')),
                ].join('\r\n'),
              )
            }
          >
            Export displayed trades to CSV
          </a>
        )}
        <Feedback loading={history.loading} error={history.error} retry={history.refresh} />
        {history.data && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Instrument</th>
                  <th>Side / mode</th>
                  <th>Shares</th>
                  <th>Price</th>
                  <th>Value</th>
                  <th>Brokerage</th>
                </tr>
              </thead>
              <tbody>
                {history.data.map((t) => (
                  <tr key={t.transactionId}>
                    <td className="muted text-xs">
                      {new Date(t.transactionDate).toLocaleString()}
                    </td>
                    <td className="font-bold">{t.stockSymbol}</td>
                    <td>
                      <span className={`tag ${t.transactionType}`}>
                        {t.transactionType.toUpperCase()}
                      </span>
                      <p className="muted text-xs mt-1">{t.orderMode}</p>
                    </td>
                    <td>{t.quantity}</td>
                    <td>{inr(t.price)}</td>
                    <td className="number">{inr(t.totalValue)}</td>
                    <td>{inr(t.brokerage)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!history.data.length && (
              <div className="empty">Executions appear when your order matches another trader.</div>
            )}
          </div>
        )}
      </section>
      <section>
        <h2 className="mb-4">Watchlist</h2>
        <Feedback loading={watch.loading} error={watch.error} retry={watch.refresh} />
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {watch.data?.stocks.map((stock) => (
            <StockCard
              key={stock.stock_symbol}
              stock={stock}
              watchlisted
              onWatchChange={watch.refresh}
            />
          ))}
        </div>
        {watch.data && !watch.data.stocks.length && (
          <div className="card empty">Star an instrument to keep it here.</div>
        )}
      </section>
    </div>
  );
}
