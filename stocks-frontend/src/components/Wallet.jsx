import { useRef, useState } from 'react';
import useResource from '../hooks/useResource';
import { api, inr } from '../services/api';
import Feedback from './Feedback';
export default function Wallet() {
  const balance = useResource('/payment', 10000);
  const history = useResource('/payment/history', 10000);
  const [amount, setAmount] = useState('10000');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const retryKey = useRef(null);
  async function addFunds(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    const path = balance.data?.demo ? '/payment/demo-funds' : '/payment/payment_intent';
    const signature = `${path}:${amount}`;
    if (retryKey.current?.signature !== signature)
      retryKey.current = { signature, key: crypto.randomUUID() };
    try {
      const data = await api(path, {
        method: 'POST',
        body: { amount: Number(amount) },
        key: retryKey.current.key,
      });
      retryKey.current = null;
      if (data.url) window.location.assign(data.url);
      else {
        setSuccess(data.message);
        balance.refresh();
        history.refresh();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-6">
      <Feedback loading={balance.loading} error={balance.error} retry={balance.refresh} />
      {balance.data && (
        <>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="card !bg-[#142440] text-white">
              <p className="eyebrow !text-slate-400">Available to trade</p>
              <p className="number text-4xl mt-4">{inr(balance.data.balance)}</p>
              <p className="text-slate-400 text-xs mt-4">Your unreserved wallet balance</p>
            </div>
            <div className="card">
              <p className="eyebrow">Reserved for buy orders</p>
              <p className="number text-3xl mt-4">{inr(balance.data.reservedBalance)}</p>
              <p className="muted text-xs mt-4">
                Released on cancellation or returned as price improvement.
              </p>
            </div>
          </div>
          <section className="card">
            <h2>{balance.data.demo ? 'Add virtual funds' : 'Stripe test checkout'}</h2>
            <p className="muted mt-2 mb-5">
              {balance.data.demo
                ? 'Demo funds have no real monetary value. Add up to ₹1,00,000 at a time.'
                : 'Use a Stripe test card to exercise the signed payment webhook.'}
            </p>
            <form onSubmit={addFunds} className="flex flex-wrap gap-3 items-end">
              <label className="field flex-1 min-w-44">
                Amount (INR)
                <input
                  type="number"
                  min="1"
                  max="100000"
                  step="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <button disabled={busy} className="btn">
                {busy
                  ? 'Processing…'
                  : balance.data.demo
                    ? 'Add demo funds'
                    : 'Continue to checkout'}
              </button>
            </form>
            {error && (
              <div className="notice error mt-4" role="alert">
                {error}
              </div>
            )}
            {success && (
              <div className="notice success mt-4" role="status">
                {success}
              </div>
            )}
          </section>
        </>
      )}
      <section className="card">
        <h2 className="mb-5">Funding history</h2>
        <Feedback loading={history.loading} error={history.error} retry={history.refresh} />
        {history.data && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {history.data.payments.map((p) => (
                  <tr key={p.payment_id}>
                    <td>{new Date(p.createdAt).toLocaleString()}</td>
                    <td className="number">{inr(p.amount)}</td>
                    <td>
                      <span className="tag">
                        {p.status === 'demo.succeeded'
                          ? 'Virtual credit'
                          : p.status === 'payment_intent.succeeded'
                            ? 'Confirmed'
                            : 'Pending checkout'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!history.data.payments.length && <div className="empty">No wallet funding yet.</div>}
          </div>
        )}
      </section>
    </div>
  );
}
