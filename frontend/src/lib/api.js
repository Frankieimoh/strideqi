import { useCallback } from 'react';

// One place for the backend address. Set VITE_API_BASE_URL in frontend/.env
// for deployment; the localhost default is for development only.
export const API_BASE =
  import.meta.env?.VITE_API_BASE_URL || 'http://localhost:4000/api';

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

/**
 * Call the backend API.
 *
 * @param {string} path - Path after /api, e.g. '/cqi/plans'.
 * @param {object} [options] - fetch options plus:
 *   token: access token to send as a Bearer header;
 *   onUnauthorized: called when an authenticated request gets 401.
 *   A plain object body is sent as JSON.
 * @returns {Promise<any>} Parsed JSON, text, or null for empty responses.
 */
export async function apiRequest(path, { token, onUnauthorized, body, headers, ...init } = {}) {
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
    onUnauthorized?.();
    throw new ApiError('Your session has expired. Please sign in again.', 401);
  }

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
