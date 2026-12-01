import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiClient } from '../services/apiClient';
import { useMapsLocation } from './useMapsLocation';

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(400); });

it('debounces edits and ignores an older response that arrives after the newer pin', async () => {
  let first;
  const post = vi.spyOn(apiClient, 'post').mockImplementationOnce(() => new Promise(resolve => { first = resolve; }))
    .mockResolvedValueOnce({ latitude: 13, longitude: 78 });
  const onResolved = vi.fn();
  const { result, rerender } = renderHook(({ url }) => useMapsLocation({ url, enabled: true, staged: false, onResolved }),
    { initialProps: { url: 'https://maps.app.goo.gl/first' } });
  await tick();
  rerender({ url: 'https://maps.app.goo.gl/second' });
  expect(result.current.status).toBe('pending');
  await tick();
  expect(onResolved).toHaveBeenCalledExactlyOnceWith('https://maps.app.goo.gl/second', { latitude: 13, longitude: 78 });
  await act(async () => first({ latitude: 12, longitude: 77 }));
  expect(onResolved).toHaveBeenCalledTimes(1);
  expect(result.current).toMatchObject({ status: 'ready', latitude: 13, longitude: 78 });
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
});

it('routes a staged edit through review access and cancels a pending result when closed', async () => {
  let finish;
  const post = vi.spyOn(apiClient, 'post').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const onResolved = vi.fn();
  const { rerender } = renderHook(({ enabled }) => useMapsLocation({ url: 'https://maps.app.goo.gl/staged', enabled, staged: true, onResolved }),
    { initialProps: { enabled: true } });
  await tick();
  expect(post).toHaveBeenCalledWith('/staging/resolve-location', { googleLocation: 'https://maps.app.goo.gl/staged' }, expect.any(Object));
  rerender({ enabled: false });
  await act(async () => finish({ latitude: 12, longitude: 77 }));
  expect(onResolved).not.toHaveBeenCalled();
});
