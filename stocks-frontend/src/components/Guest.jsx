import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, saveSession } from '../services/api';
export default function Guest() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const navigate = useNavigate();
  async function start() {
    setBusy(true);
    try {
      const { user } = await api('/user/guest', { method: 'POST' });
      saveSession(user);
      navigate('/stock/NOVA');
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <div className="mt-6">
      <button className="btn" disabled={busy} onClick={start}>
        {busy ? 'Preparing your portfolio…' : 'Try demo · ₹1,00,000'}
      </button>
      <p className="text-xs mt-3">No signup required. Your guest account expires after 24 hours.</p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
