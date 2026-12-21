import { api } from '../api.js';
import {
  clearFormErrors,
  emptyState,
  focusFirstInvalid,
  icon,
  loadingState,
  openModal,
  pageHeading,
  productThumb,
  renderErrorState,
  renderPagination,
  setButtonBusy,
  setFieldError,
  showFormAlert,
  showToast,
} from '../ui.js';
import {
  escapeHtml,
  formatDateTime,
  formatMoney,
  formatNumber,
  statusBadge,
  stockBadge,
} from '../utils.js';

const PAGE_LIMIT = 10;
const MAX_QUANTITY = 2147483647;

function inventoryTable(products) {
  return `
    <div class="table-wrap">
      <table class="data-table" aria-label="Inventory">
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col" class="cell-right">Price</th>
            <th scope="col">Stock</th>
            <th scope="col">Status</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${products
            .map((product) => {
              const active = Boolean(product.isAvailable);
              return `
                <tr>
                  <td>
                    <div class="entity-cell">
                      ${productThumb(product)}
                      <div class="entity-cell__text">
                        <div class="cell-strong">${escapeHtml(product.name)}</div>
                        <div class="cell-sub">${escapeHtml(product.category?.name || '—')} · #${escapeHtml(product.id)}</div>
                      </div>
                    </div>
                  </td>
                  <td class="cell-right cell-nowrap">${escapeHtml(formatMoney(product.price, 'ETB'))}</td>
                  <td class="cell-nowrap">${stockBadge(product.stockQuantity)}</td>
                  <td>${statusBadge(active ? 'Active' : 'Inactive')}</td>
                  <td class="cell-actions">
                    <div class="table-actions">
                      <button type="button" class="btn btn--primary btn--sm" data-action="adjust" data-id="${escapeHtml(product.id)}">
                        ${icon('inventory', 15)}<span>Adjust stock</span>
                      </button>
                      <button type="button" class="btn btn--ghost btn--sm" data-action="history" data-id="${escapeHtml(product.id)}">
                        ${icon('eye', 15)}<span>History</span>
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

function openAdjustForm({ product, onSaved }) {
  const form = document.createElement('form');
  form.className = 'form';
  form.noValidate = true;
  form.innerHTML = `
    <div class="info-banner info-banner--info">${icon('inventory', 18)}<span>Current stock for <strong>${escapeHtml(product.name)}</strong> is <strong>${escapeHtml(formatNumber(product.stockQuantity ?? 0))}</strong>.</span></div>
    <div class="form-alert" role="alert" hidden></div>
    <div class="form-grid">
      <div class="field field--full">
        <label for="inventory-quantity">New stock quantity <span aria-hidden="true">*</span></label>
        <input id="inventory-quantity" name="newQuantity" class="input" type="text" inputmode="numeric" autocomplete="off" required value="${escapeHtml(String(product.stockQuantity ?? 0))}">
        <p class="field__hint">Whole number, 0 or more. It must differ from the current quantity.</p>
        <p class="field__error"></p>
      </div>
      <div class="field field--full">
        <label for="inventory-reason">Reason <span aria-hidden="true">*</span></label>
        <input id="inventory-reason" name="reason" class="input" type="text" maxlength="500" autocomplete="off" required placeholder="New stock delivery">
        <p class="field__hint">2 to 500 characters. The reason is saved with the adjustment.</p>
        <p class="field__error"></p>
      </div>
    </div>
    <div class="modal-footer-actions">
      <button type="button" class="btn btn--secondary" data-cancel>Cancel</button>
      <button type="submit" class="btn btn--primary" data-submit>${icon('check', 16)}<span>Update stock</span></button>
    </div>`;
  const modal = openModal({
    title: 'Adjust stock',
    subtitle: product.name,
    content: form,
    size: 'md',
  });
  const submitButton = form.querySelector('[data-submit]');
  const previous = Number(product.stockQuantity ?? 0);
  let busy = false;

  form.querySelector('[data-cancel]').addEventListener('click', () => modal.close('cancel'));
  form.addEventListener('input', (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.matches('.input')) {
      target.classList.remove('input--invalid');
      target.removeAttribute('aria-invalid');
      const errorEl = target.closest('.field')?.querySelector('.field__error');
      if (errorEl) errorEl.textContent = '';
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    clearFormErrors(form);
    const raw = form.elements.namedItem('newQuantity').value.trim();
    const reason = form.elements.namedItem('reason').value.trim();
    let valid = true;
    if (!/^\d+$/.test(raw) || Number(raw) > MAX_QUANTITY) {
      setFieldError(form, 'newQuantity', 'Enter a whole number of 0 or more.');
      valid = false;
    } else if (Number(raw) === previous) {
      setFieldError(form, 'newQuantity', 'New stock quantity must be different from the current quantity.');
      valid = false;
    }
    if (reason.length < 2 || reason.length > 500) {
      setFieldError(form, 'reason', 'Reason must be between 2 and 500 characters.');
      valid = false;
    }
    if (!valid) {
      focusFirstInvalid(form);
      return;
    }
    busy = true;
    setButtonBusy(submitButton, true, 'Updating…');
    try {
      const result = await api.post(`/admin/products/${product.id}/stock`, {
        newQuantity: Number(raw),
        reason,
      });
      if (!form.isConnected) return;
      modal.close('saved');
      showToast(
        `Stock for “${product.name}” updated from ${formatNumber(previous)} to ${formatNumber(result?.product?.stockQuantity ?? Number(raw))}.`,
        'success'
      );
      if (typeof onSaved === 'function') onSaved();
    } catch (error) {
      if (!form.isConnected) return;
      const message = error?.message || 'Could not update stock.';
      showFormAlert(form, message, 'error');
      setFieldError(form, 'newQuantity', message);
    } finally {
      busy = false;
      if (submitButton.isConnected) setButtonBusy(submitButton, false);
    }
  });
}

function openHistory(product) {
  const content = document.createElement('div');
  content.className = 'modal-content-stack';
  const modal = openModal({
    title: 'Inventory history',
    subtitle: product.name,
    content,
    size: 'lg',
  });

  async function load() {
    content.innerHTML = loadingState('Loading stock history…');
    try {
      const data = await api.get(`/admin/products/${product.id}/inventory-adjustments`, {
        query: { page: 1, limit: 50 },
      });
      if (!content.isConnected) return;
      const adjustments = Array.isArray(data?.adjustments) ? data.adjustments : [];
      content.innerHTML = `
        <div class="summary-strip">
          <div><div class="summary-strip__label">Current stock</div><div class="summary-strip__value">${escapeHtml(formatNumber(product.stockQuantity ?? 0))}</div></div>
          <div><div class="summary-strip__label">Recorded adjustments</div><div class="summary-strip__value">${escapeHtml(formatNumber(adjustments.length))}</div></div>
        </div>
        ${
          adjustments.length
            ? `<div class="table-wrap">
                <table class="data-table data-table--compact" aria-label="Stock adjustments">
                  <thead><tr><th scope="col">When</th><th scope="col" class="cell-right">Previous</th><th scope="col" class="cell-right">New</th><th scope="col">Reason</th><th scope="col">Admin</th></tr></thead>
                  <tbody>
                    ${adjustments
                      .map(
                        (item) => `
                          <tr>
                            <td class="cell-nowrap">${escapeHtml(formatDateTime(item.createdAt))}</td>
                            <td class="cell-right">${escapeHtml(formatNumber(item.previousQuantity))}</td>
                            <td class="cell-right cell-strong">${escapeHtml(formatNumber(item.newQuantity))}</td>
                            <td>${escapeHtml(item.reason)}</td>
                            <td>${escapeHtml(item.admin?.fullName || '—')}</td>
                          </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : '<p class="muted">No stock adjustments have been recorded for this product yet.</p>'
        }
        <div class="modal-footer-actions">
          <button type="button" class="btn btn--secondary" data-action="close">Close</button>
        </div>`;
      content.querySelector('[data-action="close"]').addEventListener('click', () => modal.close('close'));
    } catch (error) {
      if (!content.isConnected) return;
      renderErrorState(content, error?.message || 'Could not load stock history.', () => load());
    }
  }
  load();
}

export async function renderInventoryPage(container) {
  container.innerHTML = `
    ${pageHeading({
      title: 'Inventory',
      description: 'Review stock levels for every product, record stock adjustments and inspect the adjustment history.',
      actionsHtml: `<button type="button" class="btn btn--secondary" id="inventory-refresh">${icon('refresh', 16)}<span>Refresh</span></button>`,
    })}
    <div class="card card--flush">
      <div id="inventory-results">${loadingState('Loading inventory…')}</div>
      <div id="inventory-pagination" class="pagination"></div>
    </div>`;
  const results = container.querySelector('#inventory-results');
  const paginationEl = container.querySelector('#inventory-pagination');
  const refreshButton = container.querySelector('#inventory-refresh');
  const state = { page: 1, products: [], seq: 0 };

  async function load() {
    const seq = ++state.seq;
    results.innerHTML = loadingState('Loading inventory…');
    paginationEl.innerHTML = '';
    try {
      const data = await api.get('/admin/products', {
        query: { page: state.page, limit: PAGE_LIMIT },
      });
      if (seq !== state.seq || !results.isConnected) return;
      state.products = Array.isArray(data?.products) ? data.products : [];
      if (!state.products.length) {
        results.innerHTML = emptyState({
          iconName: 'inventory',
          title: 'No products yet',
          message: 'Add products before managing inventory.',
        });
        return;
      }
      results.innerHTML = inventoryTable(state.products);
      renderPagination(paginationEl, data.pagination, (nextPage) => {
        state.page = nextPage;
        load();
      });
    } catch (error) {
      if (seq !== state.seq || !results.isConnected) return;
      results.innerHTML = '';
      renderErrorState(results, error?.message || 'Could not load inventory.', () => load());
    }
  }

  results.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    const product = state.products.find((item) => item.id === Number(target.dataset.id));
    if (!product) return;
    if (target.dataset.action === 'adjust') {
      openAdjustForm({ product, onSaved: () => load() });
    } else if (target.dataset.action === 'history') {
      openHistory(product);
    }
  });
  refreshButton.addEventListener('click', async () => {
    setButtonBusy(refreshButton, true, 'Refreshing…');
    await load();
    if (refreshButton.isConnected) setButtonBusy(refreshButton, false);
  });

  await load();
}
