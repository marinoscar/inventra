import { APP_SLUG } from '@app/shared';
import { PlatformHttpClient, createPlatformApiClient, type PlatformHttpRequestOptions } from '@marinoscar/platform-web/core';

/** The one HTTP client: same-origin `/api`, the refresh cookie, one refresh at a time across tabs. */
export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL || '/api';

/**
 * Every write carries a JSON body, `{}` when there is nothing to send (#89). The
 * platform client adds `Content-Type: application/json` when it retries after a
 * 401 even without a body, and the API refuses that empty body (400). Remove once
 * the platform client stops doing it.
 */
class HttpClient extends PlatformHttpClient {
  override post<T>(endpoint: string, body?: unknown, options?: PlatformHttpRequestOptions): Promise<T> {
    return super.post<T>(endpoint, body ?? {}, options);
  }
  override put<T>(endpoint: string, body?: unknown, options?: PlatformHttpRequestOptions): Promise<T> {
    return super.put<T>(endpoint, body ?? {}, options);
  }
  override patch<T>(endpoint: string, body?: unknown, options?: PlatformHttpRequestOptions): Promise<T> {
    return super.patch<T>(endpoint, body ?? {}, options);
  }
  override delete<T>(endpoint: string, options?: PlatformHttpRequestOptions): Promise<T> {
    return super.delete<T>(endpoint, { body: '{}', ...options });
  }
}

export const api = new HttpClient({
  baseUrl: API_BASE_URL,
  refreshLockName: `${APP_SLUG}-auth-refresh`,
});

/** The transport packaged pages use (`PlatformWebHost.api`): the platform's adapter over the same client. */
export const platformApi = createPlatformApiClient(api);
