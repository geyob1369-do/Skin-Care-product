import { api, ApiError } from './api.js';
import { clearSession, getAdmin, setSession, updateAdmin } from './session.js';

export async function loginAdmin(email, password) {
  const data = await api.post(
    '/admin/auth/login',
    { email, password },
    { auth: false }
  );
  if (!data || typeof data.token !== 'string' || !data.admin) {
    throw new ApiError('The server returned an invalid login response.', 0);
  }
  setSession({ token: data.token, admin: data.admin });
  window.dispatchEvent(new CustomEvent('admin-session-updated'));
  return data.admin;
}

export async function refreshCurrentAdmin() {
  const data = await api.get('/admin/auth/me');
  if (!data?.admin) {
    throw new ApiError('The server returned an invalid admin profile response.', 0);
  }
  updateAdmin(data.admin);
  return data.admin;
}

export function logoutAdmin() {
  clearSession();
  window.dispatchEvent(new CustomEvent('admin-session-updated'));
}

export { getAdmin };
