import { api } from '../api.js';
import {
  confirmDialog,
  emptyState,
  icon,
  loadingState,
  openModal,
  pageHeading,
  renderErrorState,
  renderPagination,
  setButtonBusy,
  setFieldError,
  showToast,
} from '../ui.js';
import {
  escapeHtml,
  formatBytes,
  formatDateTime,
  formatMoney,
  formatStatus,
  statusBadge,
} from '../utils.js';

const PAGE_LIMIT = 10;
const STATUS_OPTIONS = [
  ['pending', 'Pending'],
  ['submitted', 'Submitted'],
  ['under_review', 'Under review'],
  ['paid', 'Paid'],
  ['failed', 'Failed'],
  ['rejected', 'Rejected'],
  ['refunded', 'Refunded'],
];
const METHOD_OPTIONS = [
  ['bank_transfer', 'Bank transfer'],
  ['online_gateway', 'Online payment'],
];
const PROVIDER_OPTIONS = [
  ['simulated', 'Simulated (DEMO)'],
  ['chapa', 'Chapa'],
];
const ACTIVE_REVIEW_STATUSES = ['pending', 'submitted', 'under_review'];

function methodLabel(payment) {
  if (payment.simulated || payment.provider === 'simulated') return 'Simulated online (DEMO)';
  if (payment.provider === 'chapa') return 'Chapa hosted checkout';
  if (payment.paymentMethod === 'bank_transfer') return 'Bank transfer';
  if (payment.paymentMethod === 'online_gateway') return 'Online payment';
  return formatStatus(payment.paymentMethod);
}

function providerBadge(payment) {
  if (payment.simulated || payment.provider === 'simulated') {
    return '<span class="badge badge--terracotta">SIMULATED · DEMO</span>';
  }
  if (payment.provider === 'chapa') {
    return `<span class="badge badge--amber">CHAPA · ${escapeHtml(String(payment.providerMode || 'test').toUpperCase())}</span>`;
  }
  return '';
}

function isChapaPending(payment) {
  return payment.provider === 'chapa' && ['pending', 'under_review'].includes(payment.status);
}

function detailItem(label, valueHtml) {
  return `
    <div class="detail-item">
      <div class="detail-item__label">${escapeHtml(label)}</div>
      <div class="detail-item__value">${valueHtml}</div>
    </div>`;
}

function paymentsTable(payments) {
  return `
    <div class="table-wrap">
      <table class="data-table" aria-label="Payments">
        <thead>
          <tr>
            <th scope="col">Payment</th>
            <th scope="col">Order</th>
            <th scope="col">Customer</th>
            <th scope="col" class="cell-right">Amount</th>
            <th scope="col">Status</th>
            <th scope="col" class="cell-nowrap">Created</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${payments
            .map((payment) => {
              const customer = payment.customer || {};
              const order = payment.order || {};
              return `
                <tr>
                  <td>
                    <div class="cell-strong cell-nowrap">Payment #${escapeHtml(payment.id)}</div>
                    <div class="cell-sub cell-nowrap">${escapeHtml(methodLabel(payment))} ${providerBadge(payment)}</div>
                  </td>
                  <td>
                    <div class="cell-strong cell-nowrap">${escapeHtml(order.orderReference || `#${payment.orderId}`)}</div>
                    <div class="cell-sub">Order status: ${escapeHtml(formatStatus(order.status))}</div>
                  </td>
                  <td>
                    <div class="cell-strong">${escapeHtml(customer.fullName || 'Customer')}</div>
                    <div class="cell-sub">${escapeHtml(customer.email || '')}</div>
                  </td>
                  <td class="cell-right cell-nowrap cell-strong">${escapeHtml(formatMoney(payment.amount, payment.currency || 'ETB'))}</td>
                  <td>${statusBadge(payment.status)}</td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(payment.createdAt))}</td>
                  <td class="cell-actions">
                    <button type="button" class="btn btn--secondary btn--sm" data-action="view" data-id="${escapeHtml(payment.id)}">
                      ${icon('eye', 15)}<span>View</span>
                    </button>
                  </td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
}

