import { API_BASE_URL } from './config.js';
import { clearSession, getToken } from './session.js';

export class ApiError extends Error {
  constructor(message, status = 0, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

function buildUrl(path, query) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  let url = `${API_BASE_URL}${normalizedPath}`;
  if (query && typeof query === 'object') {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      params.append(key, String(value));
    }
    const queryString = params.toString();
    if (queryString) url += `?${queryString}`;
  }
  return url;
}

async function parseErrorResponse(response) {
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  const backendMessage = data?.error?.message;
  if (typeof backendMessage === 'string' && backendMessage.trim() !== '') {
    return new ApiError(backendMessage, response.status, data);
  }
  const fallbackMessages = {
    400: 'The request was not valid. Check the entered details and try again.',
    401: 'Your session has expired. Sign in again.',
    403: 'You do not have permission to do that.',
    404: 'The requested item was not found.',
    409: 'That action conflicts with the current state. Refresh and try again.',
    429: 'Too many attempts. Wait a moment and try again.',
    500: 'The server could not complete the request. Try again.',
    503: 'The service is temporarily unavailable. Try again shortly.',
  };
  return new ApiError(
    fallbackMessages[response.status] || `Request failed with status ${response.status}.`,
    response.status,
    data
  );
}

async function request(path, { method = 'GET', body, formData, query, auth = true, responseType = 'json' } = {}) {
  const headers = { Accept: responseType === 'blob' ? '*/*' : 'application/json' };
  let payload;

  if (auth) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  if (formData !== undefined) {
    // Let the browser set the multipart boundary header.
    payload = formData;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers,
      body: payload,
    });
  } catch {
    throw new ApiError(
      'Cannot reach the server. Check that the backend is running and try again.',
      0
    );
  }

  if (!response.ok) {
    const error = await parseErrorResponse(response);
    if (auth && (response.status === 401 || response.status === 403)) {
      clearSession();
      window.dispatchEvent(
        new CustomEvent('admin-session-expired', {
          detail: {
            message:
              response.status === 401
                ? 'Your session has expired. Sign in again.'
                : 'Your admin session is no longer active. Sign in again.',
          },
        })
      );
    }
    throw error;
  }

  if (responseType === 'blob') {
    return response.blob();
  }

  if (response.status === 204) {
    return null;
  }

  try {
    return await response.json();
  } catch {
    throw new ApiError('The server returned an unreadable response.', response.status);
  }
}

export const api = {
  get(path, options = {}) {
    return request(path, { ...options, method: 'GET' });
  },
  post(path, body, options = {}) {
    return request(path, { ...options, method: 'POST', body });
  },
  patch(path, body, options = {}) {
    return request(path, { ...options, method: 'PATCH', body });
  },
  getBlob(path, options = {}) {
    return request(path, { ...options, method: 'GET', responseType: 'blob' });
  },
  upload(path, formData, options = {}) {
    return request(path, { ...options, method: 'POST', formData });
  },
  delete(path, options = {}) {
    return request(path, { ...options, method: 'DELETE' });
  },
};
