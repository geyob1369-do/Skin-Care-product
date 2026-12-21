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
  setButtonBusy,
  setFieldError,
  showFormAlert,
  showToast,
} from '../ui.js';
import { escapeHtml, formatDateTime, formatNumber } from '../utils.js';

function categoryThumb(category) {
  const url = category?.imageUrl;
  const fallback = `<span class="product-thumb__fallback" ${url ? 'hidden' : ''}>${icon('categories', 20)}</span>`;
  if (!url) {
    return `<span class="product-thumb product-thumb--placeholder" aria-hidden="true">${fallback}</span>`;
  }
  return `<span class="product-thumb"><img src="${escapeHtml(url)}" alt="" loading="lazy" data-product-image>${fallback}</span>`;
}

function categoriesTable(categories) {
  return `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Category</th>
            <th scope="col">Description</th>
            <th scope="col" class="cell-right">Products</th>
            <th scope="col" class="cell-nowrap">Updated</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${categories
            .map((category) => {
              const name = escapeHtml(category.name || 'Category');
              const description = category.description
                ? escapeHtml(category.description)
                : '<span class="muted">No description provided.</span>';
              return `
                <tr>
                  <td>
                    <div class="entity-cell">
                      ${categoryThumb(category)}
                      <div class="entity-cell__text">
                        <div class="cell-strong">${name}</div>
                        <div class="cell-sub">Category #${escapeHtml(category.id)}</div>
                      </div>
                    </div>
                  </td>
                  <td>${description}</td>
                  <td class="cell-right cell-nowrap">${escapeHtml(formatNumber(category.productCount ?? 0))}</td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(category.updatedAt))}</td>
                  <td class="cell-actions">
                    <div class="table-actions">
                      <button type="button" class="btn btn--ghost btn--sm" data-action="edit" data-id="${escapeHtml(category.id)}">
                        ${icon('edit', 15)}<span>Edit</span>
                      </button>
                      <button type="button" class="btn btn--danger-outline btn--sm" data-action="delete" data-id="${escapeHtml(category.id)}">
                        ${icon('close', 15)}<span>Delete</span>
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

function openCategoryForm({ category = null, onSaved }) {
  const isEdit = Boolean(category);
  const current = category || {};
  const form = document.createElement('form');
  form.className = 'form';
  form.noValidate = true;
  form.innerHTML = `
    <div class="form-alert" role="alert" hidden></div>
    <div class="form-grid">
      <div class="field field--full">
        <label for="category-name">Category name <span aria-hidden="true">*</span></label>
        <input id="category-name" name="name" class="input" type="text" maxlength="100" autocomplete="off" required
          value="${escapeHtml(current.name || '')}" placeholder="Facial Care">
        <p class="field__hint">2 to 100 characters. Names must be unique.</p>
        <p class="field__error"></p>
      </div>
      <div class="field field--full">
        <label for="category-image">Image URL <span class="field__optional">optional</span></label>
        <input id="category-image" name="imageUrl" class="input" type="url" maxlength="1000" autocomplete="off"
          value="${escapeHtml(current.imageUrl || '')}" placeholder="https://...">
        <p class="field__hint">An http(s) link to a category image.</p>
        <p class="field__error"></p>
      </div>
      <div class="field field--full">
        <label for="category-description">Description <span class="field__optional">optional</span></label>
        <textarea id="category-description" name="description" class="textarea" maxlength="1000"
          placeholder="Short description shown to help customers browse.">${escapeHtml(current.description || '')}</textarea>
        <p class="field__error"></p>
      </div>
    </div>
    <div class="modal-footer-actions">
      <button type="button" class="btn btn--secondary" data-cancel>Cancel</button>
      <button type="submit" class="btn btn--primary" data-submit>
        ${icon(isEdit ? 'check' : 'plus', 16)}<span>${isEdit ? 'Save changes' : 'Create category'}</span>
      </button>
    </div>`;

  const modal = openModal({
    title: isEdit ? 'Edit category' : 'Add category',
    subtitle: isEdit ? `Update “${category.name}”.` : 'Create a new product category.',
    content: form,
    size: 'md',
  });
  const submitButton = form.querySelector('[data-submit]');
  const cancelButton = form.querySelector('[data-cancel]');
  let busy = false;

  cancelButton.addEventListener('click', () => modal.close('cancel'));
  form.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.matches('.input, .textarea')) {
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
    const name = form.elements.namedItem('name').value.trim();
    const imageUrl = form.elements.namedItem('imageUrl').value.trim();
    const description = form.elements.namedItem('description').value.trim();
    let valid = true;

    if (name.length < 2 || name.length > 100) {
      setFieldError(form, 'name', 'Category name must be between 2 and 100 characters.');
      valid = false;
    }
    if (imageUrl && !/^https?:\/\/[^\s]+$/i.test(imageUrl)) {
      setFieldError(form, 'imageUrl', 'Enter a valid http(s) image URL or leave it empty.');
      valid = false;
    }
    if (description.length > 1000) {
      setFieldError(form, 'description', 'Description must not be longer than 1000 characters.');
      valid = false;
    }
    if (!valid) {
      focusFirstInvalid(form);
      return;
    }

    const payload = { name, description: description || null, imageUrl: imageUrl || null };
    busy = true;
    setButtonBusy(submitButton, true, isEdit ? 'Saving…' : 'Creating…');
    try {
      if (isEdit) {
        await api.patch(`/admin/categories/${category.id}`, payload);
      } else {
        await api.post('/admin/categories', payload);
      }
      if (!form.isConnected) return;
      modal.close('saved');
      showToast(isEdit ? `“${name}” was updated.` : `“${name}” was created.`, 'success');
      if (typeof onSaved === 'function') onSaved();
    } catch (error) {
      if (!form.isConnected) return;
      const message = error?.message || 'Could not save the category.';
      showFormAlert(form, message, 'error');
      if (/name|already exists/i.test(message)) {
        setFieldError(form, 'name', message);
        focusFirstInvalid(form);
      }
    } finally {
      busy = false;
      if (submitButton.isConnected) setButtonBusy(submitButton, false);
    }
  });
}

