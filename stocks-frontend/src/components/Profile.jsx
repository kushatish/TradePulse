import { useEffect, useState } from 'react';
import useResource from '../hooks/useResource';
import { api, logout, getSession } from '../services/api';
import Feedback from './Feedback';
export default function Profile() {
  const resource = useResource('/user/profile');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (resource.data) {
      setName(resource.data.data.full_name);
      setPhone(resource.data.data.phone_number);
    }
  }, [resource.data]);
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('/user/profile', {
        method: 'PATCH',
        body: { full_name: name, phone_number: phone },
      });
      setMessage('Profile updated');
      resource.refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="container max-w-3xl">
      <p className="eyebrow">Your account</p>
      <h1 className="mb-7">Profile settings</h1>
      <Feedback loading={resource.loading} error={resource.error} retry={resource.refresh} />
      <div className="card mb-4 space-y-3">
        {getSession()?.guest ? (
          <p>
            Guest sessions last 24 hours. Keep your identity private and use virtual funds only.
          </p>
        ) : (
          <button
            className="btn secondary"
            onClick={async () => {
              try {
                const { code } = await api('/user/recovery-code', { method: 'POST' });
                alert(
                  'Save this one-time recovery code privately. It replaces your previous code. ' +
                    code,
                );
              } catch (e) {
                alert(e.message);
              }
            }}
          >
            Create password recovery code
          </button>
        )}
        <button
          className="block text-rose-600"
          onClick={async () => {
            if (
              !confirm(
                'Close this account permanently? Open orders will be cancelled and personal fields anonymized. Financial records are retained.',
              )
            )
              return;
            try {
              await api('/user/account', { method: 'DELETE' });
              logout();
              window.location.assign('/');
            } catch (e) {
              alert(e.message);
            }
          }}
        >
          Close account
        </button>
      </div>
      {resource.data && !getSession()?.guest && (
        <form className="card space-y-5" onSubmit={save}>
          <div className="flex gap-4 items-center mb-6">
            <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center text-2xl font-bold">
              {resource.data.data.username.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <h2>{resource.data.data.username}</h2>
              <p className="muted">{resource.data.data.email}</p>
            </div>
          </div>
          <label className="field">
            Full name
            <input
              required
              minLength={2}
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="field">
            Phone number
            <input
              type="tel"
              required
              pattern="[0-9]{10,15}"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
          <p className="muted text-xs">
            Account created {new Date(resource.data.data.createdAt).toLocaleDateString()}. Identity
            details are held separately from editable profile fields.
          </p>
          {error && (
            <div className="notice error" role="alert">
              {error}
            </div>
          )}
          {message && (
            <div className="notice success" role="status">
              {message}
            </div>
          )}
          <button disabled={busy} className="btn">
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </form>
      )}
    </div>
  );
}
