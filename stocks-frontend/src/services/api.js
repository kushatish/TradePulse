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
let refreshing;
export async function api(path, { retry = true, method = 'GET', body, key, signal } = {}) {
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
    if (response.status === 401 && session && retry && path !== '/user/login') {
      try {
        if (getSession()?.token === session.token) {
          refreshing ??= fetch(API_BASE + '/user/refresh', { method: 'POST' })
            .then(async (r) => {
              if (!r.ok) throw Error('Session expired');
              const next = (await r.json()).user;
              if (next.id !== session.id || getSession()?.id !== next.id)
                throw Error('Session changed');
              saveSession(next);
            })
            .finally(() => {
              refreshing = null;
            });
          await refreshing;
        }
        if (getSession()?.id === session.id)
          return api(path, { method, body, key, signal, retry: false });
      } catch {
        if (getSession()?.token === session.token) logout();
      }
    }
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
