import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios from 'axios';

describe('apiClient 401 refresh queue', () => {
  let apiClient;
  let postSpy;
  let originalLocation;

  beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();

    originalLocation = window.location;
    delete window.location;
    window.location = { href: '/' };

    postSpy = vi.spyOn(axios, 'post');

    const mod = await import('../../src/api/client');
    apiClient = mod.apiClient;
  });

  afterEach(() => {
    window.location = originalLocation;
    vi.restoreAllMocks();
  });

  it('refreshes once and retries all concurrent 401 requests with the new token', async () => {
    localStorage.setItem('accessToken', 'expired-token');
    localStorage.setItem('refreshToken', 'valid-refresh');

    const seenAuthHeaders = [];
    apiClient.defaults.adapter = async (config) => {
      seenAuthHeaders.push(`${config.url}:${config.headers.Authorization}`);
      if (config.headers.Authorization === 'Bearer expired-token') {
        throw { response: { status: 401 }, config };
      }
      return { data: { ok: config.url }, status: 200, statusText: 'OK', headers: {}, config };
    };

    postSpy.mockResolvedValueOnce({
      data: { access_token: 'new-access', refresh_token: 'new-refresh' },
    });

    const [resA, resB] = await Promise.all([
      apiClient.get('/a'),
      apiClient.get('/b'),
    ]);

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(resA.data).toEqual({ ok: '/a' });
    expect(resB.data).toEqual({ ok: '/b' });
    expect(seenAuthHeaders).toContain('/a:Bearer new-access');
    expect(seenAuthHeaders).toContain('/b:Bearer new-access');
    expect(localStorage.getItem('accessToken')).toBe('new-access');
    expect(localStorage.getItem('refreshToken')).toBe('new-refresh');
  });

  it('rejects all queued 401 requests and clears tokens when refresh fails', async () => {
    localStorage.setItem('accessToken', 'expired-token');
    localStorage.setItem('refreshToken', 'bad-refresh');

    apiClient.defaults.adapter = async (config) => {
      throw { response: { status: 401 }, config };
    };

    const refreshError = new Error('Refresh failed');
    let rejectRefresh;
    postSpy.mockImplementationOnce(
      () => new Promise((_, reject) => { rejectRefresh = reject; })
    );

    const pA = apiClient.get('/a');
    const pB = apiClient.get('/b');

    // Allow both requests to hit the 401 interceptor and queue
    await new Promise((resolve) => setTimeout(resolve, 10));
    rejectRefresh(refreshError);

    const results = await Promise.allSettled([pA, pB]);

    expect(results[0].status).toBe('rejected');
    expect(results[0].reason).toBe(refreshError);
    expect(results[1].status).toBe('rejected');
    expect(results[1].reason).toBe(refreshError);
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expect(window.location.href).toBe('/login');
  }, 1000);

  it('does not leak subscribers or leave isRefreshing stuck after a failed refresh', async () => {
    localStorage.setItem('accessToken', 'expired-token');
    localStorage.setItem('refreshToken', 'bad-refresh');

    apiClient.defaults.adapter = async (config) => {
      if (config.headers.Authorization === 'Bearer expired-token') {
        throw { response: { status: 401 }, config };
      }
      return { data: { ok: config.url }, status: 200, statusText: 'OK', headers: {}, config };
    };

    let rejectFirst;
    postSpy
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectFirst = reject; }))
      .mockResolvedValueOnce({
        data: { access_token: 'fresh-token', refresh_token: 'fresh-refresh' },
      });

    const firstA = apiClient.get('/first-a');
    const firstB = apiClient.get('/first-b');
    await new Promise((resolve) => setTimeout(resolve, 10));
    rejectFirst(new Error('first failed'));
    await Promise.allSettled([firstA, firstB]);

    // Subsequent session should refresh cleanly without replaying stale subscribers
    localStorage.setItem('accessToken', 'expired-token');
    localStorage.setItem('refreshToken', 'good-refresh');
    const retryRes = await apiClient.get('/after');
    expect(retryRes.data).toEqual({ ok: '/after' });
    expect(postSpy).toHaveBeenCalledTimes(2);
  }, 1000);

  it('marks queued requests as _retry so persistent 401s do not trigger a second refresh', async () => {
    localStorage.setItem('accessToken', 'expired-token');
    localStorage.setItem('refreshToken', 'valid-refresh');

    apiClient.defaults.adapter = async (config) => {
      throw { response: { status: 401 }, config };
    };

    let resolveRefresh;
    postSpy.mockImplementationOnce(
      () => new Promise((resolve) => { resolveRefresh = resolve; })
    );

    const pA = apiClient.get('/a');
    const pB = apiClient.get('/b');
    await new Promise((resolve) => setTimeout(resolve, 10));
    resolveRefresh({ data: { access_token: 'still-rejected', refresh_token: 'r2' } });

    const results = await Promise.allSettled([pA, pB]);
    expect(results[0].status).toBe('rejected');
    expect(results[1].status).toBe('rejected');
    expect(postSpy).toHaveBeenCalledTimes(1);
  }, 1000);

  it('rejects cleanly when error.config is missing', async () => {
    const responseErrorHandler = apiClient.interceptors.response.handlers[0].rejected;
    const bareError = new Error('network boom');
    await expect(responseErrorHandler(bareError)).rejects.toBe(bareError);
  });
});
