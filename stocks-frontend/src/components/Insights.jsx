import useResource from '../hooks/useResource';
import { inr } from '../services/api';
import { ResponsiveContainer, AreaChart, Area, Tooltip, YAxis, XAxis } from 'recharts';
export default function Insights() {
  const { data, error } = useResource('/user/portfolio/analytics', 30000);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return null;
  const { equity, stats, journal, leaders } = data;
  const samples = equity.map((p) => ({
    time: new Date(p.sampled).toLocaleTimeString(),
    value: Number(p.equity),
  }));
  return (
    <>
      <section className="card">
        <p className="eyebrow">Cash + holdings · minute samples</p>
        <h2>Account value</h2>
        <p className="muted text-sm my-3">
          {stats.sales} sales · {stats.wins} profitable · {inr(stats.proceeds || 0)} proceeds
        </p>
        {samples.length > 1 ? (
          <div style={{ height: 210 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={samples}>
                <XAxis dataKey="time" minTickGap={50} />
                <YAxis domain={['auto', 'auto']} width={75} />
                <Tooltip formatter={(v) => inr(v)} />
                <Area dataKey="value" stroke="#2563eb" fill="#93c5fd" type="linear" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="muted">
            Your account chart appears after two minute samples. Deposits also change this value.
          </p>
        )}
      </section>
      <div className="grid md:grid-cols-2 gap-4">
        <details className="card">
          <summary>Wallet activity · last 30 entries</summary>
          {journal.map((j, i) => (
            <p key={i} className="text-xs mt-3">
              {new Date(j.posted_at).toLocaleString()} ·{' '}
              {j.source?.split(':')[0] || 'Opening history'} · available {inr(j.available / 100)} ·
              reserved {inr(j.reserved / 100)}
            </p>
          ))}
        </details>
        <details className="card">
          <summary>Guest leaderboard · realized P&amp;L</summary>
          {leaders.length ? (
            leaders.map((l) => (
              <p key={l.name} className="text-sm mt-3">
                {l.name} · {inr(l.profit)}
              </p>
            ))
          ) : (
            <p className="muted mt-3">No guest sales yet.</p>
          )}
        </details>
      </div>
    </>
  );
}