function openRejectDialog({ payment, onRejected }) {
  const form = document.createElement('form');
  form.className = 'form';
  form.noValidate = true;
  form.innerHTML = `
    <div class="info-banner info-banner--warning">${icon('alert', 18)}<span>Rejecting payment <strong>#${escapeHtml(payment.id)}</strong>. The payment becomes rejected, the reason is shown to the customer, and stock/order status are not changed.</span></div>
    <div class="field">
      <label for="payment-reject-reason">Rejection reason <span aria-hidden="true">*</span></label>
      <textarea id="payment-reject-reason" name="reason" class="textarea" maxlength="500" required placeholder="For example: Receipt amount does not match the order total."></textarea>
      <p class="field__hint">2 to 500 characters.</p>
      <p class="field__error"></p>
    </div>
    <div class="modal-footer-actions">
      <button type="button" class="btn btn--secondary" data-cancel>Cancel</button>
      <button type="submit" class="btn btn--danger" data-submit>${icon('close', 16)}<span>Reject payment</span></button>
    </div>`;
  const modal = openModal({
    title: 'Reject payment',
    subtitle: `Payment #${payment.id}`,
    content: form,
    size: 'sm',
  });
  const textarea = form.querySelector('#payment-reject-reason');
  const submitButton = form.querySelector('[data-submit]');
  let busy = false;
  form.querySelector('[data-cancel]').addEventListener('click', () => modal.close('cancel'));
  textarea.addEventListener('input', () => {
    textarea.classList.remove('input--invalid');
    textarea.removeAttribute('aria-invalid');
    form.querySelector('.field__error').textContent = '';
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const reason = textarea.value.trim();
    if (reason.length < 2 || reason.length > 500) {
      setFieldError(form, 'reason', 'Enter a rejection reason between 2 and 500 characters.');
      textarea.focus();
      return;
    }
    busy = true;
    setButtonBusy(submitButton, true, 'Rejecting…');
    try {
      await api.post(`/admin/payments/${payment.id}/reject`, { reason });
      modal.close('rejected');
      showToast(`Payment #${payment.id} was rejected.`, 'success');
      if (typeof onRejected === 'function') onRejected();
    } catch (error) {
      busy = false;
      if (submitButton.isConnected) setButtonBusy(submitButton, false);
      setFieldError(form, 'reason', error?.message || 'Could not reject the payment.');
    }
  });
  setTimeout(() => textarea.focus(), 60);
}

