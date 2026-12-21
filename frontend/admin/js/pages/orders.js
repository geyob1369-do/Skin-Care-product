import { api } from '../api.js';
import {
  confirmDialog,
  emptyState,
  icon,
  loadingState,
  openModal,
  pageHeading,
  productThumb,
  renderErrorState,
  renderPagination,
  setFieldError,
  setButtonBusy,
  showToast,
} from '../ui.js';
import {
  escapeHtml,
  formatBytes,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatStatus,
  statusBadge,
} from '../utils.js';

const PAGE_LIMIT = 10;

const ORDER_STATUS_OPTIONS = [
  ['pending', 'Pending payment'],
  ['confirmed', 'Confirmed'],
  ['processing', 'Processing (preparing)'],
  ['ready_for_delivery', 'Ready for delivery'],
  ['out_for_delivery', 'Out for delivery'],
  ['shipped', 'Shipped (legacy)'],
  ['delivered', 'Delivered'],
  ['cancelled', 'Cancelled'],
  ['pending_payment', 'Pending payment (legacy)'],
  ['paid', 'Paid (legacy)'],
];

const PAYMENT_STATUS_OPTIONS = [
  ['pending', 'Pending'],
  ['submitted', 'Submitted'],
  ['under_review', 'Under review'],
  ['paid', 'Paid'],
  ['failed', 'Failed'],
  ['rejected', 'Rejected'],
  ['refunded', 'Refunded'],
];

const PAYMENT_METHOD_OPTIONS = [
  ['bank_transfer', 'Bank transfer'],
  ['online_gateway', 'Online payment'],
];

const ORDER_STATUS_VALUES = ORDER_STATUS_OPTIONS.map(([value]) => value);
const PAYMENT_STATUS_VALUES = PAYMENT_STATUS_OPTIONS.map(([value]) => value);
const PAYMENT_METHOD_VALUES = PAYMENT_METHOD_OPTIONS.map(([value]) => value);

const TRANSITION_LABELS = {
  confirmed: 'Mark as confirmed',
  processing: 'Start preparing',
  ready_for_delivery: 'Mark ready for delivery',
  out_for_delivery: 'Mark out for delivery',
  shipped: 'Mark as shipped',
  delivered: 'Mark as delivered',
  cancelled: 'Cancel order',
};

const AUDIT_ACTION_LABELS = {
  'payment.approve': 'Payment approved',
  'payment.reject': 'Payment rejected',
  'payment.receipt_view': 'Receipt viewed',
};

function pickQueryValue(value, allowed) {
  return typeof value === 'string' && allowed.includes(value) ? value : '';
}

function initialFilters(query) {
  return {
    page: 1,
    search: '',
    status: pickQueryValue(query?.status, ORDER_STATUS_VALUES),
    paymentStatus: pickQueryValue(query?.paymentStatus, PAYMENT_STATUS_VALUES),
    paymentMethod: pickQueryValue(query?.paymentMethod, PAYMENT_METHOD_VALUES),
    dateFrom: '',
    dateTo: '',
    sort: 'newest',
  };
}

function listQuery(state) {
  return {
    page: state.page,
    limit: PAGE_LIMIT,
    search: state.search || undefined,
    status: state.status || undefined,
    paymentStatus: state.paymentStatus || undefined,
    paymentMethod: state.paymentMethod || undefined,
    dateFrom: state.dateFrom || undefined,
    dateTo: state.dateTo || undefined,
    sort: state.sort,
  };
}

function detailItem(label, valueHtml) {
  return `
    <div class="detail-item">
      <div class="detail-item__label">${escapeHtml(label)}</div>
      <div class="detail-item__value">${valueHtml}</div>
    </div>`;
}

function optionsHtml(options, selected) {
  return options
    .map(
      ([value, label]) =>
        `<option value="${escapeHtml(value)}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`
    )
    .join('');
}

