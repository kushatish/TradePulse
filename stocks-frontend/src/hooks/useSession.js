import { useMemo, useSyncExternalStore } from 'react';
const subscribe = (callback) => {
  window.addEventListener('tradepulse.session', callback);
  return () => window.removeEventListener('tradepulse.session', callback);
};
const snapshot = () => sessionStorage.getItem('tradepulse.session');
export default function useSession() {
  const raw = useSyncExternalStore(subscribe, snapshot);
  return useMemo(() => {
    try {
      return JSON.parse(raw || 'null');
    } catch {
      return null;
    }
  }, [raw]);
}
