import { api } from '../api.js';
import {
  clearFormErrors,
  confirmDialog,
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
  showFormAlert,
  showToast,
} from '../ui.js';
import { escapeHtml, formatDateTime, statusBadge } from '../utils.js';

const PAGE_LIMIT = 10;

function accountsTable(accounts) {
  return `
    <div class="table-wrap">
      <table class="data-table" aria-label="Bank accounts">
        <thead>
          <tr>
            <th scope="col">Bank</th>
            <th scope="col">Account holder</th>
            <th scope="col">Account number</th>
            <th scope="col">Status</th>
            <th scope="col" class="cell-nowrap">Updated</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${accounts
            .map((account) => {
              const active = Boolean(account.isActive);
              return `
                <tr>
                  <td>
                    <div class="cell-strong">${escapeHtml(account.bankName)}</div>
                    <div class="cell-sub">Bank account #${escapeHtml(account.id)}</div>
                  </td>
                  <td>${escapeHtml(account.accountHolderName)}</td>
                  <td><span class="mono">${escapeHtml(account.accountNumber)}</span></td>
                  <td>${statusBadge(active ? 'Active' : 'Inactive')}</td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(account.updatedAt))}</td>
                  <td class="cell-actions">
                    <div class="table-actions">
                      <button type="button" class="btn btn--ghost btn--sm" data-action="edit" data-id="${escapeHtml(account.id)}">
                        ${icon('edit', 15)}<span>Edit</span>
                      </button>
                      <button type="button" class="btn btn--sm ${active ? 'btn--danger-outline' : 'btn--secondary'}" data-action="toggle" data-id="${escapeHtml(account.id)}">
                        ${icon(active ? 'lock' : 'check', 15)}<span>${active ? 'Deactivate' : 'Activate'}</span>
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

function openAccountForm({ account = null, onSaved }) {
  const isEdit = Boolean(account);
  const current = account || {};
  const form = document.createElement('form');
  form.className = 'form';
  form.noValidate = true;
  form.innerHTML = `
    <div class="info-banner info-banner--warning">${icon('info', 18)}<span>Use clearly labelled <strong>demonstration data</strong> only (for example “Commercial Bank of Ethiopia (DEMO)”). Do not enter real customer payment details.</span></div>
    <div class="form-alert" role="alert" hidden></div>
    <div class="form-grid">
      <div class="field field--full">
        <label for="bank-name">Bank name <span aria-hidden="true">*</span></label>
        <input id="bank-name" name="bankName" class="input" type="text" maxlength="150" required value="${escapeHtml(current.bankName || '')}" placeholder="Commercial Bank of Ethiopia (DEMO)">
        <p class="field__error"></p>
      </div>
      <div class="field">
        <label for="bank-holder">Account holder name <span aria-hidden="true">*</span></label>
        <input id="bank-holder" name="accountHolderName" class="input" type="text" maxlength="150" required value="${escapeHtml(current.accountHolderName || '')}" placeholder="Luma Skin Care Demo Store">
        <p class="field__error"></p>
      </div>
      <div class="field">
        <label for="bank-number">Account number <span aria-hidden="true">*</span></label>
        <input id="bank-number" name="accountNumber" class="input" type="text" maxlength="64" required value="${escapeHtml(current.accountNumber || '')}" placeholder="1000000000000">
        <p class="field__hint">4 to 64 characters. Demonstration numbers only.</p>
        <p class="field__error"></p>
      </div>
      <div class="field field--full">
        <label for="bank-instructions">Transfer instructions <span class="field__optional">optional</span></label>
        <textarea id="bank-instructions" name="instructions" class="textarea" maxlength="1000" placeholder="Use your order reference as the transfer reference.">${escapeHtml(current.instructions || '')}</textarea>
        <p class="field__error"></p>
      </div>
      ${
        isEdit
          ? ''
          : `<div class="field field--full">
              <label class="checkbox-field" for="bank-active">
                <input type="checkbox" id="bank-active" name="isActive" checked>
                <span class="checkbox-field__copy">
                  <span class="checkbox-field__title">Active</span>
                  <span class="field__hint">Active accounts are shown to customers for manual bank transfer.</span>
                </span>
              </label>
            </div>`
      }
    </div>
    <div class="modal-footer-actions">
      <button type="button" class="btn btn--secondary" data-cancel>Cancel</button>
      <button type="submit" class="btn btn--primary" data-submit>${icon(isEdit ? 'check' : 'plus', 16)}<span>${isEdit ? 'Save changes' : 'Add bank account'}</span></button>
    </div>`;

  const modal = openModal({
    title: isEdit ? 'Edit bank account' : 'Add bank account',
    subtitle: isEdit ? `Update “${account.bankName}”.` : 'Add a demonstration bank account for manual transfers.',
    content: form,
    size: 'md',
  });
  const submitButton = form.querySelector('[data-submit]');
  let busy = false;

  form.querySelector('[data-cancel]').addEventListener('click', () => modal.close('cancel'));
  form.addEventListener('input', (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.matches('.input, .textarea')) {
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
    const bankName = form.elements.namedItem('bankName').value.trim();
    const accountHolderName = form.elements.namedItem('accountHolderName').value.trim();
    const accountNumber = form.elements.namedItem('accountNumber').value.trim();
    const instructions = form.elements.namedItem('instructions').value.trim();
    const activeInput = form.elements.namedItem('isActive');
    let valid = true;

    if (bankName.length < 2 || bankName.length > 150) {
      setFieldError(form, 'bankName', 'Bank name must be between 2 and 150 characters.');
      valid = false;
    }
    if (accountHolderName.length < 2 || accountHolderName.length > 150) {
      setFieldError(form, 'accountHolderName', 'Account holder name must be between 2 and 150 characters.');
      valid = false;
    }
    if (accountNumber.length < 4 || accountNumber.length > 64) {
      setFieldError(form, 'accountNumber', 'Account number must be between 4 and 64 characters.');
      valid = false;
    }
    if (!valid) {
      focusFirstInvalid(form);
      return;
    }

    const payload = { bankName, accountHolderName, accountNumber, instructions: instructions || null };
    if (!isEdit) payload.isActive = activeInput ? activeInput.checked : true;

    busy = true;
    setButtonBusy(submitButton, true, isEdit ? 'Saving…' : 'Adding…');
    try {
      if (isEdit) {
        await api.patch(`/admin/bank-accounts/${account.id}`, payload);
      } else {
        await api.post('/admin/bank-accounts', payload);
      }
      if (!form.isConnected) return;
      modal.close('saved');
      showToast(isEdit ? `“${bankName}” was updated.` : `“${bankName}” was added.`, 'success');
      if (typeof onSaved === 'function') onSaved();
    } catch (error) {
      if (!form.isConnected) return;
      const message = error?.message || 'Could not save the bank account.';
      showFormAlert(form, message, 'error');
      if (/already exists|duplicate/i.test(message)) {
        setFieldError(form, 'accountNumber', message);
        focusFirstInvalid(form);
      }
    } finally {
      busy = false;
      if (submitButton.isConnected) setButtonBusy(submitButton, false);
    }
  });
}