function ordersTable(orders) {
  return `
    <div class="table-wrap">
      <table class="data-table" aria-label="Orders">
        <thead>
          <tr>
            <th scope="col">Order reference</th>
            <th scope="col">Customer</th>
            <th scope="col">Order date</th>
            <th scope="col" class="cell-right">Items</th>
            <th scope="col" class="cell-right">Total</th>
            <th scope="col">Payment method</th>
            <th scope="col">Payment status</th>
            <th scope="col">Order status</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${orders
            .map((order) => {
              const customer = order.customer || {};
              const payment = order.payment;
              const phone = customer.phone || '—';
              const email = customer.email || '';
              return `
                <tr>
                  <td>
                    <div class="cell-strong cell-nowrap">${escapeHtml(order.orderReference || `#${order.id}`)}</div>
                    <div class="cell-sub cell-nowrap">Order #${escapeHtml(order.id)}</div>
                  </td>
                  <td>
                    <div class="cell-strong">${escapeHtml(customer.fullName || 'Customer')}</div>
                    <div class="cell-sub cell-nowrap">${escapeHtml(phone)}</div>
                    ${email ? `<div class="cell-sub">${escapeHtml(email)}</div>` : ''}
                  </td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(order.createdAt))}</td>
                  <td class="cell-right cell-nowrap">${escapeHtml(formatNumber(order.itemCount ?? 0))}</td>
                  <td class="cell-right cell-nowrap cell-strong">${escapeHtml(formatMoney(order.total, order.currency || 'ETB'))}</td>
                  <td class="cell-nowrap">${payment ? escapeHtml(formatStatus(payment.paymentMethod)) : '<span class="muted">No payment</span>'}</td>
                  <td>${payment ? statusBadge(payment.status) : '<span class="muted">No payment</span>'}</td>
                  <td>${statusBadge(order.status)}</td>
                  <td class="cell-actions">
                    <div class="table-actions">
                      <button type="button" class="btn btn--secondary btn--sm" data-action="view" data-id="${escapeHtml(order.id)}">
                        ${icon('eye', 15)}<span>View</span>
                      </button>
                    </div>
                  </td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
}

/* -------------------------------------------------------------------------- */
/* Payment rejection dialog                                                   */
/* -------------------------------------------------------------------------- */

function openRejectDialog({ payment, orderReference, onRejected }) {
  const form = document.createElement('form');
  form.className = 'form';
  form.noValidate = true;
  form.innerHTML = `
    <div class="info-banner info-banner--warning">
      ${icon('alert', 18)}
      <span>Rejecting payment <strong>#${escapeHtml(payment.id)}</strong> for order
      <strong>${escapeHtml(orderReference)}</strong>. The payment status becomes rejected.
      The order status and inventory are not changed.</span>
    </div>
    <div class="field">
      <label for="reject-reason">Rejection reason <span aria-hidden="true">*</span></label>
      <textarea
        id="reject-reason"
        name="reason"
        class="textarea"
        maxlength="500"
        required
        placeholder="For example: Receipt amount does not match the order total."
      ></textarea>
      <p class="field__hint">2 to 500 characters. The customer can see this reason.</p>
      <p class="field__error"></p>
    </div>
    <div class="modal-footer-actions">
      <button type="button" class="btn btn--secondary" data-cancel>Cancel</button>
      <button type="submit" class="btn btn--danger" data-submit>
        ${icon('close', 16)}<span>Reject payment</span>
      </button>
    </div>`;

  const modal = openModal({
    title: 'Reject payment',
    subtitle: `Order ${orderReference}`,
    content: form,
    size: 'md',
  });
  const textarea = form.querySelector('#reject-reason');
  const errorEl = form.querySelector('.field__error');
  const submitButton = form.querySelector('[data-submit]');
  const cancelButton = form.querySelector('[data-cancel]');
  let busy = false;

  cancelButton.addEventListener('click', () => modal.close('cancel'));
  textarea.addEventListener('input', () => {
    textarea.classList.remove('input--invalid');
    textarea.removeAttribute('aria-invalid');
    errorEl.textContent = '';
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
      if (!form.isConnected) return;
      modal.close('rejected');
      showToast(`Payment #${payment.id} was rejected.`, 'success');
      if (typeof onRejected === 'function') onRejected();
    } catch (error) {
      if (!form.isConnected) return;
      errorEl.textContent = '';
      setFieldError(form, 'reason', error?.message || 'Could not reject the payment.');
    } finally {
      busy = false;
      if (submitButton.isConnected) setButtonBusy(submitButton, false);
    }
  });

  setTimeout(() => textarea.focus(), 60);
  return modal;
}

/* -------------------------------------------------------------------------- */
/* Order details dialog                                                       */
/* -------------------------------------------------------------------------- */