function openPaymentDetails(paymentId, { onChanged } = {}) {
  const content = document.createElement('div');
  content.className = 'modal-content-stack';
  const modal = openModal({
    title: `Payment #${paymentId}`,
    subtitle: 'Loading payment details…',
    content,
    size: 'lg',
  });
  let current = null;
  let receiptUrl = null;

  function revokeReceipt() {
    if (receiptUrl) {
      URL.revokeObjectURL(receiptUrl);
      receiptUrl = null;
    }
  }

  function render() {
    const payment = current;
    const isBank = payment.paymentMethod === 'bank_transfer';
    const canReview = isBank && ACTIVE_REVIEW_STATUSES.includes(payment.status);
    modal.setTitle(`Payment #${payment.id}`, `Order ${payment.order?.orderReference || `#${payment.orderId}`} · ${formatStatus(payment.status)}`);
    content.innerHTML = `
      <div class="cluster">
        ${statusBadge(payment.status)}
        ${providerBadge(payment)}
        <span class="muted">${escapeHtml(methodLabel(payment))}</span>
      </div>
      ${
        payment.simulated || payment.provider === 'simulated'
          ? `<div class="info-banner info-banner--warning">${icon('info', 18)}<div><strong>SIMULATED PAYMENT (DEMO):</strong> this record was created by the academic payment demonstration. No real bank or gateway transaction happened.</div></div>`
          : ''
      }
      ${
        payment.provider === 'chapa'
          ? `<div class="info-banner info-banner--info">${icon('info', 18)}<div><strong>CHAPA (TEST MODE):</strong> this payment was started with a Chapa test key. Amounts are in ETB and no real money moves. A Chapa payment becomes paid only after the server verifies it with Chapa. Admins cannot mark it paid manually.</div></div>`
          : ''
      }
      <div class="detail-section">
        <h3 class="detail-section__title">${icon('payments', 18)} Payment information</h3>
        <div class="detail-grid detail-grid--three">
          ${detailItem('Payment method', escapeHtml(methodLabel(payment)))}
          ${detailItem('Amount', escapeHtml(formatMoney(payment.amount, payment.currency || 'ETB')))}
          ${detailItem('Payment status', statusBadge(payment.status))}
          ${detailItem('Transaction reference', payment.transactionReference ? `<span class="mono">${escapeHtml(payment.transactionReference)}</span>` : '—')}
          ${detailItem('Gateway transaction ID', payment.gatewayTransactionId ? `<span class="mono">${escapeHtml(payment.gatewayTransactionId)}</span>` : '—')}
          ${detailItem('Provider', payment.provider ? escapeHtml(payment.provider) : '—')}
          ${detailItem('Provider mode', payment.providerMode ? escapeHtml(payment.providerMode) : '—')}
          ${detailItem('Chapa reference', payment.providerReference ? `<span class="mono">${escapeHtml(payment.providerReference)}</span>` : '—')}
          ${detailItem('Chapa payment method', payment.providerPaymentMethod ? escapeHtml(payment.providerPaymentMethod) : '—')}
          ${detailItem('Chapa status', payment.providerStatus ? escapeHtml(payment.providerStatus) : '—')}
          ${detailItem('Checkout expires', payment.checkoutExpiresAt ? escapeHtml(formatDateTime(payment.checkoutExpiresAt)) : '—')}
          ${detailItem('Bank name', payment.bankName ? escapeHtml(payment.bankName) : '—')}
          ${detailItem('Created', escapeHtml(formatDateTime(payment.createdAt)))}
          ${detailItem('Verified at', escapeHtml(formatDateTime(payment.verifiedAt)))}
          ${detailItem('Receipt', payment.hasReceipt ? escapeHtml(formatDateTime(payment.receiptUploadedAt)) : 'Not uploaded')}
          ${detailItem('Receipt size', payment.receiptSizeBytes ? escapeHtml(formatBytes(payment.receiptSizeBytes)) : '—')}
          ${detailItem('Reviewed by', payment.reviewedBy ? escapeHtml(payment.reviewedBy.fullName) : '—')}
          ${detailItem('Reviewed at', escapeHtml(formatDateTime(payment.reviewedAt)))}
          ${detailItem('Order status', statusBadge(payment.order?.status))}
          ${detailItem('Order total', escapeHtml(formatMoney(payment.order?.total, payment.currency || 'ETB')))}
        </div>
      </div>
      <div class="detail-section">
        <h3 class="detail-section__title">${icon('customers', 18)} Customer</h3>
        <div class="detail-grid detail-grid--three">
          ${detailItem('Full name', escapeHtml(payment.customer?.fullName || '—'))}
          ${detailItem('Email', escapeHtml(payment.customer?.email || '—'))}
          ${detailItem('Customer ID', `#${escapeHtml(payment.customer?.id ?? '—')}`)}
        </div>
      </div>
      ${
        payment.rejectionReason
          ? `<div class="info-banner info-banner--danger">${icon('alert', 18)}<div><strong>Rejection reason:</strong> ${escapeHtml(payment.rejectionReason)}</div></div>`
          : ''
      }
      ${payment.statusMessage ? `<div class="info-banner">${icon('info', 18)}<div>${escapeHtml(payment.statusMessage)}</div></div>` : ''}
      <div class="payment-card__actions">
        ${payment.hasReceipt ? `<button type="button" class="btn btn--secondary btn--sm" data-action="receipt">${icon('receipt', 15)}<span>View receipt</span></button>` : ''}
        ${
          canReview
            ? `<button type="button" class="btn btn--primary btn--sm" data-action="approve" ${payment.hasReceipt ? '' : 'disabled title="A receipt must be uploaded before approval."'}>${icon('check', 15)}<span>Approve payment</span></button>
               <button type="button" class="btn btn--danger-outline btn--sm" data-action="reject">${icon('close', 15)}<span>Reject payment</span></button>`
            : ''
        }
        ${
          canReview && !payment.hasReceipt
            ? '<span class="muted payment-card__note">Approval requires a customer receipt upload.</span>'
            : ''
        }
        ${
          isChapaPending(payment)
            ? `<button type="button" class="btn btn--primary btn--sm" data-action="verify-chapa">${icon('refresh', 15)}<span>Verify with Chapa</span></button>
               <span class="muted payment-card__note">Chapa payments are confirmed only by provider verification. Manual approval is not available.</span>`
            : payment.provider === 'chapa'
              ? '<span class="muted payment-card__note">Chapa payments are confirmed only by verified provider evidence.</span>'
              : ''
        }
      </div>
      <div class="receipt-slot" id="payment-receipt-slot"></div>
      <div class="modal-footer-actions">
        <button type="button" class="btn btn--secondary" data-action="close">Close</button>
      </div>`;

    content.querySelector('[data-action="close"]')?.addEventListener('click', () => modal.close('close'));

    content.querySelector('[data-action="receipt"]')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      const slot = content.querySelector('#payment-receipt-slot');
      if (receiptUrl) {
        revokeReceipt();
        slot.innerHTML = '';
        button.innerHTML = `${icon('receipt', 15)}<span>View receipt</span>`;
        return;
      }
      setButtonBusy(button, true, 'Loading receipt…');
      try {
        const blob = await api.getBlob(`/admin/payments/${payment.id}/receipt`);
        if (!content.isConnected || !slot.isConnected) return;
        receiptUrl = URL.createObjectURL(blob);
        slot.innerHTML = `<div class="receipt-viewer"><img class="receipt-image" src="${receiptUrl}" alt="Bank transfer receipt for payment #${escapeHtml(payment.id)}"></div>
          <p class="field__hint">Private receipt shown through your authenticated admin session. Do not share this image publicly.</p>`;
        setButtonBusy(button, false);
        button.innerHTML = `${icon('eye', 15)}<span>Hide receipt</span>`;
      } catch (error) {
        if (button.isConnected) setButtonBusy(button, false);
        slot.innerHTML = `<div class="info-banner info-banner--danger">${icon('alert', 18)}<div>${escapeHtml(error?.message || 'Could not load the receipt.')}</div></div>`;
      }
    });

    content.querySelector('[data-action="approve"]')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      const confirmed = await confirmDialog({
        title: 'Approve this payment?',
        message: `Mark payment #${payment.id} of ${formatMoney(payment.amount, payment.currency || 'ETB')} as paid? The order becomes confirmed. Reserved stock is not deducted again.`,
        detail: `Order ${payment.order?.orderReference || payment.orderId}`,
        confirmLabel: 'Approve payment',
        cancelLabel: 'Not now',
      });
      if (!confirmed || !content.isConnected) return;
      setButtonBusy(button, true, 'Approving…');
      try {
        const result = await api.post(`/admin/payments/${payment.id}/approve`, {});
        if (result?.outcome === 'reconciliation_required') {
          showToast(`Payment needs reconciliation (${result.issueType || 'issue'}). The order was not confirmed.`, 'warning');
        } else {
          showToast(`Payment #${payment.id} approved. The order is confirmed.`, 'success');
        }
        await load({ silent: true });
        if (typeof onChanged === 'function') onChanged();
      } catch (error) {
        showToast(error?.message || 'Could not approve the payment.', 'error');
        if (button.isConnected) setButtonBusy(button, false);
      }
    });

    content.querySelector('[data-action="reject"]')?.addEventListener('click', () => {
      openRejectDialog({
        payment,
        onRejected: async () => {
          await load({ silent: true });
          if (typeof onChanged === 'function') onChanged();
        },
      });
    });

    content.querySelector('[data-action="verify-chapa"]')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      setButtonBusy(button, true, 'Verifying with Chapa…');
      try {
        const result = await api.post(`/admin/payments/${payment.id}/verify-chapa`, {});
        const messages = {
          paid: `Chapa verified payment #${payment.id}. The order is confirmed.`,
          already_processed: `Payment #${payment.id} was already verified. No change was made.`,
          pending: 'Chapa reports the payment is still pending. Check again later.',
          failed: 'Chapa reports the payment failed. The customer can try again.',
          cancelled: 'Chapa reports the payment was cancelled. The customer can try again.',
        };
        if (result?.outcome === 'reconciliation_required') {
          showToast(`Chapa verification did not match this payment (${result.issueType || 'issue'}). It needs review.`, 'warning');
        } else {
          showToast(messages[result?.outcome] || 'Chapa verification finished.', result?.outcome === 'paid' ? 'success' : 'warning');
        }
        await load({ silent: true });
        if (typeof onChanged === 'function') onChanged();
      } catch (error) {
        showToast(error?.message || 'Could not verify the payment with Chapa.', 'error');
        if (button.isConnected) setButtonBusy(button, false);
      }
    });
  }

  async function load({ silent = false } = {}) {
    if (!silent) {
      content.innerHTML = loadingState('Loading payment details…');
    }
    try {
      const data = await api.get(`/admin/payments/${paymentId}`);
      if (!content.isConnected) return;
      if (!data?.payment) throw new Error('The server returned an invalid payment response.');
      revokeReceipt();
      current = data.payment;
      render();
    } catch (error) {
      if (!content.isConnected) return;
      renderErrorState(content, error?.message || 'Could not load payment details.', () => load());
    }
  }

  load();
  return { close: () => { revokeReceipt(); modal.close('close'); } };
}

