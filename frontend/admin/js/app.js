import { logoutAdmin } from './auth.js';
import { renderLoginPage } from './pages/login.js';
import {
  DEFAULT_ROUTE,
  LOGIN_ROUTE,
  NAV_GROUPS,
  navigate,
  parseHash,
  parseHashQuery,
  resolveRoute,
} from './router.js';
import { getAdmin, isAuthenticated } from './session.js';
import {
  closeAllModals,
  confirmDialog,
  icon,
  loadingState,
  renderErrorState,
  showToast,
} from './ui.js';
import { escapeHtml, getInitials } from './utils.js';

const bootScreen = document.getElementById('boot-screen');
const loginView = document.getElementById('login-view');
const shell = document.getElementById('app-shell');
const main = document.getElementById('main-content');
const sidebar = document.getElementById('sidebar');
const sidebarOverlay = document.getElementById('sidebar-overlay');
const menuToggle = document.getElementById('menu-toggle');
const sidebarClose = document.getElementById('sidebar-close');
const pageTitle = document.getElementById('page-title');
const topbarAdmin = document.getElementById('topbar-admin');
const topbarLogout = document.getElementById('topbar-logout');
const sidebarNav = document.getElementById('sidebar-nav');
const sidebarAdmin = document.getElementById('sidebar-admin');

let pendingLoginMessage = '';
let intendedPath = null;

function renderNavigation() {
  sidebarNav.innerHTML = NAV_GROUPS.map(
    (group) => `
      <div class="nav__group" role="group" aria-label="${escapeHtml(group.label)}">
        <p class="nav__group-label">${escapeHtml(group.label)}</p>
        ${group.items
          .map(
            (item) => `
              <a class="nav-link" href="#${item.path}" data-route="${item.path}">
                ${icon(item.icon, 18)}
                <span>${escapeHtml(item.label)}</span>
              </a>`
          )
          .join('')}
      </div>`
  ).join('');
}

