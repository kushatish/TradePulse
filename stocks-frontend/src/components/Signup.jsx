import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
export default function Signup() {
  const [pan, setPan] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api('/user/pan-verify', { method: 'POST', body: { pan_number: pan } });
      navigate('/register', {
        state: { panDetails: data.data?.data || data.data, demo: data.demo },
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="container">
      <div className="card auth">
        <p className="eyebrow">Get started</p>
        <h1 className="!text-3xl">Create your workspace.</h1>
        <p className="muted mt-3 mb-6">
          Start with PAN verification. In demo mode, use a synthetic PAN such as ABCDE1234F.
        </p>
        <form onSubmit={submit} className="space-y-4">
          <label className="field">
            PAN number
            <input
              required
              pattern="[A-Z]{5}[0-9]{4}[A-Z]"
              maxLength={10}
              value={pan}
              onChange={(e) => setPan(e.target.value.toUpperCase())}
              placeholder="ABCDE1234F"
            />
          </label>
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
          <button disabled={busy} className="btn w-full">
            {busy ? 'Checking…' : 'Continue'}
          </button>
        </form>
        <p className="muted text-center mt-6">
          Already registered?{' '}
          <Link to="/login" className="text-blue-600">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
