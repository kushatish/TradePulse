import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, saveSession } from '../services/api';
export default function Register() {
  const location = useLocation();
  const pan = location.state?.panDetails || {};
  const navigate = useNavigate();
  const [form, setForm] = useState({
    full_name: pan.full_name || '',
    username: '',
    email: pan.email || '',
    phone_number: pan.phone_number || '',
    password: '',
    confirm: '',
    addressLine1: pan.address?.line_1 || '',
    addressLine2: pan.address?.line_2 || '',
    streetName: pan.address?.street_name || '',
    zip: pan.address?.zip || '',
    city: pan.address?.city || '',
    state: pan.address?.state || '',
    country: 'India',
    pan_number: pan.pan_number || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    setError('');
    if (form.password !== form.confirm) {
      setError('Passwords do not match');
      return;
    }
    setBusy(true);
    try {
      const body = { ...form };
      delete body.confirm;
      const data = await api('/user/register', { method: 'POST', body });
      saveSession(data.user);
      navigate('/dashboard/portfolio');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const fields = [
    ['full_name', 'Full name'],
    ['username', 'Username'],
    ['email', 'Email', 'email'],
    ['phone_number', 'Phone number', 'tel'],
    ['password', 'Password', 'password'],
    ['confirm', 'Confirm password', 'password'],
    ['addressLine1', 'Address line 1'],
    ['addressLine2', 'Address line 2'],
    ['streetName', 'Street'],
    ['zip', 'Postal code'],
    ['city', 'City'],
    ['state', 'State'],
    ['country', 'Country'],
    ['pan_number', 'PAN number'],
  ];
  return (
    <div className="container max-w-4xl">
      <div className="card">
        <p className="eyebrow">Account details</p>
        <h1 className="!text-3xl">Make it yours.</h1>
        {location.state?.demo && (
          <p className="notice mt-5">
            Demo registration uses synthetic details. No identity verification is performed.
          </p>
        )}
        <form onSubmit={submit} className="mt-7">
          <div className="grid sm:grid-cols-2 gap-5">
            {fields.map(([name, label, type]) => (
              <label key={name} className="field">
                {label}
                <input
                  name={name}
                  type={type || 'text'}
                  required={name !== 'addressLine2'}
                  minLength={type === 'password' ? 8 : undefined}
                  maxLength={type === 'password' ? 72 : 150}
                  autoComplete={type === 'password' ? 'new-password' : undefined}
                  value={form[name]}
                  onChange={(e) => setForm((f) => ({ ...f, [name]: e.target.value }))}
                />
              </label>
            ))}
          </div>
          {error && (
            <div className="notice error mt-5" role="alert">
              {error}
            </div>
          )}
          <button disabled={busy} className="btn mt-7">
            {busy ? 'Creating account…' : 'Create account'}
          </button>
          <Link to="/login" className="muted ml-5 text-sm">
            Already have an account?
          </Link>
        </form>
      </div>
    </div>
  );
}
