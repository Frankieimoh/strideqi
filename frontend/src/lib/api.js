import { useCallback } from 'react';

// One place for the backend address. Set VITE_API_BASE_URL in frontend/.env
// for deployment; the localhost default is for development only.
// Without that setting, the backend is looked for on the same computer the page
// came from, port 4000: localhost on the laptop, the laptop's network address
// (for example 192.168.1.20) on a tablet or phone on the same Wi-Fi.
const sameHost = typeof window !== 'undefined' && window.location?.hostname
  ? `${window.location.protocol}//${window.location.hostname}:4000/api`
  : 'http://localhost:4000/api';
export const API_BASE = import.meta.env?.VITE_API_BASE_URL || sameHost;

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

function errorMessage(data, status) {
  if (typeof data === 'string' && data.trim()) return data;

  const fieldErrors = data?.fieldErrors ?? data?.details?.fieldErrors;
  const fieldText = fieldErrors
    ? Object.entries(fieldErrors)
      .filter(([, messages]) => messages?.length)
      .map(([field, messages]) => `${field}: ${messages.join(', ')}`)
      .join('; ')
    : '';

  return (
    data?.error ||
    data?.message ||
    fieldText ||
    (status === 403
      ? 'You do not have permission for this request.'
      : `Request failed (${status})`)
  );
}

// ------------------------------------------------------------ session
// The sign-in session lives in an HttpOnly cookie the page cannot read. The
// short access token is kept in memory only (App state) and renewed from the
// cookie through /auth/refresh. Requests that get 401 renew once and retry.

const SESSION_HEADERS = { 'X-CQI-Request': '1' };

/** POST to /auth/refresh or /auth/logout with the session cookie. */
export async function sessionCall(path) {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: SESSION_HEADERS
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(errorMessage(data, response.status), response.status, data);
  return data;
}

let refreshHandler = null;
let refreshing = null;

/** App registers how a renewed token is stored; it returns the new token or null. */
export function setRefreshHandler(handler) {
  refreshHandler = handler;
}

/** Renews the access token once, however many requests ask at the same time. */
export function refreshAccessToken() {
  if (!refreshHandler) return Promise.resolve(null);
  if (!refreshing) {
    refreshing = Promise.resolve()
      .then(() => refreshHandler())
      .catch(() => null)
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

/**
 * Call the backend API.
 *
 * @param {string} path - Path after /api, e.g. '/cqi/plans'.
 * @param {object} [options] - fetch options plus:
 *   token: access token to send as a Bearer header;
 *   onUnauthorized: called when an authenticated request gets 401.
 *   A plain object body is sent as JSON.
 *   as: 'blob' to get a file back instead of JSON.
 * @returns {Promise<any>} Parsed JSON, text, or null for empty responses.
 */
export async function apiRequest(path, options = {}) {
  const { token, onUnauthorized, body, headers, retried, as, ...init } = options;
  const hasBody = body !== undefined && body !== null;

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    body: hasBody && typeof body !== 'string' ? JSON.stringify(body) : body
  });

  if (response.status === 401 && token) {
    // The access token ran out or was refused: renew it from the session
    // cookie once and try again before giving up.
    if (!retried) {
      const fresh = await refreshAccessToken();
      if (fresh) return apiRequest(path, { ...options, token: fresh, retried: true });
    }
    onUnauthorized?.();
    throw new ApiError('Your session has expired. Please sign in again.', 401);
  }

  // as: 'blob' returns a file (a photo or PDF) to show with URL.createObjectURL.
  if (as === 'blob' && response.ok) return response.blob();

  const contentType = response.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null);

  if (!response.ok) {
    throw new ApiError(errorMessage(data, response.status), response.status, data);
  }

  return data === '' ? null : data;
}

/**
 * React hook returning an api(path, options) function bound to the
 * signed-in user's token and session-expiry handler.
 */
export function useApi(token, onUnauthorized) {
  return useCallback(
    (path, options = {}) => apiRequest(path, { ...options, token, onUnauthorized }),
    [token, onUnauthorized]
  );
}