function updateNavigationActive(path) {
  sidebarNav.querySelectorAll('.nav-link').forEach((link) => {
    const active = link.dataset.route === path;
    link.classList.toggle('is-active', active);
    if (active) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}

function renderAdminIdentity() {
  const admin = getAdmin();
  if (!admin) {
    topbarAdmin.innerHTML = '';
    sidebarAdmin.innerHTML = '';
    return;
  }

  const displayName = admin.fullName || admin.email || 'Administrator';
  const initials = escapeHtml(getInitials(admin.fullName, admin.email));
  topbarAdmin.innerHTML = `<span class="avatar">${initials}</span><span class="admin-chip__name">${escapeHtml(displayName)}</span>`;
  topbarAdmin.setAttribute('aria-label', `Open admin profile for ${displayName}`);
  sidebarAdmin.innerHTML = `
    <span class="avatar avatar--dark">${initials}</span>
    <div>
      <div class="sidebar__admin-name">${escapeHtml(admin.fullName || 'Administrator')}</div>
      <div class="sidebar__admin-email">${escapeHtml(admin.email || '')}</div>
    </div>`;
}

function openSidebar() {
  sidebar.classList.add('is-open');
  sidebarOverlay.hidden = false;
  menuToggle.setAttribute('aria-expanded', 'true');
  const firstLink = sidebar.querySelector('.nav-link');
  if (firstLink) {
    window.setTimeout(() => firstLink.focus({ preventScroll: true }), 40);
  }
}

function closeSidebar({ returnFocus = false } = {}) {
  const wasOpen = sidebar.classList.contains('is-open');
  sidebar.classList.remove('is-open');
  sidebarOverlay.hidden = true;
  menuToggle.setAttribute('aria-expanded', 'false');
  if (returnFocus && wasOpen) {
    menuToggle.focus({ preventScroll: true });
  }
}

function showLogin(message = '') {
  closeAllModals();
  closeSidebar();
  shell.hidden = true;
  loginView.hidden = false;
  document.title = 'Sign in · Luma Skin Care Seller Dashboard';
  renderLoginPage(loginView, {
    message,
    onSuccess: () => {
      const target =
        intendedPath && intendedPath !== LOGIN_ROUTE && resolveRoute(intendedPath)
          ? intendedPath
          : DEFAULT_ROUTE;
      intendedPath = null;
      pendingLoginMessage = '';
      const admin = getAdmin();
      showToast(`Welcome back, ${admin?.fullName || 'Admin'}.`, 'success');
      navigate(target, { replace: true });
    },
  });
  const emailInput = loginView.querySelector('#login-email');
  if (emailInput) {
    window.setTimeout(() => emailInput.focus({ preventScroll: true }), 40);
  }
}

function mountRoute(route) {
  closeAllModals();
  closeSidebar();
  loginView.hidden = true;
  shell.hidden = false;
  updateNavigationActive(route.path);
  pageTitle.textContent = route.label;
  document.title = `${route.label} · Luma Skin Care Seller Dashboard`;
  renderAdminIdentity();

  const pageRoot = document.createElement('div');
  pageRoot.className = 'page-root';
  main.replaceChildren(pageRoot);
  window.scrollTo({ top: 0, left: 0 });
  main.focus({ preventScroll: true });

  try {
    const result = route.render(pageRoot, { route, navigate, query: parseHashQuery() });
    if (result && typeof result.catch === 'function') {
      result.catch((error) => {
        if (!pageRoot.isConnected) return;
        pageRoot.innerHTML = '';
        renderErrorState(pageRoot, error?.message || 'This page could not be loaded.', () =>
          mountRoute(route)
        );
      });
    }
  } catch (error) {
    pageRoot.innerHTML = '';
    renderErrorState(pageRoot, error?.message || 'This page could not be loaded.', () =>
      mountRoute(route)
    );
  }
}

function handleRoute() {
  const path = parseHash();

  if (!isAuthenticated()) {
    if (path && path !== LOGIN_ROUTE && resolveRoute(path)) {
      intendedPath = path;
    }
    if (path !== LOGIN_ROUTE) {
      navigate(LOGIN_ROUTE, { replace: true });
      return;
    }
    const message = pendingLoginMessage;
    pendingLoginMessage = '';
    showLogin(message);
    return;
  }

  if (!path || path === LOGIN_ROUTE || !resolveRoute(path)) {
    navigate(DEFAULT_ROUTE, { replace: true });
    return;
  }

  mountRoute(resolveRoute(path));
}

async function handleLogout() {
  const confirmed = await confirmDialog({
    title: 'Log out?',
    message: 'You will need to sign in again to open the seller dashboard.',
    confirmLabel: 'Log out',
    cancelLabel: 'Stay signed in',
    tone: 'primary',
  });
  if (!confirmed) return;

  logoutAdmin();
  intendedPath = null;
  pendingLoginMessage = '';
  showToast('You have been logged out.', 'info');
  navigate(LOGIN_ROUTE, { replace: true });
}

function bindEvents() {
  window.addEventListener('hashchange', handleRoute);

  window.addEventListener('admin-session-expired', (event) => {
    closeAllModals();
    pendingLoginMessage =
      event?.detail?.message || 'Your session has expired. Sign in again.';
    if (parseHash() !== LOGIN_ROUTE) {
      navigate(LOGIN_ROUTE, { replace: true });
    } else {
      const message = pendingLoginMessage;
      pendingLoginMessage = '';
      showLogin(message);
    }
  });

  window.addEventListener('admin-session-updated', () => {
    if (isAuthenticated()) {
      renderAdminIdentity();
      updateNavigationActive(parseHash());
    }
  });

  menuToggle.addEventListener('click', openSidebar);
  sidebarClose.addEventListener('click', () => closeSidebar({ returnFocus: true }));
  sidebarOverlay.addEventListener('click', () => closeSidebar({ returnFocus: true }));

  sidebarNav.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('.nav-link') : null;
    if (link) closeSidebar();
  });

  topbarAdmin.addEventListener('click', () => {
    navigate('/profile');
  });

  topbarLogout.addEventListener('click', handleLogout);

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && sidebar.classList.contains('is-open')) {
      closeSidebar({ returnFocus: true });
    }
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 1080 && sidebar.classList.contains('is-open')) {
      closeSidebar();
    }
  });

  // Show a clean leaf placeholder if a product image URL fails to load.
  document.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (target instanceof HTMLImageElement && target.matches('[data-product-image]')) {
        target.hidden = true;
        const fallback = target.parentElement?.querySelector('.product-thumb__fallback');
        if (fallback) fallback.hidden = false;
      }
    },
    true
  );
}

function init() {
  renderNavigation();
  bindEvents();
  handleRoute();
  if (bootScreen) bootScreen.remove();
}

init();
