import { renderCategoriesPage } from './pages/categories.js';
import { renderDashboardPage } from './pages/dashboard.js';
import { renderOrdersPage } from './pages/orders.js';
import { renderPlaceholderPage } from './pages/placeholder.js';
import { renderProductsPage } from './pages/products.js';

// All sidebar sections are listed so the navigation structure is complete.
// Sections without an implemented page yet use an honest placeholder and will
// be connected to the real backend in the next steps.
export const NAV_GROUPS = [
  {
    label: 'Overview',
    items: [
      {
        path: '/dashboard',
        label: 'Overview',
        icon: 'dashboard',
        render: renderDashboardPage,
      },
    ],
  },
  {
    label: 'Catalog',
    items: [
      {
        path: '/products',
        label: 'Products',
        icon: 'products',
        render: renderProductsPage,
        summary: 'Product listing, search, details, create, edit and activation.'
      },
      {
        path: '/categories',
        label: 'Categories',
        icon: 'categories',
        render: renderCategoriesPage,
        summary: 'Read-only category listing from the public categories endpoint.'
      },
      {
        path: '/inventory',
        label: 'Inventory',
        icon: 'inventory',
        planned: true,
        summary: 'Current stock, stock adjustments and adjustment history.',
      },
    ],
  },
  {
    label: 'Sales',
    items: [
      {
        path: '/orders',
        label: 'Orders',
        icon: 'orders',
        render: renderOrdersPage,
        summary: 'Search, filter, inspect and manage orders, payments and fulfilment status.'
      },
      {
        path: '/payments',
        label: 'Payments',
        icon: 'payments',
        planned: true,
        summary: 'Manual payment review, receipts, approvals and rejections.',
      },
      {
        path: '/bank-accounts',
        label: 'Bank Accounts',
        icon: 'bank',
        planned: true,
        summary: 'Bank account listing, creation, editing and status.',
      },
      {
        path: '/reconciliation',
        label: 'Reconciliation',
        icon: 'reconciliation',
        planned: true,
        summary: 'Payment reconciliation issues and resolution notes.',
      },
    ],
  },
  {
    label: 'People & account',
    items: [
      {
        path: '/customers',
        label: 'Customers',
        icon: 'customers',
        planned: true,
        summary: 'Customer overview using the backend endpoints that exist.',
      },
      {
        path: '/profile',
        label: 'Admin Profile',
        icon: 'profile',
        planned: true,
        summary: 'Your admin profile, account status and logout.',
      },
    ],
  },
];

export const ROUTES = NAV_GROUPS.flatMap((group) =>
  group.items.map((item) => ({
    ...item,
    group: group.label,
    render: item.render || renderPlaceholderPage,
    planned: Boolean(item.planned),
  }))
);

export const DEFAULT_ROUTE = '/dashboard';
export const LOGIN_ROUTE = '/login';

export function parseHash() {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw) return '';
  const path = raw.split('?')[0];
  return path.startsWith('/') ? path : `/${path}`;
}

// Optional query string after the route path, for example
// #/orders?status=pending or #/orders?paymentStatus=under_review.
export function parseHashQuery() {
  const raw = window.location.hash.replace(/^#/, '');
  const queryIndex = raw.indexOf('?');
  if (queryIndex === -1) return {};
  const params = new URLSearchParams(raw.slice(queryIndex + 1));
  const query = {};
  for (const [key, value] of params.entries()) {
    if (!(key in query)) query[key] = value;
  }
  return query;
}

export function resolveRoute(path) {
  return ROUTES.find((route) => route.path === path) || null;
}

export function navigate(path, { replace = false } = {}) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const target = `#${normalized}`;
  if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  if (replace) {
    window.history.replaceState(null, '', target);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = target;
  }
}
