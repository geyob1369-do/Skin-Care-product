import { api } from '../api.js';
import {
  emptyState,
  icon,
  loadingState,
  pageHeading,
  renderErrorState,
  setButtonBusy,
} from '../ui.js';
import {
  escapeHtml,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatStatus,
  statusBadge,
} from '../utils.js';

function summaryCard({ label, value, meta = '', iconName = 'info', variant = '' }) {
  return `
    <article class="kpi-card${variant ? ` kpi-card--${variant}` : ''}">
      <div class="kpi-card__top">
        <span class="kpi-card__label">${escapeHtml(label)}</span>
        <span class="kpi-card__icon">${icon(iconName, 18)}</span>
      </div>
      <p class="kpi-card__value">${escapeHtml(value)}</p>
      ${meta ? `<p class="kpi-card__meta">${meta}</p>` : ''}
    </article>`;
}

function recentOrdersTable(orders, currency) {
  if (!orders.length) {
    return emptyState({
      iconName: 'orders',
      title: 'No orders yet',
      message: 'New customer orders will appear here as soon as they are placed.',
    });
  }

  return `
    <div class="table-wrap">
      <table class="data-table data-table--compact">
        <thead>
          <tr>
            <th scope="col">Order</th>
            <th scope="col">Customer</th>
            <th scope="col">Status</th>
            <th scope="col" class="cell-right">Total</th>
            <th scope="col" class="cell-nowrap">Placed</th>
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
                  <td>${statusBadge(order.status)}</td>
                  <td class="cell-right cell-nowrap">${escapeHtml(formatMoney(order.total, order.currency || currency))}</td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(order.createdAt))}</td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
}

function recentPaymentsTable(payments, currency) {
  if (!payments.length) {
    return emptyState({
      iconName: 'payments',
      title: 'No payment activity yet',
      message: 'New payment attempts and reviews will appear here.',
    });
  }

  return `
    <div class="table-wrap">
      <table class="data-table data-table--compact">
        <thead>
          <tr>
            <th scope="col">Payment</th>
            <th scope="col">Customer</th>
            <th scope="col">Method</th>
            <th scope="col">Status</th>
            <th scope="col" class="cell-right">Amount</th>
            <th scope="col" class="cell-nowrap">Created</th>
          </tr>
        </thead>
        <tbody>
          ${payments
            .map((payment) => {
              const customerName = payment?.customer?.fullName || 'Customer';
              const customerEmail = payment?.customer?.email || '';
              return `
                <tr>
                  <td>
                    <div class="cell-strong cell-nowrap">#${escapeHtml(payment.id)}</div>
                    <div class="cell-sub cell-nowrap">Order #${escapeHtml(payment.orderId)}</div>
                  </td>
                  <td>
                    <div class="cell-strong">${escapeHtml(customerName)}</div>
                    ${customerEmail ? `<div class="cell-sub">${escapeHtml(customerEmail)}</div>` : ''}
                  </td>
                  <td class="cell-nowrap">${escapeHtml(formatStatus(payment.paymentMethod))}</td>
                  <td>${statusBadge(payment.status)}</td>
                  <td class="cell-right cell-nowrap">${escapeHtml(formatMoney(payment.amount, payment.currency || currency))}</td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(payment.createdAt))}</td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
}

function renderSummary(data) {
  const summary = data?.summary && typeof data.summary === 'object' ? data.summary : {};
  const recentOrders = Array.isArray(data?.recentOrders) ? data.recentOrders : [];
  const recentPayments = Array.isArray(data?.recentPaymentActivity) ? data.recentPaymentActivity : [];
  const currency = summary.currency || 'ETB';

  return `
    <div class="stack">
      <section class="kpi-grid" aria-label="Store summary">
        ${summaryCard({
          label: 'Verified revenue',
          value: formatMoney(summary.verifiedRevenue, currency),
          meta: `<strong>${escapeHtml(formatNumber(summary.verifiedPaidOrders ?? 0))}</strong> verified paid orders`,
          iconName: 'payments',
          variant: 'feature',
        })}
        ${summaryCard({
          label: 'Awaiting review',
          value: formatNumber(summary.paymentsAwaitingReview ?? 0),
          meta: 'Manual bank transfers waiting for a decision',
          iconName: 'receipt',
          variant: 'terracotta',
        })}
        ${summaryCard({
          label: 'Total orders',
          value: formatNumber(summary.totalOrders ?? 0),
          meta: `<strong>${escapeHtml(formatNumber(summary.ordersPendingPayment ?? 0))}</strong> pending payment`,
          iconName: 'orders',
        })}
        ${summaryCard({
          label: 'Total products',
          value: formatNumber(summary.totalProducts ?? 0),
          meta: `<strong>${escapeHtml(formatNumber(summary.activeProducts ?? 0))}</strong> active in the catalog`,
          iconName: 'products',
        })}
        ${summaryCard({
          label: 'Total customers',
          value: formatNumber(summary.totalCustomers ?? 0),
          meta: 'Registered customer accounts',
          iconName: 'customers',
        })}
        ${summaryCard({
          label: 'Pending payments',
          value: formatNumber(summary.pendingPayments ?? 0),
          meta: 'Payments started but not confirmed',
          iconName: 'payments',
        })}
        ${summaryCard({
          label: 'Open reconciliation issues',
          value: formatNumber(summary.openReconciliationIssues ?? 0),
          meta: 'Payments that need a manual decision',
          iconName: 'reconciliation',
        })}
        ${summaryCard({
          label: 'Orders pending payment',
          value: formatNumber(summary.ordersPendingPayment ?? 0),
          meta: 'Orders waiting for a verified payment',
          iconName: 'orders',
        })}
      </section>

      <div class="dashboard-grid">
        <section class="card card--flush" aria-labelledby="recent-orders-title">
          <div class="dashboard-card__header">
            <div>
              <h3 class="card__title" id="recent-orders-title">Recent orders</h3>
              <p class="card__subtitle">The 10 newest orders from the store backend.</p>
            </div>
          </div>
          ${recentOrdersTable(recentOrders, currency)}
        </section>

        <section class="card card--flush" aria-labelledby="recent-payments-title">
          <div class="dashboard-card__header">
            <div>
              <h3 class="card__title" id="recent-payments-title">Recent payment activity</h3>
              <p class="card__subtitle">The 10 newest payment records from the store backend.</p>
            </div>
          </div>
          ${recentPaymentsTable(recentPayments, currency)}
        </section>
      </div>
    </div>`;
}

export async function renderDashboardPage(container) {
  container.innerHTML = `
    ${pageHeading({
      title: 'Store overview',
      description: 'Live figures from the Luma Botanics backend. Revenue counts only orders with a verified paid payment.',
      actionsHtml: `<button type="button" class="btn btn--secondary" id="dashboard-refresh">${icon('refresh', 16)}<span>Refresh</span></button>`,
    })}
    <div id="dashboard-updated" class="cluster cluster--between"></div>
    <div id="dashboard-content">${loadingState('Loading your store overview…')}</div>`;

  const refreshButton = container.querySelector('#dashboard-refresh');
  const content = container.querySelector('#dashboard-content');
  const updated = container.querySelector('#dashboard-updated');
  let loading = false;

  async function load({ isRefresh = false } = {}) {
    if (loading) return;
    loading = true;
    refreshButton.disabled = true;

    if (isRefresh) {
      setButtonBusy(refreshButton, true, 'Refreshing…');
    } else {
      content.innerHTML = loadingState('Loading your store overview…');
      content.setAttribute('aria-busy', 'true');
      updated.innerHTML = '';
    }

    try {
      const data = await api.get('/admin/dashboard/summary');
      if (!content.isConnected) return;

      content.innerHTML = renderSummary(data);
      const loadedAt = new Date();
      updated.innerHTML = `<span class="last-updated">${icon('refresh', 14)} Last updated ${escapeHtml(formatDateTime(loadedAt))}</span>`;
    } catch (error) {
      if (!content.isConnected) return;
      updated.innerHTML = '';
      renderErrorState(content, error?.message || 'Could not load the dashboard.', () => load());
    } finally {
      loading = false;
      if (refreshButton.isConnected) {
        if (isRefresh || refreshButton.hasAttribute('aria-busy')) {
          setButtonBusy(refreshButton, false);
        }
        refreshButton.disabled = false;
      }
      if (content.isConnected) content.removeAttribute('aria-busy');
    }
  }

  refreshButton.addEventListener('click', () => load({ isRefresh: true }));
  await load();
}
