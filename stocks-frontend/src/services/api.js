export const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';
export const getSession = () => {
  try {
    return JSON.parse(sessionStorage.getItem('tradepulse.session') || 'null');
  } catch {
    return null;
  }
};
export function saveSession(user) {
  sessionStorage.setItem('tradepulse.session', JSON.stringify(user));
  window.dispatchEvent(new Event('tradepulse.session'));
}
export function logout() {
  sessionStorage.removeItem('tradepulse.session');
  window.dispatchEvent(new Event('tradepulse.session'));
}
export async function api(path, { method = 'GET', body, key, signal } = {}) {
  const session = getSession();
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    signal,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && session) logout();
    throw new Error(data.message || `Request failed (${response.status})`);
  }
  return data;
}
export const inr = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
export const percent = (value) =>
  `${Number(value) >= 0 ? '+' : ''}${Number(value || 0).toFixed(2)}%`;
