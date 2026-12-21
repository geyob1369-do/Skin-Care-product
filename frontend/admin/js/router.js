import { renderBankAccountsPage } from './pages/bank-accounts.js';
import { renderCategoriesPage } from './pages/categories.js';
import { renderCustomersPage } from './pages/customers.js';
import { renderDashboardPage } from './pages/dashboard.js';
import { renderInventoryPage } from './pages/inventory.js';
import { renderOrdersPage } from './pages/orders.js';
import { renderPaymentsPage } from './pages/payments.js';
import { renderPlaceholderPage } from './pages/placeholder.js';
import { renderProductsPage } from './pages/products.js';
import { renderProfilePage } from './pages/profile.js';
import { renderReconciliationPage } from './pages/reconciliation.js';

// Every sidebar section is connected to a real backend-backed page.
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
        summary: 'Product listing, search, details, create, edit, images, stock and activation.'
      },
      {
        path: '/categories',
        label: 'Categories',
        icon: 'categories',
        render: renderCategoriesPage,
        summary: 'Create, edit and delete product categories.'
      },
      {
        path: '/inventory',
        label: 'Inventory',
        icon: 'inventory',
        render: renderInventoryPage,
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
        render: renderPaymentsPage,
        summary: 'Manual payment review, receipts, approvals, simulated payments and payment records.',
      },
      {
        path: '/bank-accounts',
        label: 'Bank Accounts',
        icon: 'bank',
        render: renderBankAccountsPage,
        summary: 'Bank account listing, creation, editing and status.',
      },
      {
        path: '/reconciliation',
        label: 'Reconciliation',
        icon: 'reconciliation',
        render: renderReconciliationPage,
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
        render: renderCustomersPage,
        summary: 'Customer accounts, saved delivery addresses and order history.',
      },
      {
        path: '/profile',
        label: 'Admin Profile',
        icon: 'profile',
        render: renderProfilePage,
        summary: 'Your admin profile, account status and other admin accounts.',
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
