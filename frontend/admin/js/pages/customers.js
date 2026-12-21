import { api } from '../api.js';
import {
  emptyState,
  icon,
  loadingState,
  openModal,
  pageHeading,
  renderErrorState,
  renderPagination,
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

const PAGE_LIMIT = 10;

function detailItem(label, valueHtml) {
  return `
    <div class="detail-item">
      <div class="detail-item__label">${escapeHtml(label)}</div>
      <div class="detail-item__value">${valueHtml}</div>
    </div>`;
}

function customersTable(customers) {
  return `
    <div class="table-wrap">
      <table class="data-table" aria-label="Customers">
        <thead>
          <tr>
            <th scope="col">Customer</th>
            <th scope="col">Phone</th>
            <th scope="col" class="cell-nowrap">Joined</th>
            <th scope="col" class="cell-right">Orders</th>
            <th scope="col" class="cell-right">Order value (non-cancelled)</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${customers
            .map(
              (customer) => `
                <tr>
                  <td>
                    <div class="cell-strong">${escapeHtml(customer.fullName)}</div>
                    <div class="cell-sub">${escapeHtml(customer.email)}</div>
                  </td>
                  <td class="cell-nowrap">${escapeHtml(customer.phone || '—')}</td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(customer.createdAt))}</td>
                  <td class="cell-right cell-nowrap">${escapeHtml(formatNumber(customer.orderCount ?? 0))}</td>
                  <td class="cell-right cell-nowrap cell-strong">${escapeHtml(formatMoney(customer.totalSpent, 'ETB'))}</td>
                  <td class="cell-actions">
                    <button type="button" class="btn btn--secondary btn--sm" data-action="view" data-id="${escapeHtml(customer.id)}">
                      ${icon('eye', 15)}<span>View</span>
                    </button>
                  </td>
                </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
}

