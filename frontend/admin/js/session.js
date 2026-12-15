// In-memory admin session.
//
// The backend issues an admin JWT in the login response and has no HttpOnly
// cookie session endpoints. To avoid persisting a bearer token in
// localStorage or sessionStorage, the token lives only in this module's
// memory. A full page refresh or a closed tab therefore ends the session.

let token = null;
let admin = null;

export function setSession({ token: nextToken, admin: nextAdmin }) {
  token = typeof nextToken === 'string' && nextToken ? nextToken : null;
  admin = nextAdmin && typeof nextAdmin === 'object' ? nextAdmin : null;
}

export function updateAdmin(nextAdmin) {
  admin = nextAdmin && typeof nextAdmin === 'object' ? nextAdmin : null;
  window.dispatchEvent(new CustomEvent('admin-session-updated'));
}

export function clearSession() {
  token = null;
  admin = null;
}

export function getToken() {
  return token;
}

export function getAdmin() {
  return admin;
}

export function isAuthenticated() {
  return Boolean(token);
}