function renderPaymentCard(payment, order) {
  const isBank = payment.paymentMethod === 'bank_transfer';
  const isSimulated = payment.simulated || payment.provider === 'simulated';
  const activeStatuses = ['pending', 'submitted', 'under_review'];
  const canReview = isBank && activeStatuses.includes(payment.status);
  const receiptMeta = payment.hasReceipt
    ? `${escapeHtml(formatDateTime(payment.receiptUploadedAt))}${
        payment.receiptSizeBytes ? ` · ${escapeHtml(formatBytes(payment.receiptSizeBytes))}` : ''
      }`
    : 'Not uploaded';

  return `
    <article class="payment-card" data-payment-id="${escapeHtml(payment.id)}">
      <div class="payment-card__head">
        <div>
          <div class="cell-strong">Payment #${escapeHtml(payment.id)}</div>
          <div class="cell-sub">${isSimulated ? 'SIMULATED online payment (DEMO)' : escapeHtml(formatStatus(payment.paymentMethod))} · ${escapeHtml(formatMoney(payment.amount, payment.currency || 'ETB'))}</div>
        </div>
        <div class="cluster">
          ${statusBadge(payment.status)}
          ${
            canReview
              ? ''
              : `<span class="muted payment-card__note">${escapeHtml(
                  isBank
                    ? payment.status === 'paid'
                      ? 'Approved and verified'
                      : payment.status === 'rejected'
                        ? 'Rejected by reviewer'
                        : 'No review action available'
                    : isSimulated
                      ? 'SIMULATED PAYMENT record for the academic demo. Only a verified webhook or admin approval can mark a payment paid.'
                      : 'Online payments are confirmed only by verified gateway webhooks.'
                )}</span>`
          }
        </div>
      </div>

      <div class="detail-grid detail-grid--three">
        ${detailItem('Payment method', escapeHtml(formatStatus(payment.paymentMethod)))}
        ${detailItem('Payment status', statusBadge(payment.status))}
        ${detailItem('Amount', escapeHtml(formatMoney(payment.amount, payment.currency || 'ETB')))}
        ${detailItem('Transaction reference', payment.transactionReference ? `<span class="mono">${escapeHtml(payment.transactionReference)}</span>` : '—')}
        ${detailItem('Bank name', payment.bankName ? escapeHtml(payment.bankName) : '—')}
        ${detailItem('Gateway transaction ID', payment.gatewayTransactionId ? `<span class="mono">${escapeHtml(payment.gatewayTransactionId)}</span>` : '—')}
        ${detailItem('Payment submitted', escapeHtml(formatDateTime(payment.createdAt)))}
        ${detailItem('Receipt', receiptMeta)}
        ${detailItem('Receipt uploaded at', payment.hasReceipt ? escapeHtml(formatDateTime(payment.receiptUploadedAt)) : '—')}
        ${detailItem('Reviewed by', payment.reviewedBy ? escapeHtml(payment.reviewedBy.fullName) : '—')}
        ${detailItem('Reviewed at', escapeHtml(formatDateTime(payment.reviewedAt)))}
        ${detailItem('Verified at', escapeHtml(formatDateTime(payment.verifiedAt)))}
      </div>

      ${
        payment.rejectionReason
          ? `<div class="info-banner info-banner--danger">${icon('alert', 18)}<div><strong>Rejection reason:</strong> ${escapeHtml(payment.rejectionReason)}</div></div>`
          : ''
      }
      ${
        payment.statusMessage
          ? `<div class="info-banner">${icon('info', 18)}<div>${escapeHtml(payment.statusMessage)}</div></div>`
          : ''
      }

      <div class="payment-card__actions">
        ${
          payment.hasReceipt
            ? `<button type="button" class="btn btn--secondary btn--sm" data-action="receipt" data-payment-id="${escapeHtml(payment.id)}">
                 ${icon('receipt', 15)}<span>View receipt</span>
               </button>`
            : ''
        }
        ${
          isBank && activeStatuses.includes(payment.status)
            ? `<button type="button" class="btn btn--primary btn--sm" data-action="approve" data-payment-id="${escapeHtml(payment.id)}"
                 ${payment.hasReceipt ? '' : 'disabled title="A receipt must be uploaded before approval."'}>
                 ${icon('check', 15)}<span>Approve payment</span>
               </button>
               <button type="button" class="btn btn--danger-outline btn--sm" data-action="reject" data-payment-id="${escapeHtml(payment.id)}">
                 ${icon('close', 15)}<span>Reject payment</span>
               </button>`
            : ''
        }
        ${
          isBank && activeStatuses.includes(payment.status) && !payment.hasReceipt
            ? '<span class="muted payment-card__note">Approval requires a customer receipt upload.</span>'
            : ''
        }
      </div>
      <div class="receipt-slot" data-receipt-slot="${escapeHtml(payment.id)}"></div>
    </article>`;
}

