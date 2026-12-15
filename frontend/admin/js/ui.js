import { escapeHtml } from './utils.js';

const ICONS = {
  dashboard:
    '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  products:
    '<path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3.3 8.2L12 13l8.7-4.8"/><path d="M12 13v8"/>',
  categories:
    '<path d="M20.6 13.4L11 3.8H4v7l9.6 9.6a2 2 0 002.8 0l4.2-4.2a2 2 0 000-2.8z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  inventory:
    '<path d="M12 3l9 4.5-9 4.5-9-4.5L12 3z"/><path d="M3 12l9 4.5 9-4.5"/><path d="M3 16.5L12 21l9-4.5"/>',
  orders:
    '<path d="M9 5h10a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1h4z"/><path d="M9 3h6v4H9z"/><path d="M8 12h8M8 16h5"/>',
  payments:
    '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19"/><path d="M6.5 15h4"/>',
  bank:
    '<path d="M3 10l9-6 9 6"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8"/><path d="M3 21h18"/><path d="M4 18h16"/>',
  reconciliation:
    '<path d="M12 3v18"/><path d="M5 7h14"/><path d="M5 7l-3 6a3 3 0 006 0L5 7z"/><path d="M19 7l-3 6a3 3 0 006 0l-3-6z"/><path d="M8 21h8"/>',
  customers:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><path d="M16 5.2a3.5 3.5 0 010 6.6"/><path d="M18.5 14.4a6.5 6.5 0 013 5.6"/>',
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0115 0"/>',
  logout:
    '<path d="M10 4H5a2 2 0 00-2 2v12a2 2 0 002 2h5"/><path d="M14 8l4 4-4 4"/><path d="M18 12H9"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  refresh: '<path d="M20 11a8 8 0 10-2.3 6.3"/><path d="M20 4v7h-7"/>',
  edit: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 00-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/>',
  eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  alert:
    '<path d="M12 3l10 18H2L12 3z"/><path d="M12 9v5"/><path d="M12 17.5h.01"/>',
  info: '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><path d="M12 7.5h.01"/>',
  chevronLeft: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  chevronRight: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  receipt:
    '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  lock: '<rect x="4.5" y="10" width="15" height="11" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/>',
  leaf: '<path d="M20 4c-9 0-15 4.5-15 11 0 2 .7 3.7 2 5 1.3 1.3 3 2 5 2 6.5 0 11-6 8-18z"/><path d="M4 20c3-6 7-9 12-11"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 13v5a2 2 0 01-2 2H6a2 2 0 01-2-2V8a2 2 0 012-2h5"/>',
};

export function icon(name, size = 18) {
  const paths = ICONS[name] || ICONS.info;
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}

/* -------------------------------------------------------------------------- */
/* Toasts                                                                      */
/* -------------------------------------------------------------------------- */

function getToastRegion() {
  let region = document.getElementById('toast-region');
  if (!region) {
    region = document.createElement('div');
    region.id = 'toast-region';
    region.className = 'toast-region';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  return region;
}

export function showToast(message, type = 'success') {
  const region = getToastRegion();
  const iconName = type === 'error' ? 'alert' : type === 'warning' ? 'alert' : type === 'info' ? 'info' : 'check';
  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.innerHTML = `<span class="toast__icon">${icon(iconName, 18)}</span><span class="toast__text"></span><button type="button" class="toast__close" aria-label="Dismiss notification">${icon('close', 15)}</button>`;
  toast.querySelector('.toast__text').textContent = String(message ?? '');
  let timer = null;
  const remove = () => {
    if (!toast.isConnected) return;
    if (timer) clearTimeout(timer);
    toast.remove();
  };
  toast.querySelector('.toast__close').addEventListener('click', remove);
  region.appendChild(toast);
  timer = setTimeout(remove, type === 'error' ? 7000 : 4800);
  return toast;
}

/* -------------------------------------------------------------------------- */
/* Modals                                                                      */
/* -------------------------------------------------------------------------- */

const modalStack = [];
let modalIdCounter = 0;

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function visibleFocusable(container) {
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getClientRects().length > 0
  );
}

