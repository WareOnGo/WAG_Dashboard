import { useEffect, useState } from 'react';
import { apiClient } from '../services/apiClient';

export function useMapsLocation({ url, enabled, staged, onResolved }) {
  const normalized = url.trim();
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || !normalized) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const point = await apiClient.post(staged ? '/staging/resolve-location' : '/warehouses/resolve-location',
          { googleLocation: normalized }, { signal: controller.signal });
        if (controller.signal.aborted) return;
        onResolved(normalized, point);
        setResult({ url: normalized, attempt, status: 'ready', latitude: point.latitude, longitude: point.longitude });
      } catch (error) {
        if (controller.signal.aborted) return;
        setResult({ url: normalized, attempt, status: 'error',
          message: error.response?.data?.message || 'Could not refresh this location. Retry or paste a full pin link.' });
      }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [normalized, enabled, staged, onResolved, attempt]);
  const current = !enabled || !normalized ? { status: 'idle' }
    : result?.url === normalized && result.attempt === attempt ? result : { status: 'pending' };
  return { ...current, retry: () => setAttempt(value => value + 1) };
}
