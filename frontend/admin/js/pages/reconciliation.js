import { api } from '../api.js';
import {
  emptyState,
  focusFirstInvalid,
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
  formatDateTime,
  formatMoney,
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

function issuesTable(issues) {
  return `
    <div class="table-wrap">
      <table class="data-table" aria-label="Reconciliation issues">
        <thead>
          <tr>
            <th scope="col">Issue</th>
            <th scope="col">Order</th>
            <th scope="col">Customer</th>
            <th scope="col">Payment</th>
            <th scope="col">Status</th>
            <th scope="col" class="cell-nowrap">Created</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${issues
            .map(
              (issue) => `
                <tr>
                  <td>
                    <div class="cell-strong">${escapeHtml(formatStatus(issue.issueType))}</div>
                    <div class="cell-sub">Issue #${escapeHtml(issue.id)}</div>
                  </td>
                  <td>
                    <div class="cell-strong">#${escapeHtml(issue.orderId)}</div>
                    <div class="cell-sub">${escapeHtml(formatStatus(issue.order?.status))}</div>
                  </td>
                  <td>
                    <div class="cell-strong">${escapeHtml(issue.customer?.fullName || 'Customer')}</div>
                    <div class="cell-sub">${escapeHtml(issue.customer?.email || '')}</div>
                  </td>
                  <td>
                    <div class="cell-strong">Payment #${escapeHtml(issue.paymentId)}</div>
                    <div class="cell-sub">${escapeHtml(formatMoney(issue.payment?.amount, 'ETB'))} · ${escapeHtml(formatStatus(issue.payment?.method))}</div>
                  </td>
                  <td>${statusBadge(issue.status)}</td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(issue.createdAt))}</td>
                  <td class="cell-actions">
                    <button type="button" class="btn btn--secondary btn--sm" data-action="view" data-id="${escapeHtml(issue.id)}">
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

function openResolveForm({ issue, onResolved }) {
  const form = document.createElement('form');
  form.className = 'form';
  form.noValidate = true;
  form.innerHTML = `
    <div class="info-banner info-banner--info">${icon('info', 18)}<span>Resolving records the administrative decision only. It does not change the payment or order status.</span></div>
    <div class="field">
      <label for="resolution-note">Resolution note <span aria-hidden="true">*</span></label>
      <textarea id="resolution-note" name="resolutionNote" class="textarea" maxlength="2000" required placeholder="Explain what was checked and how the issue was handled."></textarea>
      <p class="field__hint">2 to 2000 characters.</p>
      <p class="field__error"></p>
    </div>
    <div class="modal-footer-actions">
      <button type="button" class="btn btn--secondary" data-cancel>Cancel</button>
      <button type="submit" class="btn btn--primary" data-submit>${icon('check', 16)}<span>Resolve issue</span></button>
    </div>`;
  const modal = openModal({
    title: 'Resolve reconciliation issue',
    subtitle: `Issue #${issue.id} · Order #${issue.orderId}`,
    content: form,
    size: 'md',
  });
  const textarea = form.querySelector('#resolution-note');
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
    const resolutionNote = textarea.value.trim();
    if (resolutionNote.length < 2 || resolutionNote.length > 2000) {
      setFieldError(form, 'resolutionNote', 'Enter a resolution note between 2 and 2000 characters.');
      focusFirstInvalid(form);
      return;
    }
    busy = true;
    setButtonBusy(submitButton, true, 'Resolving…');
    try {
      await api.post(`/admin/reconciliation-issues/${issue.id}/resolve`, { resolutionNote });
      modal.close('resolved');
      showToast(`Reconciliation issue #${issue.id} was resolved.`, 'success');
      if (typeof onResolved === 'function') onResolved();
    } catch (error) {
      busy = false;
      if (submitButton.isConnected) setButtonBusy(submitButton, false);
      setFieldError(form, 'resolutionNote', error?.message || 'Could not resolve the issue.');
    }
  });
}