function renderOrderDetail(order) {
  const customer = order.customer || {};
  const delivery = order.delivery || {};
  const payments = Array.isArray(order.payments) ? order.payments : [];
  const statusHistory = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  const paymentHistory = Array.isArray(order.paymentHistory) ? order.paymentHistory : [];
  const availableStatuses = Array.isArray(order.availableStatuses) ? order.availableStatuses : [];
  const items = Array.isArray(order.items) ? order.items : [];

  const statusButtons = availableStatuses
    .map((status) => {
      const label = TRANSITION_LABELS[status] || `Set ${formatStatus(status)}`;
      const cancel = status === 'cancelled';
      return `<button type="button" class="btn btn--sm ${cancel ? 'btn--danger-outline' : 'btn--primary'}" data-action="status" data-status="${escapeHtml(status)}">
        ${icon(cancel ? 'close' : 'check', 15)}<span>${escapeHtml(label)}</span>
      </button>`;
    })
    .join('');

  return `
    <div class="order-detail-head">
      <div>
        <div class="cluster">
          <span class="cell-strong mono">${escapeHtml(order.orderReference)}</span>
          ${statusBadge(order.status)}
        </div>
        <p class="card__subtitle">Created ${escapeHtml(formatDateTime(order.createdAt))}${order.cancelledAt ? ` · Cancelled ${escapeHtml(formatDateTime(order.cancelledAt))}` : ''}</p>
      </div>
      <div class="cluster order-detail-actions">
        ${statusButtons || '<span class="muted">No status changes available.</span>'}
      </div>
    </div>
    ${
      availableStatuses.includes('confirmed')
        ? ''
        : order.status === 'pending' || order.status === 'pending_payment'
          ? `<div class="info-banner info-banner--info">${icon('info', 18)}<div>Confirmation needs a verified payment. Approve a valid bank transfer receipt, then the order becomes confirmed automatically.</div></div>`
          : ''
    }

    <div class="detail-section">
      <h3 class="detail-section__title">${icon('customers', 18)} Customer information</h3>
      <div class="detail-grid detail-grid--three">
        ${detailItem('Full name', escapeHtml(customer.fullName || '—'))}
        ${detailItem('Phone number', escapeHtml(customer.phone || '—'))}
        ${detailItem('Email', escapeHtml(customer.email || '—'))}
      </div>
    </div>

    <div class="detail-section">
      <h3 class="detail-section__title">${icon('orders', 18)} Delivery information</h3>
      <div class="detail-grid detail-grid--three">
        ${detailItem('Recipient name', escapeHtml(delivery.recipientName || '—'))}
        ${detailItem('Phone number', escapeHtml(delivery.phone || '—'))}
        ${detailItem('Region', escapeHtml(delivery.region || '—'))}
        ${detailItem('City', escapeHtml(delivery.city || '—'))}
        ${detailItem('Subcity', escapeHtml(delivery.subcity || '—'))}
        ${detailItem('Woreda', escapeHtml(delivery.woreda || '—'))}
      </div>
      <div class="detail-grid">
        ${detailItem('Specific address', escapeHtml(delivery.address || '—'))}
        ${detailItem('Delivery instructions', delivery.instructions ? escapeHtml(delivery.instructions) : '<span class="muted">None</span>')}
      </div>
    </div>

    <div class="detail-section">
      <h3 class="detail-section__title">${icon('products', 18)} Order items (${escapeHtml(formatNumber(order.itemCount ?? 0))})</h3>
      ${
        items.length
          ? `<div class="table-wrap">
              <table class="data-table data-table--compact" aria-label="Order items">
                <thead>
                  <tr>
                    <th scope="col">Product</th>
                    <th scope="col" class="cell-right">Unit price</th>
                    <th scope="col" class="cell-right">Quantity</th>
                    <th scope="col" class="cell-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  ${items
                    .map(
                      (item) => `
                        <tr>
                          <td>
                            <div class="entity-cell">
                              ${productThumb({ imageUrl: item.imageUrl })}
                              <div class="entity-cell__text">
                                <div class="cell-strong">${escapeHtml(item.productName || 'Product')}</div>
                                <div class="cell-sub">Product #${escapeHtml(item.productId ?? '—')}</div>
                              </div>
                            </div>
                          </td>
                          <td class="cell-right cell-nowrap">${escapeHtml(formatMoney(item.unitPrice, order.currency || 'ETB'))}</td>
                          <td class="cell-right cell-nowrap">${escapeHtml(formatNumber(item.quantity))}</td>
                          <td class="cell-right cell-nowrap cell-strong">${escapeHtml(formatMoney(item.lineSubtotal, order.currency || 'ETB'))}</td>
                        </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : '<p class="muted">No items are stored for this order.</p>'
      }
    </div>

    <div class="detail-section">
      <h3 class="detail-section__title">${icon('payments', 18)} Order summary</h3>
      <div class="detail-grid detail-grid--three">
        ${detailItem('Order reference', `<span class="mono">${escapeHtml(order.orderReference)}</span>`)}
        ${detailItem('Creation date', escapeHtml(formatDateTime(order.createdAt)))}
        ${detailItem('Current order status', statusBadge(order.status))}
        ${detailItem('Subtotal', escapeHtml(formatMoney(order.subtotal, order.currency || 'ETB')))}
        ${detailItem('Delivery fee', escapeHtml(formatMoney(order.deliveryFee, order.currency || 'ETB')))}
        ${detailItem('Total', `<strong>${escapeHtml(formatMoney(order.total, order.currency || 'ETB'))}</strong>`)}
      </div>
    </div>

    <div class="detail-section">
      <h3 class="detail-section__title">${icon('receipt', 18)} Payment information</h3>
      ${
        payments.some((payment) => payment.simulated || payment.provider === 'simulated')
          ? `<div class="info-banner info-banner--warning">${icon('info', 18)}<div><strong>SIMULATED PAYMENT (DEMO):</strong> simulated online payments are an academic demonstration. No real bank or gateway transaction happened.</div></div>`
          : ''
      }
      ${
        payments.length
          ? `<div class="payment-list">${payments.map((payment) => renderPaymentCard(payment, order)).join('')}</div>`
          : '<div class="info-banner">' + icon('info', 18) + '<div>No payment has been submitted for this order.</div></div>'
      }
    </div>

    <div class="detail-section">
      <h3 class="detail-section__title">${icon('info', 18)} Payment verification history</h3>
      ${
        paymentHistory.length
          ? `<ul class="timeline-list">
              ${paymentHistory
                .map((entry) => {
                  const details = entry.details && typeof entry.details === 'object' ? entry.details : null;
                  const reason = details?.reason ? `Reason: ${details.reason}` : '';
                  return `<li class="timeline-list__item">
                    <div class="cell-strong">${escapeHtml(AUDIT_ACTION_LABELS[entry.action] || formatStatus(entry.action))} · Payment #${escapeHtml(entry.paymentId)}</div>
                    <div class="cell-sub">${escapeHtml(entry.admin?.fullName || 'Administrator')} · ${escapeHtml(formatDateTime(entry.createdAt))}</div>
                    ${reason ? `<div class="cell-sub">${escapeHtml(reason)}</div>` : ''}
                  </li>`;
                })
                .join('')}
            </ul>`
          : '<p class="muted">No payment review actions have been recorded yet.</p>'
      }
    </div>

    <div class="detail-section">
      <h3 class="detail-section__title">${icon('orders', 18)} Order status history</h3>
      ${
        statusHistory.length
          ? `<ul class="timeline-list">
              ${statusHistory
                .map(
                  (entry) => `<li class="timeline-list__item">
                    <div class="cluster">
                      ${entry.fromStatus ? statusBadge(entry.fromStatus) : '<span class="muted">Created</span>'}
                      <span class="muted" aria-hidden="true">→</span>
                      ${statusBadge(entry.toStatus)}
                    </div>
                    <div class="cell-sub">${escapeHtml(entry.changedBy?.fullName || 'System or customer')} · ${escapeHtml(formatDateTime(entry.createdAt))}</div>
                    ${entry.reason ? `<div class="cell-sub">${escapeHtml(entry.reason)}</div>` : ''}
                  </li>`
                )
                .join('')}
            </ul>`
          : '<p class="muted">No status history has been recorded yet.</p>'
      }
    </div>`;
}

function openOrderDetails(orderId, { onChanged } = {}) {
  const content = document.createElement('div');
  content.className = 'modal-content-stack';
  const openReceipts = new Map();
  let currentOrder = null;

  const modal = openModal({
    title: `Order #${orderId}`,
    subtitle: 'Loading order details…',
    content,
    size: 'lg',
    onClose: () => {
      for (const entry of openReceipts.values()) {
        URL.revokeObjectURL(entry.url);
      }
      openReceipts.clear();
    },
  });

  function updateReceiptButton(button, isOpen) {
    if (!button.isConnected) return;
    button.innerHTML = isOpen
      ? `${icon('eye', 15)}<span>Hide receipt</span>`
      : `${icon('receipt', 15)}<span>View receipt</span>`;
  }

  function bindDetailActions() {
    content.querySelectorAll('[data-action="status"]').forEach((button) => {
      button.addEventListener('click', async () => {
        const targetStatus = button.dataset.status;
        if (!currentOrder || !targetStatus) return;
        const isCancel = targetStatus === 'cancelled';
        const confirmed = await confirmDialog({
          title: isCancel
            ? 'Cancel this order?'
            : `${TRANSITION_LABELS[targetStatus] || 'Update status'}?`,
          message: isCancel
            ? 'The order becomes cancelled and reserved stock is returned to inventory. This cannot be undone.'
            : `Change the order status from “${formatStatus(currentOrder.status)}” to “${formatStatus(targetStatus)}”?`,
          detail: `Order ${currentOrder.orderReference}`,
          confirmLabel: isCancel
            ? 'Cancel order'
            : TRANSITION_LABELS[targetStatus] || 'Update status',
          cancelLabel: 'Keep current status',
          tone: isCancel ? 'danger' : 'primary',
        });
        if (!confirmed || !modal.overlay.isConnected) return;
        setButtonBusy(button, true, 'Updating…');
        try {
          const result = await api.patch(`/admin/orders/${orderId}/status`, {
            status: targetStatus,
          });
          showToast(
            `Order ${result?.order?.orderReference || currentOrder.orderReference} is now ${formatStatus(targetStatus).toLowerCase()}.`,
            'success'
          );
          await load({ silent: true });
          if (typeof onChanged === 'function') onChanged();
        } catch (error) {
          showToast(error?.message || 'Could not update the order status.', 'error');
          if (button.isConnected) setButtonBusy(button, false);
        }
      });
    });

    content.querySelectorAll('[data-action="receipt"]').forEach((button) => {
      button.addEventListener('click', async () => {
        const paymentId = button.dataset.paymentId;
        const slot = content.querySelector(`[data-receipt-slot="${paymentId}"]`);
        if (!slot) return;

        if (openReceipts.has(paymentId)) {
          const entry = openReceipts.get(paymentId);
          URL.revokeObjectURL(entry.url);
          openReceipts.delete(paymentId);
          slot.innerHTML = '';
          updateReceiptButton(button, false);
          return;
        }

        setButtonBusy(button, true, 'Loading receipt…');
        try {
          const blob = await api.getBlob(`/admin/payments/${paymentId}/receipt`);
          if (!modal.overlay.isConnected || !slot.isConnected) return;
          const url = URL.createObjectURL(blob);
          openReceipts.set(paymentId, { url, button });
          slot.innerHTML = `
            <div class="receipt-viewer">
              <img class="receipt-image" src="${url}" alt="Bank transfer receipt for payment #${escapeHtml(paymentId)}">
            </div>
            <p class="field__hint">Private receipt shown through your authenticated admin session. Do not share this image publicly.</p>`;
          setButtonBusy(button, false);
          updateReceiptButton(button, true);
        } catch (error) {
          if (button.isConnected) setButtonBusy(button, false);
          slot.innerHTML = `<div class="info-banner info-banner--danger">${icon('alert', 18)}<div>${escapeHtml(error?.message || 'Could not load the receipt.')}</div></div>`;
        }
      });
    });

    content.querySelectorAll('[data-action="approve"]').forEach((button) => {
      button.addEventListener('click', async () => {
        const paymentId = Number(button.dataset.paymentId);
        const payment = currentOrder?.payments?.find((item) => item.id === paymentId);
        if (!payment) return;
        const confirmed = await confirmDialog({
          title: 'Approve this payment?',
          message: `Mark payment #${payment.id} of ${formatMoney(payment.amount, payment.currency || 'ETB')} as paid? The order becomes confirmed. Reserved stock is not deducted again.`,
          detail: `Order ${currentOrder.orderReference} · ${formatStatus(payment.paymentMethod)}`,
          confirmLabel: 'Approve payment',
          cancelLabel: 'Not now',
          tone: 'primary',
        });
        if (!confirmed || !modal.overlay.isConnected) return;
        setButtonBusy(button, true, 'Approving…');
        try {
          const result = await api.post(`/admin/payments/${paymentId}/approve`, {});
          if (result?.outcome === 'reconciliation_required') {
            showToast(
              `Payment is genuine but needs reconciliation (${result.issueType || 'issue'}). The order was not confirmed.`,
              'warning'
            );
          } else {
            showToast(`Payment #${paymentId} approved. The order is confirmed.`, 'success');
          }
          await load({ silent: true });
          if (typeof onChanged === 'function') onChanged();
        } catch (error) {
          showToast(error?.message || 'Could not approve the payment.', 'error');
          if (button.isConnected) setButtonBusy(button, false);
        }
      });
    });

    content.querySelectorAll('[data-action="reject"]').forEach((button) => {
      button.addEventListener('click', () => {
        const paymentId = Number(button.dataset.paymentId);
        const payment = currentOrder?.payments?.find((item) => item.id === paymentId);
        if (!payment || !currentOrder) return;
        openRejectDialog({
          payment,
          orderReference: currentOrder.orderReference,
          onRejected: async () => {
            await load({ silent: true });
            if (typeof onChanged === 'function') onChanged();
          },
        });
      });
    });
  }

  async function load({ silent = false } = {}) {
    if (!content.isConnected) return;
    if (!silent) {
      content.innerHTML = loadingState('Loading order details…');
      content.setAttribute('aria-busy', 'true');
    }
    try {
      const data = await api.get(`/admin/orders/${orderId}`);
      if (!content.isConnected) return;
      const order = data?.order;
      if (!order) {
        throw new Error('The server returned an invalid order response.');
      }
      for (const entry of openReceipts.values()) {
        URL.revokeObjectURL(entry.url);
      }
      openReceipts.clear();
      currentOrder = order;
      modal.setTitle(`Order ${order.orderReference}`, `${formatDateTime(order.createdAt)} · ${formatStatus(order.status)}`);
      content.innerHTML = renderOrderDetail(order);
      bindDetailActions();
    } catch (error) {
      if (!content.isConnected) return;
      renderErrorState(content, error?.message || 'Could not load order details.', () => load());
    } finally {
      if (content.isConnected) content.removeAttribute('aria-busy');
    }
  }

  load();
}

/* -------------------------------------------------------------------------- */
/* Orders page                                                                */
/* -------------------------------------------------------------------------- */

export async function renderOrdersPage(container, { query } = {}) {
  const filters = initialFilters(query);

  container.innerHTML = `
    ${pageHeading({
      title: 'Orders',
      description: 'Search, review and manage every customer order. Approve or reject bank transfer receipts, and move paid orders through fulfilment.',
      actionsHtml: `<button type="button" class="btn btn--secondary" id="orders-refresh">${icon('refresh', 16)}<span>Refresh</span></button>`,
    })}

    <form class="toolbar toolbar--card order-toolbar" id="orders-filters" role="search" aria-label="Order filters">
      <div class="toolbar__search search-field">
        <span class="search-field__icon">${icon('search', 18)}</span>
        <label class="sr-only" for="orders-search">Search orders by reference, customer name or phone</label>
        <input
          id="orders-search"
          class="input"
          type="search"
          autocomplete="off"
          placeholder="Search reference, customer name or phone…"
          value="${escapeHtml(filters.search)}"
        >
      </div>
      <div class="toolbar__filter">
        <label class="sr-only" for="orders-status-filter">Filter by order status</label>
        <select id="orders-status-filter" class="select">
          <option value="">All order statuses</option>
          ${optionsHtml(ORDER_STATUS_OPTIONS, filters.status)}
        </select>
      </div>
      <div class="toolbar__filter">
        <label class="sr-only" for="orders-payment-status-filter">Filter by payment status</label>
        <select id="orders-payment-status-filter" class="select">
          <option value="">All payment statuses</option>
          ${optionsHtml(PAYMENT_STATUS_OPTIONS, filters.paymentStatus)}
        </select>
      </div>
      <div class="toolbar__filter">
        <label class="sr-only" for="orders-payment-method-filter">Filter by payment method</label>
        <select id="orders-payment-method-filter" class="select">
          <option value="">All payment methods</option>
          ${optionsHtml(PAYMENT_METHOD_OPTIONS, filters.paymentMethod)}
        </select>
      </div>
      <div class="toolbar__filter toolbar__filter--date">
        <label class="sr-only" for="orders-date-from">From date</label>
        <input id="orders-date-from" class="input" type="date" value="${escapeHtml(filters.dateFrom)}" aria-label="Orders from date">
      </div>
      <div class="toolbar__filter toolbar__filter--date">
        <label class="sr-only" for="orders-date-to">To date</label>
        <input id="orders-date-to" class="input" type="date" value="${escapeHtml(filters.dateTo)}" aria-label="Orders to date">
      </div>
      <div class="toolbar__filter toolbar__filter--sort">
        <label class="sr-only" for="orders-sort">Sort orders</label>
        <select id="orders-sort" class="select">
          <option value="newest" ${filters.sort === 'newest' ? 'selected' : ''}>Newest first</option>
          <option value="oldest" ${filters.sort === 'oldest' ? 'selected' : ''}>Oldest first</option>
        </select>
      </div>
      <div class="toolbar__actions">
        <button type="button" class="btn btn--ghost" id="orders-clear-filters">${icon('close', 16)}<span>Clear filters</span></button>
      </div>
    </form>

    <div class="card card--flush">
      <div id="orders-results">${loadingState('Loading orders…')}</div>
      <div id="orders-pagination" class="pagination"></div>
    </div>`;

  const form = container.querySelector('#orders-filters');
  const results = container.querySelector('#orders-results');
  const paginationEl = container.querySelector('#orders-pagination');
  const searchInput = container.querySelector('#orders-search');
  const statusFilter = container.querySelector('#orders-status-filter');
  const paymentStatusFilter = container.querySelector('#orders-payment-status-filter');
  const paymentMethodFilter = container.querySelector('#orders-payment-method-filter');
  const dateFromInput = container.querySelector('#orders-date-from');
  const dateToInput = container.querySelector('#orders-date-to');
  const sortSelect = container.querySelector('#orders-sort');
  const clearButton = container.querySelector('#orders-clear-filters');
  const refreshButton = container.querySelector('#orders-refresh');

  const state = {
    ...filters,
    orders: [],
    pagination: null,
    requestSeq: 0,
  };
  let searchTimer = null;

  function hasActiveFilters() {
    return Boolean(
      state.search ||
        state.status ||
        state.paymentStatus ||
        state.paymentMethod ||
        state.dateFrom ||
        state.dateTo ||
        state.sort !== 'newest'
    );
  }

  function showFilterError(message) {
    paginationEl.innerHTML = '';
    results.innerHTML = `<div class="state state--error" role="alert"><span class="state__icon">${icon('alert', 26)}</span><h3 class="state__title">Invalid filters</h3><p class="state__text">${escapeHtml(message)}</p></div>`;
  }

  async function loadOrders({ isRefresh = false } = {}) {
    if (state.dateFrom && state.dateTo && state.dateFrom > state.dateTo) {
      showFilterError('The From date must not be after the To date.');
      return;
    }
    const seq = ++state.requestSeq;
    if (isRefresh) {
      setButtonBusy(refreshButton, true, 'Refreshing…');
    } else {
      results.innerHTML = loadingState('Loading orders…');
      results.setAttribute('aria-busy', 'true');
      paginationEl.innerHTML = '';
    }

    try {
      const data = await api.get('/admin/orders', { query: listQuery(state) });
      if (seq !== state.requestSeq || !results.isConnected) return;
      state.orders = Array.isArray(data?.orders) ? data.orders : [];
      state.pagination = data?.pagination || null;
      renderOrders();
    } catch (error) {
      if (seq !== state.requestSeq || !results.isConnected) return;
      paginationEl.innerHTML = '';
      renderErrorState(results, error?.message || 'Could not load orders.', () => loadOrders());
    } finally {
      if (seq === state.requestSeq) {
        if (refreshButton.isConnected) setButtonBusy(refreshButton, false);
        if (results.isConnected) results.removeAttribute('aria-busy');
      }
    }
  }

  function renderOrders() {
    const { orders, pagination } = state;
    if (!orders.length) {
      paginationEl.innerHTML = '';
      if (hasActiveFilters()) {
        results.innerHTML = emptyState({
          iconName: 'search',
          title: 'No orders match these filters',
          message: 'Try a different search word, date range or filter.',
          actionHtml:
            '<button type="button" class="btn btn--secondary" data-action="clear-filters">Clear filters</button>',
        });
      } else {
        results.innerHTML = emptyState({
          iconName: 'orders',
          title: 'No orders yet',
          message: 'New customer orders will appear here after checkout.',
        });
      }
      return;
    }
    results.innerHTML = ordersTable(orders);
    renderPagination(paginationEl, pagination, (nextPage) => {
      state.page = nextPage;
      loadOrders();
      const card = results.closest('.card');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function clearFilters() {
    state.page = 1;
    state.search = '';
    state.status = '';
    state.paymentStatus = '';
    state.paymentMethod = '';
    state.dateFrom = '';
    state.dateTo = '';
    state.sort = 'newest';
    searchInput.value = '';
    statusFilter.value = '';
    paymentStatusFilter.value = '';
    paymentMethodFilter.value = '';
    dateFromInput.value = '';
    dateToInput.value = '';
    sortSelect.value = 'newest';
    loadOrders();
  }

  results.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    if (target.dataset.action === 'clear-filters') {
      clearFilters();
      return;
    }
    if (target.dataset.action === 'view') {
      const orderId = Number(target.dataset.id);
      if (Number.isInteger(orderId) && orderId > 0) {
        openOrderDetails(orderId, { onChanged: () => loadOrders({ isRefresh: false }) });
      }
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    state.page = 1;
    loadOrders();
  });

  searchInput.addEventListener('input', () => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const nextSearch = searchInput.value.trim();
      if (nextSearch === state.search) return;
      state.search = nextSearch;
      state.page = 1;
      loadOrders();
    }, 350);
  });

  statusFilter.addEventListener('change', () => {
    state.status = statusFilter.value;
    state.page = 1;
    loadOrders();
  });
  paymentStatusFilter.addEventListener('change', () => {
    state.paymentStatus = paymentStatusFilter.value;
    state.page = 1;
    loadOrders();
  });
  paymentMethodFilter.addEventListener('change', () => {
    state.paymentMethod = paymentMethodFilter.value;
    state.page = 1;
    loadOrders();
  });
  dateFromInput.addEventListener('change', () => {
    state.dateFrom = dateFromInput.value;
    state.page = 1;
    loadOrders();
  });
  dateToInput.addEventListener('change', () => {
    state.dateTo = dateToInput.value;
    state.page = 1;
    loadOrders();
  });
  sortSelect.addEventListener('change', () => {
    state.sort = sortSelect.value;
    state.page = 1;
    loadOrders();
  });
  clearButton.addEventListener('click', clearFilters);
  refreshButton.addEventListener('click', async () => {
    await loadOrders({ isRefresh: true });
  });

  await loadOrders();
}