function optionsHtml(options, selected) {
  return options
    .map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`)
    .join('');
}

export async function renderPaymentsPage(container) {
  container.innerHTML = `
    ${pageHeading({
      title: 'Payments',
      description: 'Review manual bank transfer payments, inspect simulated demo payments and follow Chapa test-mode payments. Only bank transfers can be approved or rejected manually.',
      actionsHtml: `<button type="button" class="btn btn--secondary" id="payments-refresh">${icon('refresh', 16)}<span>Refresh</span></button>`,
    })}
    <div class="info-banner info-banner--info" role="note">
      ${icon('info', 18)}
      <span><strong>Simulated online payments</strong> are academic demonstrations and are labelled SIMULATED · DEMO. <strong>Chapa payments</strong> run in test mode, are labelled CHAPA · TEST, and are confirmed only by verified provider evidence. Only bank transfer payments can be approved or rejected manually.</span>
    </div>
    <div class="toolbar toolbar--card" role="search" aria-label="Payment filters">
      <div class="toolbar__search search-field">
        <span class="search-field__icon">${icon('search', 18)}</span>
        <label class="sr-only" for="payments-search">Search payments</label>
        <input id="payments-search" class="input" type="search" autocomplete="off" placeholder="Search order ref, customer or transaction ref…">
      </div>
      <div class="toolbar__filter">
        <label class="sr-only" for="payments-status-filter">Filter by payment status</label>
        <select id="payments-status-filter" class="select"><option value="">All payment statuses</option>${optionsHtml(STATUS_OPTIONS, '')}</select>
      </div>
      <div class="toolbar__filter">
        <label class="sr-only" for="payments-method-filter">Filter by payment method</label>
        <select id="payments-method-filter" class="select"><option value="">All methods</option>${optionsHtml(METHOD_OPTIONS, '')}</select>
      </div>
      <div class="toolbar__filter">
        <label class="sr-only" for="payments-provider-filter">Filter by provider</label>
        <select id="payments-provider-filter" class="select"><option value="">All providers</option>${optionsHtml(PROVIDER_OPTIONS, '')}</select>
      </div>
      <div class="toolbar__actions">
        <button type="button" class="btn btn--ghost" id="payments-clear">${icon('close', 16)}<span>Clear filters</span></button>
      </div>
    </div>
    <div class="card card--flush">
      <div id="payments-results">${loadingState('Loading payments…')}</div>
      <div id="payments-pagination" class="pagination"></div>
    </div>`;

  const results = container.querySelector('#payments-results');
  const paginationEl = container.querySelector('#payments-pagination');
  const searchInput = container.querySelector('#payments-search');
  const statusFilter = container.querySelector('#payments-status-filter');
  const methodFilter = container.querySelector('#payments-method-filter');
  const providerFilter = container.querySelector('#payments-provider-filter');
  const clearButton = container.querySelector('#payments-clear');
  const refreshButton = container.querySelector('#payments-refresh');
  const state = { page: 1, search: '', status: '', paymentMethod: '', provider: '', seq: 0 };
  let searchTimer = null;

  function hasFilters() {
    return Boolean(state.search || state.status || state.paymentMethod || state.provider);
  }

  async function load({ silent = false } = {}) {
    const seq = ++state.seq;
    if (!silent) {
      results.innerHTML = loadingState('Loading payments…');
      paginationEl.innerHTML = '';
      results.setAttribute('aria-busy', 'true');
    }
    try {
      const data = await api.get('/admin/payments', {
        query: {
          page: state.page,
          limit: PAGE_LIMIT,
          search: state.search || undefined,
          status: state.status || undefined,
          paymentMethod: state.paymentMethod || undefined,
          provider: state.provider || undefined,
        },
      });
      if (seq !== state.seq || !results.isConnected) return;
      const payments = Array.isArray(data?.payments) ? data.payments : [];
      if (!payments.length) {
        paginationEl.innerHTML = '';
        results.innerHTML = hasFilters()
          ? emptyState({
              iconName: 'search',
              title: 'No payments match these filters',
              message: 'Try a different search word, status or provider.',
              actionHtml: '<button type="button" class="btn btn--secondary" data-action="clear-filters">Clear filters</button>',
            })
          : emptyState({
              iconName: 'payments',
              title: 'No payments yet',
              message: 'Customer payments will appear here after checkout.',
            });
        return;
      }
      results.innerHTML = paymentsTable(payments);
      renderPagination(paginationEl, data.pagination, (nextPage) => {
        state.page = nextPage;
        load();
      });
    } catch (error) {
      if (seq !== state.seq || !results.isConnected) return;
      paginationEl.innerHTML = '';
      results.innerHTML = '';
      renderErrorState(results, error?.message || 'Could not load payments.', () => load());
    } finally {
      if (results.isConnected) results.removeAttribute('aria-busy');
    }
  }

  function clearFilters() {
    state.page = 1;
    state.search = '';
    state.status = '';
    state.paymentMethod = '';
    state.provider = '';
    searchInput.value = '';
    statusFilter.value = '';
    methodFilter.value = '';
    providerFilter.value = '';
    load();
  }

  results.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    if (target.dataset.action === 'clear-filters') {
      clearFilters();
      return;
    }
    if (target.dataset.action === 'view') {
      const id = Number(target.dataset.id);
      if (Number.isInteger(id) && id > 0) {
        openPaymentDetails(id, { onChanged: () => load({ silent: true }) });
      }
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
  statusFilter.addEventListener('change', () => { state.status = statusFilter.value; state.page = 1; load(); });
  methodFilter.addEventListener('change', () => { state.paymentMethod = methodFilter.value; state.page = 1; load(); });
  providerFilter.addEventListener('change', () => { state.provider = providerFilter.value; state.page = 1; load(); });
  clearButton.addEventListener('click', clearFilters);
  refreshButton.addEventListener('click', async () => {
    setButtonBusy(refreshButton, true, 'Refreshing…');
    await load({ silent: true });
    if (refreshButton.isConnected) setButtonBusy(refreshButton, false);
  });

  await load();
}
