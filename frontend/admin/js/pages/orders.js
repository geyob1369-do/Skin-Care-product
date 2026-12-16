import { api } from '../api.js';
import {
  emptyState,
  icon,
  loadingState,
  pageHeading,
  renderErrorState,
  setButtonBusy,
  showToast,
} from '../ui.js';
import {
  escapeHtml,
  formatDateTime,
  formatMoney,
  formatNumber,
  statusBadge,
} from '../utils.js';

const AVAILABLE_ITEMS = [
  'A read-only list of the 10 newest orders from the admin dashboard summary endpoint.',
  'Order number, customer name, order date, total amount in ETB and order status.',
  'A Refresh button that loads the latest summary data from the backend.',
];

const BLOCKED_ITEMS = [
  'Search by order number or customer name.',
  'Filters for order status or payment status.',
  'Pagination across all orders. Only the 10 newest orders are returned by the summary endpoint.',
  'Order details: customer information, delivery address, ordered products, quantities, unit prices, subtotal, delivery fee, total and payment information.',
  'Order actions such as status changes. The backend has no admin order action endpoints.',
];

function scopeCard({ iconName, title, items }) {
  return `
    <section class="card">
      <div class="card__body">
        <div class="detail-section">
          <h3 class="detail-section__title">${icon(iconName, 18)} ${escapeHtml(title)}</h3>
          <ul class="plain-list">
            ${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>
      </div>
    </section>`;
}

function recentOrdersTable(orders, currency) {
  return `
    <div class="table-wrap">
      <table class="data-table" aria-label="Recent orders">
        <thead>
          <tr>
            <th scope="col">Order</th>
            <th scope="col">Customer</th>
            <th scope="col">Order date</th>
            <th scope="col" class="cell-right">Total</th>
            <th scope="col">Payment status</th>
            <th scope="col">Order status</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${orders
            .map((order) => {
              const customerName = order?.customer?.fullName || 'Customer';
              const customerEmail = order?.customer?.email || '';
              return `
                <tr>
                  <td class="cell-strong cell-nowrap">#${escapeHtml(order.id)}</td>
                  <td>
                    <div class="cell-strong">${escapeHtml(customerName)}</div>
                    ${customerEmail ? `<div class="cell-sub">${escapeHtml(customerEmail)}</div>` : ''}
                  </td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(order.createdAt))}</td>
                  <td class="cell-right cell-nowrap">${escapeHtml(formatMoney(order.total, order.currency || currency))}</td>
                  <td>
                    <span class="muted" title="The admin dashboard summary does not include payment status for each order.">Not included</span>
                  </td>
                  <td>${statusBadge(order.status)}</td>
                  <td class="cell-actions">
                    <span class="muted" title="No admin order details or order action endpoint exists.">Unavailable</span>
                  </td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
}

function parseSummary(data) {
  if (
    !data ||
    typeof data !== 'object' ||
    !Array.isArray(data.recentOrders) ||
    !data.summary ||
    typeof data.summary !== 'object'
  ) {
    throw new Error('The server returned an invalid orders response.');
  }

  const orders = data.recentOrders;
  const currency = typeof data.summary.currency === 'string' && data.summary.currency.trim()
    ? data.summary.currency.trim()
    : 'ETB';
  const rawTotal = Number(data.summary.totalOrders);
  const totalOrders =
    Number.isFinite(rawTotal) && rawTotal >= 0 ? rawTotal : orders.length;

  return { orders, currency, totalOrders };
}

export async function renderOrdersPage(container) {
  container.innerHTML = `
    ${pageHeading({
      title: 'Orders',
      description: 'View the newest orders returned by the admin dashboard summary. Full order management is blocked by missing admin endpoints.',
      actionsHtml: `<button type="button" class="btn btn--secondary" id="orders-refresh">${icon('refresh', 16)}<span>Refresh</span></button>`,
    })}

    <div class="info-banner info-banner--warning" role="note">
      ${icon('lock', 18)}
      <div>
        <strong>Full orders management is not available.</strong>
        The backend has no admin order endpoints. This page does not call customer order endpoints. It only shows the read-only recent orders from the admin dashboard summary. Search, filters, pagination, order details and order actions are unavailable until the backend adds admin order support.
      </div>
    </div>

    <div class="card card--flush" aria-labelledby="orders-recent-title">
      <div class="card__header">
        <div>
          <h3 class="card__title" id="orders-recent-title">Recent orders</h3>
          <p class="card__subtitle">The 10 newest orders from the admin dashboard summary endpoint. This list is read-only.</p>
        </div>
        <span id="orders-count" class="muted"></span>
      </div>
      <div id="orders-content">${loadingState('Loading recent orders…')}</div>
    </div>

    <div class="dashboard-grid">
      ${scopeCard({
        iconName: 'check',
        title: 'Available on this page',
        items: AVAILABLE_ITEMS,
      })}
      ${scopeCard({
        iconName: 'lock',
        title: 'Blocked by missing admin endpoints',
        items: BLOCKED_ITEMS,
      })}
    </div>`;

  const content = container.querySelector('#orders-content');
  const refreshButton = container.querySelector('#orders-refresh');
  const countEl = container.querySelector('#orders-count');

  const state = {
    orders: [],
    currency: 'ETB',
    totalOrders: 0,
    requestSeq: 0,
  };

  function renderOrders() {
    const { orders, currency, totalOrders } = state;

    if (!orders.length) {
      countEl.textContent = totalOrders > 0 ? `${formatNumber(totalOrders)} total orders` : '';
      content.innerHTML = emptyState({
        iconName: 'orders',
        title: totalOrders > 0 ? 'No recent orders returned' : 'No orders yet',
        message:
          totalOrders > 0
            ? 'The admin summary returned no recent order rows. Refresh to try again.'
            : 'No customer orders exist yet. The newest orders will appear here when customers place them.',
      });
      return;
    }

    countEl.textContent =
      totalOrders > orders.length
        ? `Showing ${formatNumber(orders.length)} newest of ${formatNumber(totalOrders)} total orders`
        : `${formatNumber(totalOrders)} total ${totalOrders === 1 ? 'order' : 'orders'}`;
    content.innerHTML = recentOrdersTable(orders, currency);
  }

  async function loadOrders({ isRefresh = false } = {}) {
    const seq = ++state.requestSeq;
    let succeeded = false;

    if (isRefresh) {
      setButtonBusy(refreshButton, true, 'Refreshing…');
    } else {
      content.innerHTML = loadingState('Loading recent orders…');
      content.setAttribute('aria-busy', 'true');
    }

    try {
      const data = await api.get('/admin/dashboard/summary');
      if (seq !== state.requestSeq || !content.isConnected) return false;
      const parsed = parseSummary(data);
      state.orders = parsed.orders;
      state.currency = parsed.currency;
      state.totalOrders = parsed.totalOrders;
      renderOrders();
      succeeded = true;
    } catch (error) {
      if (seq !== state.requestSeq || !content.isConnected) return false;
      countEl.textContent = '';
      renderErrorState(content, error?.message || 'Could not load recent orders.', () =>
        loadOrders()
      );
    } finally {
      if (seq === state.requestSeq) {
        if (refreshButton.isConnected) setButtonBusy(refreshButton, false);
        if (content.isConnected) content.removeAttribute('aria-busy');
      }
    }
    return succeeded;
  }

  refreshButton.addEventListener('click', async () => {
    const ok = await loadOrders({ isRefresh: true });
    if (ok) showToast('Recent orders refreshed.', 'info');
  });

  await loadOrders();
}
