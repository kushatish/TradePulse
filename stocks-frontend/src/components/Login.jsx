import Guest from './Guest';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, saveSession } from '../services/api';
export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api('/user/login', { method: 'POST', body: { email, password } });
      saveSession(data.user);
      navigate(location.state?.from || '/dashboard/portfolio', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="container">
      <div className="card auth">
        <p className="eyebrow">Welcome back</p>
        <h1 className="!text-3xl">Your next move starts here.</h1>
        <p className="muted mt-3 mb-7">Sign in to your trading workspace.</p>
        <form onSubmit={submit} className="space-y-4">
          <label className="field">
            Email
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="field">
            Password
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && (
            <div role="alert" className="notice error">
              {error}
            </div>
          )}
          <button className="btn w-full" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="muted mt-6 text-center text-sm">
          New here?{' '}
          <Link to="/signup" className="text-blue-600 font-bold">
            Create an account
          </Link>
        </p>
        <Guest />
        <button
          className="mt-6 text-blue-600"
          onClick={async () => {
            const code = prompt('Enter your saved recovery code for the email above');
            if (!code) return;
            try {
              await api('/user/reset', { method: 'POST', body: { email, code, password } });
              setError('Password changed. Sign in with the new password.');
            } catch (e) {
              setError(e.message);
            }
          }}
        >
          Use the password above as a new password with a recovery code
        </button>
      </div>
    </div>
  );
}