export async function renderBankAccountsPage(container) {
  container.innerHTML = `
    ${pageHeading({
      title: 'Bank Accounts',
      description: 'Demonstration bank accounts shown to customers who choose manual bank transfer. Only active accounts are visible in the app.',
      actionsHtml: `<button type="button" class="btn btn--primary" id="add-bank-account">${icon('plus', 16)}<span>Add bank account</span></button>`,
    })}
    <div class="info-banner info-banner--warning" role="note">
      ${icon('info', 18)}
      <span><strong>Academic demonstration:</strong> keep all bank account details clearly marked as DEMO. Real money must never be sent to these accounts.</span>
    </div>
    <div class="card card--flush">
      <div id="bank-accounts-results">${loadingState('Loading bank accounts…')}</div>
      <div id="bank-accounts-pagination" class="pagination"></div>
    </div>`;

  const results = container.querySelector('#bank-accounts-results');
  const paginationEl = container.querySelector('#bank-accounts-pagination');
  const addButton = container.querySelector('#add-bank-account');
  const state = { page: 1, accounts: [], pagination: null, seq: 0 };

  async function load() {
    const seq = ++state.seq;
    results.innerHTML = loadingState('Loading bank accounts…');
    paginationEl.innerHTML = '';
    try {
      const data = await api.get('/admin/bank-accounts', {
        query: { page: state.page, limit: PAGE_LIMIT },
      });
      if (seq !== state.seq || !results.isConnected) return;
      state.accounts = Array.isArray(data?.bankAccounts) ? data.bankAccounts : [];
      state.pagination = data?.pagination || null;
      if (!state.accounts.length) {
        results.innerHTML = emptyState({
          iconName: 'bank',
          title: 'No bank accounts yet',
          message: 'Add a demonstration bank account so customers can use manual bank transfer.',
          actionHtml: `<button type="button" class="btn btn--primary" data-action="add">${icon('plus', 16)} Add bank account</button>`,
        });
        return;
      }
      results.innerHTML = accountsTable(state.accounts);
      renderPagination(paginationEl, state.pagination, (nextPage) => {
        state.page = nextPage;
        load();
      });
    } catch (error) {
      if (seq !== state.seq || !results.isConnected) return;
      results.innerHTML = '';
      renderErrorState(results, error?.message || 'Could not load bank accounts.', () => load());
    }
  }

  async function handleToggle(account) {
    const nextActive = !account.isActive;
    const confirmed = await confirmDialog({
      title: `${nextActive ? 'Activate' : 'Deactivate'} “${account.bankName}”?`,
      message: nextActive
        ? 'Customers will see this account for manual bank transfers again.'
        : 'Customers will no longer see this account for new bank transfers. Existing payments are not changed.',
      confirmLabel: nextActive ? 'Activate' : 'Deactivate',
      cancelLabel: 'Cancel',
      tone: nextActive ? 'primary' : 'danger',
    });
    if (!confirmed) return;
    try {
      await api.patch(`/admin/bank-accounts/${account.id}/status`, { isActive: nextActive });
      showToast(`“${account.bankName}” was ${nextActive ? 'activated' : 'deactivated'}.`, 'success');
      load();
    } catch (error) {
      showToast(error?.message || 'Could not update the bank account.', 'error');
    }
  }

  function openCreate() {
    openAccountForm({ account: null, onSaved: () => { state.page = 1; load(); } });
  }

  results.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    if (target.dataset.action === 'add') {
      openCreate();
      return;
    }
    const account = state.accounts.find((item) => item.id === Number(target.dataset.id));
    if (!account) return;
    if (target.dataset.action === 'edit') {
      openAccountForm({ account, onSaved: () => load() });
    } else if (target.dataset.action === 'toggle') {
      handleToggle(account);
    }
  });
  addButton.addEventListener('click', openCreate);

  await load();
}