function openCustomerDetails(customerId) {
  const content = document.createElement('div');
  content.className = 'modal-content-stack';
  const modal = openModal({
    title: `Customer #${customerId}`,
    subtitle: 'Loading customer details…',
    content,
    size: 'lg',
  });

  function render(data) {
    const customer = data.customer || {};
    const addresses = Array.isArray(data.addresses) ? data.addresses : [];
    const orders = Array.isArray(data.orders) ? data.orders : [];
    modal.setTitle(customer.fullName || 'Customer details', customer.email || `Customer #${customer.id}`);

    content.innerHTML = `
      <div class="detail-section">
        <h3 class="detail-section__title">${icon('customers', 18)} Customer information</h3>
        <div class="detail-grid detail-grid--three">
          ${detailItem('Full name', escapeHtml(customer.fullName || '—'))}
          ${detailItem('Email', escapeHtml(customer.email || '—'))}
          ${detailItem('Phone number', escapeHtml(customer.phone || '—'))}
          ${detailItem('Customer ID', `#${escapeHtml(customer.id)}`)}
          ${detailItem('Joined', escapeHtml(formatDateTime(customer.createdAt)))}
          ${detailItem('Last updated', escapeHtml(formatDateTime(customer.updatedAt)))}
          ${detailItem('Orders', escapeHtml(formatNumber(customer.orderCount ?? 0)))}
          ${detailItem('Non-cancelled order value', escapeHtml(formatMoney(customer.totalSpent, 'ETB')))}
        </div>
      </div>

      <div class="detail-section">
        <h3 class="detail-section__title">${icon('orders', 18)} Saved delivery addresses (${addresses.length})</h3>
        ${
          addresses.length
            ? addresses
                .map(
                  (address) => `
                    <article class="payment-card">
                      <div class="payment-card__head">
                        <div class="cell-strong">${escapeHtml(address.label || 'Address')} ${address.isDefault ? '<span class="badge badge--green">Default</span>' : ''}</div>
                        <span class="muted">${escapeHtml(address.recipientName)} · ${escapeHtml(address.phone)}</span>
                      </div>
                      <div class="cell-sub">${escapeHtml(address.address)}, ${escapeHtml(address.subcity)}, ${escapeHtml(address.woreda)}, ${escapeHtml(address.city)}, ${escapeHtml(address.region)}</div>
                      ${address.instructions ? `<div class="cell-sub">Instructions: ${escapeHtml(address.instructions)}</div>` : ''}
                    </article>`
                )
                .join('')
            : '<p class="muted">No saved addresses yet. Checkout delivery details are stored on each order.</p>'
        }
      </div>

      <div class="detail-section">
        <h3 class="detail-section__title">${icon('orders', 18)} Orders (${orders.length})</h3>
        ${
          orders.length
            ? `<div class="table-wrap">
                <table class="data-table data-table--compact" aria-label="Customer orders">
                  <thead>
                    <tr>
                      <th scope="col">Order</th>
                      <th scope="col" class="cell-nowrap">Placed</th>
                      <th scope="col">Order status</th>
                      <th scope="col">Payment</th>
                      <th scope="col" class="cell-right">Total</th>
                      <th scope="col" class="cell-actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${orders
                      .map((order) => {
                        const payment = order.payment;
                        const paymentText = payment
                          ? `${formatStatus(payment.paymentMethod)}${payment.provider === 'simulated' ? ' (SIMULATED DEMO)' : ''}`
                          : 'No payment';
                        return `
                          <tr>
                            <td><div class="cell-strong cell-nowrap">${escapeHtml(order.orderReference)}</div></td>
                            <td class="cell-nowrap">${escapeHtml(formatDateTime(order.createdAt))}</td>
                            <td>${statusBadge(order.status)}</td>
                            <td>
                              <div class="cell-sub">${escapeHtml(paymentText)}</div>
                              ${payment ? statusBadge(payment.status) : ''}
                            </td>
                            <td class="cell-right cell-nowrap cell-strong">${escapeHtml(formatMoney(order.total, order.currency || 'ETB'))}</td>
                            <td class="cell-actions">
                              <a class="btn btn--ghost btn--sm" href="#/orders?search=${encodeURIComponent(order.orderReference)}" data-close-modal>${icon('eye', 15)}<span>Open in Orders</span></a>
                            </td>
                          </tr>`;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : '<p class="muted">This customer has not placed any orders yet.</p>'
        }
      </div>

      <div class="modal-footer-actions">
        <button type="button" class="btn btn--secondary" data-action="close">Close</button>
      </div>`;

    content.querySelector('[data-action="close"]').addEventListener('click', () => modal.close('close'));
    content.querySelectorAll('[data-close-modal]').forEach((link) => {
      link.addEventListener('click', () => modal.close('navigate'));
    });
  }

  async function load() {
    content.innerHTML = loadingState('Loading customer details…');
    try {
      const data = await api.get(`/admin/customers/${customerId}`);
      if (!content.isConnected) return;
      render(data);
    } catch (error) {
      if (!content.isConnected) return;
      renderErrorState(content, error?.message || 'Could not load customer details.', () => load());
    }
  }
  load();
}

export async function renderCustomersPage(container) {
  container.innerHTML = `
    ${pageHeading({
      title: 'Customers',
      description: 'View registered customer accounts, their saved delivery addresses and their order history.',
      actionsHtml: `<button type="button" class="btn btn--secondary" id="customers-refresh">${icon('refresh', 16)}<span>Refresh</span></button>`,
    })}
    <div class="toolbar toolbar--card" role="search" aria-label="Customer filters">
      <div class="toolbar__search search-field">
        <span class="search-field__icon">${icon('search', 18)}</span>
        <label class="sr-only" for="customers-search">Search customers</label>
        <input id="customers-search" class="input" type="search" autocomplete="off" placeholder="Search by name, email or phone…">
      </div>
      <div class="toolbar__actions">
        <button type="button" class="btn btn--ghost" id="customers-clear">${icon('close', 16)}<span>Clear search</span></button>
      </div>
    </div>
    <div class="card card--flush">
      <div id="customers-results">${loadingState('Loading customers…')}</div>
      <div id="customers-pagination" class="pagination"></div>
    </div>`;

  const results = container.querySelector('#customers-results');
  const paginationEl = container.querySelector('#customers-pagination');
  const searchInput = container.querySelector('#customers-search');
  const clearButton = container.querySelector('#customers-clear');
  const refreshButton = container.querySelector('#customers-refresh');
  const state = { page: 1, search: '', seq: 0 };
  let searchTimer = null;

  async function load() {
    const seq = ++state.seq;
    results.innerHTML = loadingState('Loading customers…');
    paginationEl.innerHTML = '';
    try {
      const data = await api.get('/admin/customers', {
        query: { page: state.page, limit: PAGE_LIMIT, search: state.search || undefined },
      });
      if (seq !== state.seq || !results.isConnected) return;
      const customers = Array.isArray(data?.customers) ? data.customers : [];
      if (!customers.length) {
        results.innerHTML = state.search
          ? emptyState({
              iconName: 'search',
              title: 'No customers match your search',
              message: 'Try a different name, email or phone number.',
              actionHtml: '<button type="button" class="btn btn--secondary" data-action="clear">Clear search</button>',
            })
          : emptyState({
              iconName: 'customers',
              title: 'No customers yet',
              message: 'Customers appear here after they register in the Android app.',
            });
        return;
      }
      results.innerHTML = customersTable(customers);
      renderPagination(paginationEl, data.pagination, (nextPage) => {
        state.page = nextPage;
        load();
      });
    } catch (error) {
      if (seq !== state.seq || !results.isConnected) return;
      results.innerHTML = '';
      renderErrorState(results, error?.message || 'Could not load customers.', () => load());
    }
  }

  results.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    if (target.dataset.action === 'clear') {
      searchInput.value = '';
      state.search = '';
      state.page = 1;
      load();
      return;
    }
    if (target.dataset.action === 'view') {
      const id = Number(target.dataset.id);
      if (Number.isInteger(id) && id > 0) openCustomerDetails(id);
    }
  });
  searchInput.addEventListener('input', () => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const next = searchInput.value.trim();
      if (next === state.search) return;
      state.search = next;
      state.page = 1;
      load();
    }, 350);
  });
  clearButton.addEventListener('click', () => {
    searchInput.value = '';
    state.search = '';
    state.page = 1;
    load();
  });
  refreshButton.addEventListener('click', async () => {
    setButtonBusy(refreshButton, true, 'Refreshing…');
    await load();
    if (refreshButton.isConnected) setButtonBusy(refreshButton, false);
  });

  await load();
}