export async function renderCategoriesPage(container) {
  container.innerHTML = `
    ${pageHeading({
      title: 'Categories',
      description: 'Create, edit and delete the product categories used by the customer app. A category with products cannot be deleted.',
      actionsHtml: `<button type="button" class="btn btn--primary" id="add-category">${icon('plus', 16)}<span>Add category</span></button>`,
    })}
    <div class="card card--flush">
      <div class="card__toolbar">
        <div class="toolbar__search search-field">
          <span class="search-field__icon">${icon('search', 18)}</span>
          <label class="sr-only" for="category-search">Search categories</label>
          <input id="category-search" class="input" type="search" autocomplete="off" placeholder="Search categories by name or description…">
        </div>
        <div class="toolbar__actions">
          <button type="button" class="btn btn--secondary" id="categories-refresh">${icon('refresh', 16)}<span>Refresh</span></button>
        </div>
      </div>
      <div id="categories-content">${loadingState('Loading categories…')}</div>
    </div>`;

  const content = container.querySelector('#categories-content');
  const searchInput = container.querySelector('#category-search');
  const refreshButton = container.querySelector('#categories-refresh');
  const addButton = container.querySelector('#add-category');
  const state = { categories: [], loaded: false, seq: 0 };

  function matching() {
    const term = searchInput.value.trim().toLowerCase();
    if (!term) return state.categories;
    return state.categories.filter((category) =>
      `${category.name || ''} ${category.description || ''}`.toLowerCase().includes(term)
    );
  }

  function render() {
    if (!state.loaded) return;
    const filtered = matching();
    if (!state.categories.length) {
      content.innerHTML = emptyState({
        iconName: 'categories',
        title: 'No categories yet',
        message: 'Add your first category before creating products.',
        actionHtml: `<button type="button" class="btn btn--primary" data-action="add">${icon('plus', 16)} Add category</button>`,
      });
      return;
    }
    if (!filtered.length) {
      content.innerHTML = emptyState({
        iconName: 'search',
        title: 'No categories match your search',
        message: 'Try a different search word.',
        actionHtml: '<button type="button" class="btn btn--secondary" data-action="clear-search">Clear search</button>',
      });
      return;
    }
    content.innerHTML = categoriesTable(filtered);
  }

  async function load({ silent = false } = {}) {
    const seq = ++state.seq;
    if (!silent) {
      content.innerHTML = loadingState('Loading categories…');
      content.setAttribute('aria-busy', 'true');
    }
    try {
      const data = await api.get('/admin/categories');
      if (seq !== state.seq || !content.isConnected) return;
      state.categories = Array.isArray(data?.categories) ? data.categories : [];
      state.loaded = true;
      render();
    } catch (error) {
      if (seq !== state.seq || !content.isConnected) return;
      content.innerHTML = '';
      renderErrorState(content, error?.message || 'Could not load categories.', () => load());
    } finally {
      if (content.isConnected) content.removeAttribute('aria-busy');
    }
  }

  async function handleDelete(category) {
    const confirmed = await confirmDialog({
      title: `Delete “${category.name}”?`,
      message:
        category.productCount > 0
          ? `This category still has ${category.productCount} product(s). Move or delete those products first.`
          : 'The category will be removed from the catalog. This cannot be undone.',
      confirmLabel: 'Delete category',
      cancelLabel: 'Cancel',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await api.delete(`/admin/categories/${category.id}`);
      showToast(`“${category.name}” was deleted.`, 'success');
      load({ silent: true });
    } catch (error) {
      showToast(error?.message || 'Could not delete the category.', 'error');
    }
  }

  content.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.dataset.action;
    if (action === 'add') {
      openCategoryForm({ category: null, onSaved: () => load({ silent: true }) });
      return;
    }
    if (action === 'clear-search') {
      searchInput.value = '';
      render();
      return;
    }
    const category = state.categories.find((item) => item.id === Number(target.dataset.id));
    if (!category) return;
    if (action === 'edit') {
      openCategoryForm({ category, onSaved: () => load({ silent: true }) });
    } else if (action === 'delete') {
      handleDelete(category);
    }
  });

  addButton.addEventListener('click', () => {
    openCategoryForm({ category: null, onSaved: () => load({ silent: true }) });
  });
  searchInput.addEventListener('input', render);
  refreshButton.addEventListener('click', async () => {
    setButtonBusy(refreshButton, true, 'Refreshing…');
    await load({ silent: true });
    if (refreshButton.isConnected) setButtonBusy(refreshButton, false);
  });

  await load();
}
