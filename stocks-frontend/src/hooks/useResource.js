import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
export default function useResource(path, interval = 0) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    let active = true;
    let running = false;
    const controller = new AbortController();
    const load = async () => {
      if (running) return;
      running = true;
      try {
        const result = await api(path, { signal: controller.signal });
        if (active) {
          setData({ path, result });
          setError('');
        }
      } catch (err) {
        if (active && err.name !== 'AbortError') setError(err.message);
      } finally {
        running = false;
        if (active) setLoading(false);
      }
    };
    setLoading(true);
    load();
    const timer = interval ? setInterval(load, interval) : null;
    return () => {
      active = false;
      controller.abort();
      if (timer) clearInterval(timer);
    };
  }, [path, interval, revision]);
  return { data: data?.path === path ? data.result : null, loading, error, refresh };
}
