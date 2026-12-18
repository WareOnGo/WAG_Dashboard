import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/mswServer';
import { ApiClient } from '../apiClient';
import { authService } from '../authService';
import { getStoredToken, getStoredUser, removeStoredAuth } from '../../utils/tokenStorage';

const api = 'http://localhost:3001/api';
const user = { id: 42, email: 'tester@wareongo.com', isReviewer: true };
const updated = { ...user, isReviewer: false };
// Synthetic browser claims. Only the server is stubbed, including the roles
// returned on refresh, so Axios, token parsing and local storage run together.
const token = (expiresIn) => {
  const now = Math.floor(Date.now() / 1000);
  const payload = btoa(JSON.stringify({ id: user.id, email: user.email, iat: now - 120, exp: now + expiresIn }));
  return `eyJhbGciOiJIUzI1NiJ9.${payload}.test`;
};
const rejected = () => HttpResponse.json({ error: 'Invalid token' }, { status: 401 });
let client, current, renewed;

beforeEach(() => {
  client = new ApiClient();
  current = token(1800);
  renewed = token(3600);
  authService.storeAuthData(current, user);
  server.use(http.post(`${api}/auth/logout`, () => HttpResponse.json({ success: true })));
});

afterEach(async () => {
  removeStoredAuth();
  await authService.logout(); // cancel any scheduled renewal
  vi.restoreAllMocks();
});

describe('dashboard session recovery', () => {
  it('refreshes once for concurrent 401s, replays each read once and stores the new role', async () => {
    const ids = ['11', '22', '33'];
    const attempts = new Map(ids.map(id => [id, []]));
    const refreshes = [];
    const allStarted = Promise.withResolvers();
    server.use(
      http.get(`${api}/warehouses/:id`, ({ request, params }) => {
        const header = request.headers.get('authorization');
        attempts.get(params.id).push(header);
        if (ids.every(id => attempts.get(id).length)) allStarted.resolve();
        if (header !== `Bearer ${renewed}`) return rejected();
        return HttpResponse.json({ id: params.id });
      }),
      http.post(`${api}/auth/refresh`, async ({ request }) => {
        refreshes.push(request.headers.get('authorization'));
        await allStarted.promise;
        return HttpResponse.json({ success: true, token: renewed, user: updated });
      }),
    );
    const results = await Promise.all(ids.map(id => client.get(`/warehouses/${id}`)));
    expect(results).toEqual(ids.map(id => ({ id })));
    expect(refreshes).toEqual([`Bearer ${current}`]);
    for (const headers of attempts.values()) expect(headers).toEqual([`Bearer ${current}`, `Bearer ${renewed}`]);
    expect(getStoredToken()).toBe(renewed);
    expect(getStoredUser()).toEqual(updated);
  });

  it('stops after a single replay if the protected resource still refuses access', async () => {
    const attempts = [];
    const refresh = vi.fn(() => HttpResponse.json({ token: renewed, user: updated }));
    server.use(
      http.get(`${api}/warehouses/11`, ({ request }) => {
        attempts.push(request.headers.get('authorization'));
        return rejected();
      }),
      http.post(`${api}/auth/refresh`, refresh),
    );
    await expect(client.get('/warehouses/11')).rejects.toMatchObject({ response: { status: 401 } });
    expect(refresh).toHaveBeenCalledOnce();
    expect(attempts).toEqual([`Bearer ${current}`, `Bearer ${renewed}`]);
  });

  it('does not refresh or erase a valid session when a particular warehouse is forbidden', async () => {
    const refresh = vi.fn(rejected);
    server.use(
      http.get(`${api}/warehouses/11`, () => HttpResponse.json({ error: 'Forbidden' }, { status: 403 })),
      http.post(`${api}/auth/refresh`, refresh),
    );
    await expect(client.get('/warehouses/11')).rejects.toMatchObject({ response: { status: 403 } });
    expect(refresh).not.toHaveBeenCalled();
    expect(getStoredToken()).toBe(current);
    expect(getStoredUser()).toEqual(user);
  });

  it('clears an expired session without sending or refreshing the expired credential', async () => {
    authService.storeAuthData(token(-60), user);
    const headers = [];
    const refresh = vi.fn(rejected);
    server.use(
      http.get(`${api}/warehouses/11`, ({ request }) => {
        headers.push(request.headers.get('authorization'));
        return rejected();
      }),
      http.post(`${api}/auth/refresh`, refresh),
    );
    await expect(client.get('/warehouses/11')).rejects.toThrow(/authentication required/i);
    expect(headers).toEqual([null]);
    expect(refresh).not.toHaveBeenCalled();
    expect(getStoredToken()).toBeNull();
    expect(getStoredUser()).toBeNull();
  });

  it('keeps a still-valid session when the refresh endpoint is temporarily unavailable', async () => {
    const read = vi.fn(rejected);
    const unavailable = vi.fn(() => HttpResponse.json({ error: 'Offline' }, { status: 503 }));
    server.use(
      http.get(`${api}/warehouses/11`, read),
      http.post(`${api}/auth/refresh`, unavailable),
    );
    await expect(client.get('/warehouses/11')).rejects.toMatchObject({ status: 503 });
    expect(unavailable).toHaveBeenCalled();
    expect(read).toHaveBeenCalledOnce();
    expect(getStoredToken()).toBe(current);
    expect(getStoredUser()).toEqual(user);
  });

  describe('when the server refuses the refresh with a 401', () => {
    const read = vi.fn(rejected);
    const refresh = vi.fn(rejected);

    beforeEach(async () => {
      read.mockClear();
      refresh.mockClear();
      server.use(
        http.get(`${api}/warehouses/11`, read),
        http.post(`${api}/auth/refresh`, refresh),
      );
      await expect(client.get('/warehouses/11')).rejects.toThrow();
    });

    it('rejects the read without replaying it or looping on the rejected credential', () => {
      expect(refresh).toHaveBeenCalledOnce();
      expect(read).toHaveBeenCalledOnce();
    });

    // Known gap: normalizeError stores status on the normalized error, but
    // performTokenRefresh checks response.status. Remove .fails after the fix.
    it.fails('clears local sign-in after the server rejects the credential', () => {
      expect([getStoredToken(), getStoredUser()]).toEqual([null, null]);
    });
  });

  describe('when the user signs out during a refresh', () => {
    beforeEach(async () => {
      const started = Promise.withResolvers();
      const resume = Promise.withResolvers();
      server.use(http.post(`${api}/auth/refresh`, async () => {
        started.resolve();
        await resume.promise;
        return HttpResponse.json({ token: renewed, user: updated });
      }));
      const pending = authService.refreshToken();
      try {
        await started.promise;
        await authService.logout();
        expect([getStoredToken(), getStoredUser()]).toEqual([null, null]);
      } finally {
        resume.resolve();
        // A client can discard the late reply or reject the obsolete promise.
        await Promise.allSettled([pending]);
      }
    });

    // Known gap: a late success stores credentials without checking whether
    // the session that started the refresh is still active. Remove .fails on repair.
    it.fails('keeps the signed-out account cleared after the late refresh completes', () => {
      expect([getStoredToken(), getStoredUser()]).toEqual([null, null]);
    });
  });
});