export function openModal({
  title,
  subtitle = '',
  content = '',
  size = 'md',
  onClose = null,
  dismissible = true,
}) {
  const id = ++modalIdCounter;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.style.zIndex = String(1000 + modalStack.length);
  overlay.innerHTML = `
    <div class="modal modal--${size}" role="dialog" aria-modal="true" aria-labelledby="modal-title-${id}" tabindex="-1">
      <div class="modal__header">
        <div class="modal__heading">
          <h2 class="modal__title" id="modal-title-${id}">${escapeHtml(title)}</h2>
          ${subtitle ? `<p class="modal__subtitle">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="icon-btn modal__close" data-modal-close aria-label="Close dialog">${icon('close', 20)}</button>
      </div>
      <div class="modal__body"></div>
    </div>`;

  const dialog = overlay.querySelector('.modal');
  const body = overlay.querySelector('.modal__body');
  const closeButton = overlay.querySelector('[data-modal-close]');

  if (content instanceof Node) {
    body.appendChild(content);
  } else {
    body.innerHTML = content;
  }

  document.body.appendChild(overlay);
  document.body.classList.add('modal-open');

  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let isDismissible = dismissible;
  let closed = false;

  function close(reason = 'dismiss') {
    if (closed) return;
    closed = true;
    overlay.remove();
    const index = modalStack.findIndex((entry) => entry.overlay === overlay);
    if (index >= 0) modalStack.splice(index, 1);
    document.removeEventListener('keydown', onKeyDown);
    if (modalStack.length === 0) document.body.classList.remove('modal-open');
    if (typeof onClose === 'function') onClose(reason);
    if (previousFocus && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
  }

  function onKeyDown(event) {
    if (modalStack.length === 0 || modalStack[modalStack.length - 1].overlay !== overlay) return;
    if (event.key === 'Escape') {
      if (isDismissible) {
        event.preventDefault();
        close('escape');
      }
      return;
    }
    if (event.key === 'Tab') {
      const focusable = visibleFocusable(dialog);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeInside = dialog.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || !activeInside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !activeInside)) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  closeButton.addEventListener('click', () => {
    if (isDismissible) close('button');
  });
  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay && isDismissible) close('backdrop');
  });
  document.addEventListener('keydown', onKeyDown);
  modalStack.push({ overlay, close });

  requestAnimationFrame(() => {
    if (closed) return;
    const autofocus = dialog.querySelector('[autofocus]');
    const bodyFocusable = visibleFocusable(body);
    const headerFocusable = visibleFocusable(dialog);
    const target = autofocus || bodyFocusable[0] || headerFocusable[0] || dialog;
    target.focus({ preventScroll: true });
  });

  return {
    overlay,
    dialog,
    body,
    close,
    isClosed: () => closed,
    setDismissible(value) {
      isDismissible = Boolean(value);
    },
    setTitle(nextTitle, nextSubtitle = '') {
      overlay.querySelector('.modal__title').textContent = nextTitle;
      const subtitleEl = overlay.querySelector('.modal__subtitle');
      if (subtitleEl) subtitleEl.textContent = nextSubtitle;
    },
  };
}

export function closeAllModals() {
  while (modalStack.length > 0) {
    const top = modalStack[modalStack.length - 1];
    top.close('navigation');
  }
}

export function confirmDialog({
  title,
  message = '',
  detail = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
}) {
  return new Promise((resolve) => {
    let settled = false;
    const content = document.createElement('div');
    content.className = 'confirm-dialog';
    content.innerHTML = `
      <div class="confirm-dialog__body">
        <span class="confirm-dialog__icon confirm-dialog__icon--${tone === 'danger' ? 'danger' : 'info'}">${icon(tone === 'danger' ? 'alert' : 'info', 22)}</span>
        <div class="confirm-dialog__copy">
          <p class="confirm-dialog__message"></p>
          ${detail ? '<p class="confirm-dialog__detail"></p>' : ''}
        </div>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn--secondary" data-cancel>${escapeHtml(cancelLabel)}</button>
        <button type="button" class="btn ${tone === 'danger' ? 'btn--danger' : 'btn--primary'}" data-confirm>${escapeHtml(confirmLabel)}</button>
      </div>`;
    content.querySelector('.confirm-dialog__message').textContent = message;
    if (detail) content.querySelector('.confirm-dialog__detail').textContent = detail;

    const modal = openModal({
      title,
      content,
      size: 'sm',
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
    });

    const cancelButton = content.querySelector('[data-cancel]');
    const confirmButton = content.querySelector('[data-confirm]');
    cancelButton.addEventListener('click', () => modal.close('cancel'));
    confirmButton.addEventListener('click', () => {
      if (settled) return;
      settled = true;
      modal.close('confirm');
      resolve(true);
    });
    requestAnimationFrame(() => {
      if (modal.isClosed()) return;
      (tone === 'danger' ? cancelButton : confirmButton).focus();
    });
  });
}

/* -------------------------------------------------------------------------- */
/* States, form feedback, buttons                                              */
/* -------------------------------------------------------------------------- */

export function loadingState(label = 'Loading…') {
  return `<div class="state state--loading" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span><p class="state__text">${escapeHtml(label)}</p></div>`;
}

export function emptyState({ iconName = 'info', title, message = '', actionHtml = '' }) {
  return `<div class="state state--empty"><span class="state__icon">${icon(iconName, 26)}</span><h3 class="state__title">${escapeHtml(title)}</h3>${message ? `<p class="state__text">${escapeHtml(message)}</p>` : ''}${actionHtml}</div>`;
}

export function renderErrorState(container, message, onRetry) {
  if (!container) return;
  container.innerHTML = `<div class="state state--error" role="alert"><span class="state__icon">${icon('alert', 26)}</span><h3 class="state__title">Something went wrong</h3><p class="state__text">${escapeHtml(message || 'The request failed. Try again.')}</p><button type="button" class="btn btn--secondary" data-retry>${icon('refresh', 16)} Try again</button></div>`;
  const retryButton = container.querySelector('[data-retry]');
  if (retryButton && typeof onRetry === 'function') {
    retryButton.addEventListener('click', onRetry);
  }
}

export function setButtonBusy(button, busy, busyLabel = 'Working…') {
  if (!(button instanceof HTMLButtonElement)) return;
  if (busy) {
    if (button.dataset.originalHtml === undefined) {
      button.dataset.originalHtml = button.innerHTML;
    }
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.innerHTML = `<span class="spinner spinner--sm" aria-hidden="true"></span><span>${escapeHtml(busyLabel)}</span>`;
  } else {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    if (button.dataset.originalHtml !== undefined) {
      button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
    }
  }
}

export function clearFormErrors(form) {
  form.querySelectorAll('.field__error').forEach((errorEl) => {
    errorEl.textContent = '';
  });
  form.querySelectorAll('[aria-invalid="true"]').forEach((input) => {
    input.classList.remove('input--invalid');
    input.removeAttribute('aria-invalid');
  });
  showFormAlert(form, '');
}

export function setFieldError(form, name, message) {
  const field = form.elements.namedItem(name);
  if (!field) return;
  const input = field instanceof RadioNodeList ? field[0] : field;
  if (!(input instanceof HTMLElement)) return;
  input.classList.add('input--invalid');
  input.setAttribute('aria-invalid', 'true');
  const fieldWrapper = input.closest('.field');
  const errorEl = fieldWrapper?.querySelector('.field__error');
  if (errorEl) errorEl.textContent = message;
}

export function focusFirstInvalid(form) {
  const invalid = form.querySelector('.input--invalid');
  if (invalid instanceof HTMLElement) invalid.focus();
}

export function showFormAlert(form, message, type = 'error') {
  const alert = form.querySelector('.form-alert');
  if (!alert) return;
  if (!message) {
    alert.hidden = true;
    alert.innerHTML = '';
    return;
  }
  alert.hidden = false;
  alert.className = `form-alert form-alert--${type === 'warning' ? 'warning' : type === 'info' ? 'info' : 'error'}`;
  alert.innerHTML = `${icon(type === 'error' ? 'alert' : 'info', 18)}<span></span>`;
  alert.querySelector('span').textContent = String(message);
}

/* -------------------------------------------------------------------------- */
/* Pagination and small display helpers                                        */
/* -------------------------------------------------------------------------- */

export function renderPagination(container, pagination, onPage) {
  if (!container) return;
  container.innerHTML = '';
  if (!pagination || !Number.isFinite(pagination.totalPages) || pagination.totalPages < 1) {
    return;
  }

  const page = Number(pagination.page) || 1;
  const totalPages = Number(pagination.totalPages) || 1;
  const total = Number(pagination.total) || 0;
  const limit = Number(pagination.limit) || 10;
  const start = total === 0 ? 0 : (page - 1) * limit + 1;
  const end = Math.min(page * limit, total);

  const items = [];
  for (let index = 1; index <= totalPages; index += 1) {
    if (index === 1 || index === totalPages || Math.abs(index - page) <= 1) {
      items.push(index);
    } else if (items[items.length - 1] !== 'ellipsis') {
      items.push('ellipsis');
    }
  }

  container.innerHTML = `
    <div class="pagination__info">Showing ${start}–${end} of ${total}</div>
    <nav class="pagination__controls" aria-label="Pagination">
      <button type="button" class="btn btn--ghost btn--sm pagination__arrow" data-page="${page - 1}" aria-label="Previous page" ${page <= 1 ? 'disabled' : ''}>${icon('chevronLeft', 16)}</button>
      ${items
        .map((item) =>
          item === 'ellipsis'
            ? '<span class="pagination__ellipsis" aria-hidden="true">…</span>'
            : `<button type="button" class="btn btn--sm pagination__page ${item === page ? 'is-current' : 'btn--ghost'}" data-page="${item}" ${item === page ? 'aria-current="page"' : ''}>${item}</button>`
        )
        .join('')}
      <button type="button" class="btn btn--ghost btn--sm pagination__arrow" data-page="${page + 1}" aria-label="Next page" ${page >= totalPages ? 'disabled' : ''}>${icon('chevronRight', 16)}</button>
    </nav>`;

  container.querySelectorAll('button[data-page]').forEach((button) => {
    button.addEventListener('click', () => {
      const nextPage = Number(button.dataset.page);
      if (Number.isInteger(nextPage) && nextPage >= 1 && nextPage <= totalPages && nextPage !== page) {
        onPage(nextPage);
      }
    });
  });
}

export function productThumb(product, size = '') {
  const url = product?.imageUrl;
  const sizeClass = size ? ` product-thumb--${size}` : '';
  const fallback = `<span class="product-thumb__fallback" ${url ? 'hidden' : ''}>${icon('leaf', size === 'lg' ? 30 : 20)}</span>`;
  if (!url) {
    return `<span class="product-thumb product-thumb--placeholder${sizeClass}" aria-hidden="true">${fallback}</span>`;
  }
  return `<span class="product-thumb${sizeClass}"><img src="${escapeHtml(url)}" alt="" loading="lazy" data-product-image>${fallback}</span>`;
}

export function pageHeading({ title, description = '', actionsHtml = '' }) {
  return `
    <div class="page-heading">
      <div class="page-heading__copy">
        <h2 class="page-heading__title">${escapeHtml(title)}</h2>
        ${description ? `<p class="page-heading__description">${escapeHtml(description)}</p>` : ''}
      </div>
      ${actionsHtml ? `<div class="page-heading__actions">${actionsHtml}</div>` : ''}
    </div>`;
}
