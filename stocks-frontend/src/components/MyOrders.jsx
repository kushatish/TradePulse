import { useState } from 'react';
import useResource from '../hooks/useResource';
import { api, inr } from '../services/api';
import Feedback from './Feedback';
export default function MyOrders() {
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState('');
  const { data, loading, error, refresh } = useResource(
    `/order/${status}?page=${page}&limit=20`,
    10000,
  );
  async function cancel(id) {
    setBusy(id);
    setActionError('');
    try {
      await api(`/order/${id}/cancel`, { method: 'POST' });
      refresh();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusy('');
    }
  }
  return (
    <section className="card">
      <div className="flex justify-between items-center mb-5">
        <div>
          <h2>Order activity</h2>
          <p className="muted mt-1">Accepted orders, fills, and cancellations.</p>
        </div>
        <button className="btn secondary" onClick={refresh}>
          Refresh
        </button>
      </div>
      <div className="tabs" role="tablist" aria-label="Order status">
        {[
          ['all', 'All'],
          ['pending', 'Pending'],
          ['partially_filled', 'Partial'],
          ['completed', 'Filled'],
          ['cancelled', 'Cancelled'],
        ].map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={status === value}
            className={status === value ? 'active' : ''}
            onClick={() => {
              setStatus(value);
              setPage(1);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {actionError && (
        <div className="notice error mb-4" role="alert">
          {actionError}
        </div>
      )}
      <Feedback loading={loading} error={error} retry={refresh} />
      {!loading && data && (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Instrument / time</th>
                  <th>Side</th>
                  <th>Mode / limit</th>
                  <th>Filled</th>
                  <th>Average</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.data.map((o) => (
                  <tr key={o.order_id}>
                    <td>
                      <div className="font-bold">{o.stock_symbol}</div>
                      <div className="muted text-xs mt-1">
                        {new Date(o.created_at).toLocaleString()}
                      </div>
                    </td>
                    <td>
                      <span className={`tag ${o.order_type}`}>{o.order_type.toUpperCase()}</span>
                    </td>
                    <td className="capitalize">
                      {o.order_mode} · {o.time_in_force}
                      {o.stop_price && (
                        <small className="block">
                          {o.activated_at ? 'Triggered' : 'Stop'} {inr(o.stop_price)}
                        </small>
                      )}
                      <div className="muted text-xs">
                        {o.price ? inr(o.price) : 'Protected market'}
                      </div>
                    </td>
                    <td className="number">
                      {o.filled_quantity} / {o.quantity}
                    </td>
                    <td className="number">{o.average_price ? inr(o.average_price) : '—'}</td>
                    <td>
                      <span className="tag">{o.status.replace('_', ' ')}</span>
                    </td>
                    <td>
                      {['pending', 'partially_filled'].includes(o.status) && (
                        <button
                          className="btn danger !py-1 !px-2 !text-xs"
                          disabled={busy === o.order_id}
                          onClick={() => cancel(o.order_id)}
                        >
                          {busy === o.order_id ? 'Cancelling…' : 'Cancel'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!data.data.length && (
            <div className="empty">No orders yet. Explore a stock and place your first trade.</div>
          )}
          <div className="flex justify-between items-center mt-5 muted">
            <span>{data.pagination.total} orders</span>
            <div className="flex gap-2">
              <button
                className="btn secondary"
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </button>
              <button
                className="btn secondary"
                disabled={page >= data.pagination.pages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