function openIssueDetails(issueId, { onChanged } = {}) {
  const content = document.createElement('div');
  content.className = 'modal-content-stack';
  const modal = openModal({
    title: `Reconciliation issue #${issueId}`,
    subtitle: 'Loading issue details…',
    content,
    size: 'lg',
  });
  let current = null;

  function render(issue) {
    modal.setTitle(`Reconciliation issue #${issue.id}`, `${formatStatus(issue.issueType)} · Order #${issue.orderId}`);
    content.innerHTML = `
      <div class="cluster">
        ${statusBadge(issue.status)}
        <span class="badge badge--terracotta">${escapeHtml(formatStatus(issue.issueType))}</span>
      </div>
      <div class="detail-section">
        <h3 class="detail-section__title">${icon('reconciliation', 18)} Issue details</h3>
        <div class="detail-grid detail-grid--three">
          ${detailItem('Issue ID', `#${escapeHtml(issue.id)}`)}
          ${detailItem('Issue type', escapeHtml(formatStatus(issue.issueType)))}
          ${detailItem('Status', statusBadge(issue.status))}
          ${detailItem('Created', escapeHtml(formatDateTime(issue.createdAt)))}
          ${detailItem('Resolved', escapeHtml(formatDateTime(issue.resolvedAt)))}
          ${detailItem('Resolved by', issue.resolvedBy ? escapeHtml(issue.resolvedBy.fullName) : '—')}
          ${detailItem('Order', `#${escapeHtml(issue.orderId)} · ${escapeHtml(formatStatus(issue.order?.status))}`)}
          ${detailItem('Order total', escapeHtml(formatMoney(issue.order?.total, 'ETB')))}
          ${detailItem('Payment', `#${escapeHtml(issue.paymentId)} · ${escapeHtml(formatStatus(issue.payment?.status))}`)}
          ${detailItem('Payment method', escapeHtml(formatStatus(issue.payment?.method)))}
          ${detailItem('Payment amount', escapeHtml(formatMoney(issue.payment?.amount, 'ETB')))}
          ${detailItem('Transaction reference', issue.payment?.transactionReference ? `<span class="mono">${escapeHtml(issue.payment.transactionReference)}</span>` : '—')}
          ${detailItem('Customer', escapeHtml(issue.customer?.fullName || '—'))}
          ${detailItem('Customer email', escapeHtml(issue.customer?.email || '—'))}
        </div>
      </div>
      ${
        issue.details
          ? `<div class="detail-section"><h3 class="detail-section__title">${icon('info', 18)} Stored details</h3><pre class="code-block text-preline">${escapeHtml(JSON.stringify(issue.details, null, 2))}</pre></div>`
          : ''
      }
      ${
        issue.resolutionNote
          ? `<div class="info-banner info-banner--info">${icon('check', 18)}<div><strong>Resolution note:</strong> ${escapeHtml(issue.resolutionNote)}</div></div>`
          : ''
      }
      <div class="modal-footer-actions">
        <button type="button" class="btn btn--secondary" data-action="close">Close</button>
        ${
          issue.status === 'open'
            ? `<button type="button" class="btn btn--primary" data-action="resolve">${icon('check', 16)}<span>Resolve issue</span></button>`
            : ''
        }
      </div>`;
    content.querySelector('[data-action="close"]').addEventListener('click', () => modal.close('close'));
    content.querySelector('[data-action="resolve"]')?.addEventListener('click', () => {
      openResolveForm({
        issue,
        onResolved: async () => {
          await load();
          if (typeof onChanged === 'function') onChanged();
        },
      });
    });
  }

  async function load() {
    content.innerHTML = loadingState('Loading issue details…');
    try {
      const data = await api.get(`/admin/reconciliation-issues/${issueId}`);
      if (!content.isConnected) return;
      if (!data?.issue) throw new Error('The server returned an invalid issue response.');
      current = data.issue;
      render(current);
    } catch (error) {
      if (!content.isConnected) return;
      renderErrorState(content, error?.message || 'Could not load the issue.', () => load());
    }
  }
  load();
}

export async function renderReconciliationPage(container) {
  container.innerHTML = `
    ${pageHeading({
      title: 'Reconciliation',
      description: 'Payment issues that need an administrative decision, such as a verified payment for an order that can no longer be fulfilled.',
      actionsHtml: `<button type="button" class="btn btn--secondary" id="reconciliation-refresh">${icon('refresh', 16)}<span>Refresh</span></button>`,
    })}
    <div class="toolbar toolbar--card" role="search" aria-label="Reconciliation filters">
      <div class="toolbar__filter">
        <label class="sr-only" for="reconciliation-status-filter">Filter by status</label>
        <select id="reconciliation-status-filter" class="select">
          <option value="">All statuses</option>
          <option value="open">Open</option>
          <option value="resolved">Resolved</option>
        </select>
      </div>
    </div>
    <div class="card card--flush">
      <div id="reconciliation-results">${loadingState('Loading reconciliation issues…')}</div>
      <div id="reconciliation-pagination" class="pagination"></div>
    </div>`;
  const results = container.querySelector('#reconciliation-results');
  const paginationEl = container.querySelector('#reconciliation-pagination');
  const statusFilter = container.querySelector('#reconciliation-status-filter');
  const refreshButton = container.querySelector('#reconciliation-refresh');
  const state = { page: 1, status: '', seq: 0 };

  async function load() {
    const seq = ++state.seq;
    results.innerHTML = loadingState('Loading reconciliation issues…');
    paginationEl.innerHTML = '';
    try {
      const data = await api.get('/admin/reconciliation-issues', {
        query: { page: state.page, limit: PAGE_LIMIT, status: state.status || undefined },
      });
      if (seq !== state.seq || !results.isConnected) return;
      const issues = Array.isArray(data?.issues) ? data.issues : [];
      if (!issues.length) {
        results.innerHTML = emptyState({
          iconName: 'reconciliation',
          title: state.status === 'open' ? 'No open reconciliation issues' : 'No reconciliation issues',
          message: 'Payment reconciliation issues appear here when a verified payment cannot be fulfilled automatically.',
        });
        return;
      }
      results.innerHTML = issuesTable(issues);
      renderPagination(paginationEl, data.pagination, (nextPage) => {
        state.page = nextPage;
        load();
      });
    } catch (error) {
      if (seq !== state.seq || !results.isConnected) return;
      results.innerHTML = '';
      renderErrorState(results, error?.message || 'Could not load reconciliation issues.', () => load());
    }
  }

  results.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target || target.dataset.action !== 'view') return;
    const id = Number(target.dataset.id);
    if (Number.isInteger(id) && id > 0) {
      openIssueDetails(id, { onChanged: () => load() });
    }
  });
  statusFilter.addEventListener('change', () => {
    state.status = statusFilter.value;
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
