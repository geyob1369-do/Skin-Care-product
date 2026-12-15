// API base URL configuration.
//
// The default "/api" works with the local development server, which serves
// this dashboard and forwards /api requests to the backend on the same origin.
// In production, put the dashboard behind a reverse proxy that serves /api on
// the same origin, or set window.ADMIN_CONFIG = { apiBaseUrl: "https://..." }
// before this module loads (the backend must then allow that origin with CORS).
function resolveApiBaseUrl() {
  const runtimeConfig =
    typeof window !== 'undefined' && window.ADMIN_CONFIG && typeof window.ADMIN_CONFIG === 'object'
      ? window.ADMIN_CONFIG
      : null;
  const meta = document.querySelector('meta[name="admin-api-base"]');
  const raw = runtimeConfig?.apiBaseUrl || meta?.getAttribute('content') || '/api';
  return String(raw).trim().replace(/\/+$/, '') || '/api';
}

export const API_BASE_URL = resolveApiBaseUrl();
export const APP_NAME = 'Luma Skin Care';
