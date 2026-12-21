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
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PRICE_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;

function productQuery(state) {
  return {
    page: state.page,
    limit: PAGE_LIMIT,
    search: state.search || undefined,
    categoryId: state.categoryId || undefined,
    isAvailable: state.status || undefined,
  };
}

function detailItem(label, valueHtml) {
  return `
    <div class="detail-item">
      <div class="detail-item__label">${escapeHtml(label)}</div>
      <div class="detail-item__value">${valueHtml}</div>
    </div>`;
}

function productsTable(products) {
  return `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col">Category</th>
            <th scope="col" class="cell-right">Price</th>
            <th scope="col">Stock</th>
            <th scope="col">Status</th>
            <th scope="col" class="cell-nowrap">Created</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${products
            .map((product) => {
              const active = Boolean(product.isAvailable);
              const name = escapeHtml(product.name || 'Product');
              return `
                <tr>
                  <td>
                    <div class="entity-cell">
                      ${productThumb(product)}
                      <div class="entity-cell__text">
                        <div class="cell-strong">${name}</div>
                        <div class="cell-sub">${escapeHtml(product.slug || '')}</div>
                      </div>
                    </div>
                  </td>
                  <td>${escapeHtml(product.category?.name || '—')}</td>
                  <td class="cell-right cell-nowrap">${escapeHtml(formatMoney(product.price, 'ETB'))}</td>
                  <td class="cell-nowrap">${stockBadge(product.stockQuantity)}</td>
                  <td>${statusBadge(active ? 'Active' : 'Inactive')}</td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(product.createdAt))}</td>
                  <td class="cell-actions">
                    <div class="table-actions">
                      <button type="button" class="btn btn--ghost btn--sm" data-action="view" data-id="${product.id}" title="View details">
                        ${icon('eye', 15)}<span>View</span>
                      </button>
                      <button type="button" class="btn btn--ghost btn--sm" data-action="edit" data-id="${product.id}" title="Edit product">
                        ${icon('edit', 15)}<span>Edit</span>
                      </button>
                      <button type="button" class="btn btn--ghost btn--sm" data-action="stock" data-id="${product.id}" title="Adjust stock">
                        ${icon('inventory', 15)}<span>Stock</span>
                      </button>
                      <button
                        type="button"
                        class="btn btn--sm ${active ? 'btn--danger-outline' : 'btn--secondary'}"
                        data-action="toggle"
                        data-id="${product.id}"
                        title="${active ? 'Deactivate product' : 'Activate product'}"
                      >
                        ${icon(active ? 'lock' : 'check', 15)}<span>${active ? 'Deactivate' : 'Activate'}</span>
                      </button>
                      <button
                        type="button"
                        class="btn btn--danger-outline btn--sm"
                        data-action="delete"
                        data-id="${product.id}"
                        title="Delete product"
                      >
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

function fieldErrorMap(message) {
  const text = String(message || '');
  if (/slug already exists/i.test(text)) return { field: 'slug' };
  if (/^name\b/i.test(text)) return { field: 'name' };
  if (/^slug\b/i.test(text)) return { field: 'slug' };
  if (/^price\b/i.test(text)) return { field: 'price' };
  if (/^stockQuantity\b/i.test(text)) return { field: 'stockQuantity' };
  if (/^rating\b/i.test(text)) return { field: 'rating' };
  if (/^description\b/i.test(text)) return { field: 'description' };
  if (/categor/i.test(text)) return { field: 'categoryId' };
  return null;
}

function imagesManagerHtml(product) {
  const images = Array.isArray(product.images) ? product.images : [];
  if (!images.length) {
    return '<p class="detail-item__value muted">No product images yet. Upload the first image below.</p>';
  }
  return `
    <div class="payment-list">
      ${images
        .map(
          (image) => `
            <article class="payment-card" data-image-id="${escapeHtml(image.id)}">
              <div class="payment-card__head">
                <div class="cluster">
                  <span class="product-thumb product-thumb--lg"><img src="${escapeHtml(image.imageUrl)}" alt="Product image #${escapeHtml(image.id)}" loading="lazy" data-product-image><span class="product-thumb__fallback" hidden>${icon('leaf', 30)}</span></span>
                  ${image.isPrimary ? '<span class="badge badge--green">Primary image</span>' : '<span class="badge badge--neutral">Gallery image</span>'}
                </div>
                <div class="table-actions">
                  ${
                    image.isPrimary
                      ? ''
                      : `<button type="button" class="btn btn--secondary btn--sm" data-image-action="primary" data-image-id="${escapeHtml(image.id)}">${icon('check', 15)}<span>Set as primary</span></button>`
                  }
                  <button type="button" class="btn btn--danger-outline btn--sm" data-image-action="delete" data-image-id="${escapeHtml(image.id)}">${icon('close', 15)}<span>Delete</span></button>
                </div>
              </div>
            </article>`
        )
        .join('')}
    </div>`;
}

function renderProductDetails(content, product, modal, onEdit, { onImagesChanged } = {}) {
  const active = Boolean(product.isAvailable);
  const name = escapeHtml(product.name || 'Product');
  modal.setTitle(product.name || 'Product details', `Product #${product.id}`);

  content.innerHTML = `
    <div class="profile-head">
      ${productThumb(product, 'lg')}
      <div>
        <div class="profile-name">${name}</div>
        <div class="profile-email">${escapeHtml(product.slug || '')}</div>
        <div class="cluster" style="margin-top: 10px">
          ${statusBadge(active ? 'Active' : 'Inactive')}
          ${stockBadge(product.stockQuantity)}
        </div>
      </div>
    </div>

    <div class="detail-section">
      <h3 class="detail-section__title">${icon('products', 18)} Product information</h3>
      <div class="detail-grid">
        ${detailItem('Price', escapeHtml(formatMoney(product.price, 'ETB')))}
        ${detailItem('Stock quantity', stockBadge(product.stockQuantity))}
        ${detailItem('Category', escapeHtml(product.category?.name || '—'))}
        ${detailItem('Rating', escapeHtml(formatNumber(product.rating)))}
        ${detailItem('Availability', statusBadge(active ? 'Active' : 'Inactive'))}
        ${detailItem('Product ID', `#${escapeHtml(product.id)}`)}
        ${detailItem('Created', escapeHtml(formatDateTime(product.createdAt)))}
        ${detailItem('Last updated', escapeHtml(formatDateTime(product.updatedAt)))}
      </div>
    </div>

    <div class="detail-section">
      <h3 class="detail-section__title">${icon('info', 18)} Description</h3>
      ${
        product.description
          ? `<p class="detail-item__value text-preline">${escapeHtml(product.description)}</p>`
          : '<p class="detail-item__value muted">No description provided.</p>'
      }
    </div>

    <div class="detail-section" id="product-images-section">
      <h3 class="detail-section__title">${icon('eye', 18)} Product images</h3>
      <div id="product-images-list">${imagesManagerHtml(product)}</div>
      <form id="product-image-form" class="form" novalidate>
        <div class="form-alert" role="alert" hidden></div>
        <div class="form-grid">
          <div class="field field--full">
            <label for="product-image-file">Upload product image <span aria-hidden="true">*</span></label>
            <input id="product-image-file" name="image" class="input" type="file" accept="image/jpeg,image/png,image/webp" required>
            <p class="field__hint">JPEG, PNG or WebP, up to 5 MB. The file is stored by the backend and shown in the customer app.</p>
            <p class="field__error"></p>
          </div>
          <div class="field field--full">
            <label class="checkbox-field" for="product-image-primary">
              <input type="checkbox" id="product-image-primary" name="isPrimary">
              <span class="checkbox-field__copy">
                <span class="checkbox-field__title">Make this the primary image</span>
                <span class="field__hint">The first uploaded image always becomes primary.</span>
              </span>
            </label>
          </div>
        </div>
        <div class="modal-footer-actions">
          <button type="submit" class="btn btn--secondary" id="product-image-upload">${icon('plus', 16)}<span>Upload image</span></button>
        </div>
      </form>
    </div>

    <div class="modal-footer-actions">
      <button type="button" class="btn btn--secondary" data-details-close>Close</button>
      <button type="button" class="btn btn--primary" data-details-edit>${icon('edit', 16)}<span>Edit product</span></button>
    </div>`;

  content.querySelector('[data-details-close]').addEventListener('click', () => modal.close('close'));
  content.querySelector('[data-details-edit]').addEventListener('click', () => {
    modal.close('edit');
    if (typeof onEdit === 'function') onEdit(product);
  });

  let currentProduct = product;

  function refreshImages(updatedProduct) {
    if (!updatedProduct) return;
    currentProduct = updatedProduct;
    const list = content.querySelector('#product-images-list');
    if (list) list.innerHTML = imagesManagerHtml(updatedProduct);
    const headerThumb = content.querySelector('.profile-head .product-thumb');
    if (headerThumb) {
      const url = updatedProduct.imageUrl || updatedProduct.images?.[0]?.imageUrl || '';
      headerThumb.outerHTML = productThumb({ imageUrl: url }, 'lg');
    }
    if (typeof onImagesChanged === 'function') onImagesChanged(updatedProduct);
  }

  content.querySelector('#product-images-list').addEventListener('click', async (event) => {
    const button = event.target instanceof Element ? event.target.closest('[data-image-action]') : null;
    if (!button) return;
    const imageId = Number(button.dataset.imageId);
    if (!Number.isInteger(imageId) || imageId < 1) return;
    const action = button.dataset.imageAction;
    if (action === 'delete') {
      const confirmed = await confirmDialog({
        title: 'Delete this product image?',
        message: 'The image is removed from the product. If it was the primary image, another image becomes primary.',
        confirmLabel: 'Delete image',
        cancelLabel: 'Cancel',
        tone: 'danger',
      });
      if (!confirmed || !content.isConnected) return;
    }
    setButtonBusy(button, true, action === 'delete' ? 'Deleting…' : 'Updating…');
    try {
      const result =
        action === 'delete'
          ? await api.delete(`/admin/products/${currentProduct.id}/images/${imageId}`)
          : await api.patch(`/admin/products/${currentProduct.id}/images/${imageId}/primary`, {});
      if (!content.isConnected) return;
      showToast(action === 'delete' ? 'Product image deleted.' : 'Primary product image updated.', 'success');
      refreshImages(result?.product);
    } catch (error) {
      if (button.isConnected) setButtonBusy(button, false);
      showToast(error?.message || 'Could not update the product image.', 'error');
    }
  });

  const imageForm = content.querySelector('#product-image-form');
  const uploadButton = content.querySelector('#product-image-upload');
  imageForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (uploadButton.disabled) return;
    clearFormErrors(imageForm);
    const fileInput = imageForm.querySelector('#product-image-file');
    const file = fileInput.files && fileInput.files[0];
    if (!file) {
      setFieldError(imageForm, 'image', 'Choose an image file to upload.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setFieldError(imageForm, 'image', 'Choose a JPEG, PNG or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFieldError(imageForm, 'image', 'The image must be 5 MB or smaller.');
      return;
    }
    const formData = new FormData();
    formData.append('image', file);
    if (imageForm.querySelector('#product-image-primary').checked) {
      formData.append('isPrimary', 'true');
    }
    setButtonBusy(uploadButton, true, 'Uploading…');
    try {
      const result = await api.upload(`/admin/products/${currentProduct.id}/images`, formData);
      if (!content.isConnected) return;
      imageForm.reset();
      showToast('Product image uploaded.', 'success');
      refreshImages(result?.product);
    } catch (error) {
      if (!content.isConnected) return;
      const message = error?.message || 'Could not upload the image.';
      showFormAlert(imageForm, message, 'error');
    } finally {
      if (uploadButton.isConnected) setButtonBusy(uploadButton, false);
    }
  });
}

function openProductDetails(productId, onEdit, onImagesChanged) {
  const content = document.createElement('div');
  content.className = 'modal-content-stack';
  const modal = openModal({
    title: 'Product details',
    subtitle: `Product #${productId}`,
    content,
    size: 'lg',
  });

  async function load() {
    content.innerHTML = loadingState('Loading product details…');
    try {
      const data = await api.get(`/admin/products/${productId}`);
      if (modal.isClosed() || !content.isConnected) return;
      const product = data?.product;
      if (!product) {
        throw new Error('The server returned an invalid product response.');
      }
      renderProductDetails(content, product, modal, onEdit, {
        onImagesChanged: (updatedProduct) => {
          if (typeof onImagesChanged === 'function') onImagesChanged(updatedProduct);
        },
      });
    } catch (error) {
      if (modal.isClosed() || !content.isConnected) return;
      renderErrorState(content, error?.message || 'Could not load product details.', () => load());
    }
  }

  load();
}

function renderProductForm({ product, categories }) {
  const isEdit = Boolean(product);
  const current = product || {};
  const ratingValue = isEdit ? Number(current.rating ?? 0).toFixed(1) : '0';
  const priceValue = isEdit ? Number(current.price ?? 0).toFixed(2) : '';

  const form = document.createElement('form');
  form.id = 'product-form';
  form.className = 'form';
  form.noValidate = true;
  form.innerHTML = `
    <div class="form-alert" role="alert" hidden></div>

    <div class="form-grid">
      <div class="field field--full">
        <label for="product-name">Product name <span aria-hidden="true">*</span></label>
        <input
          id="product-name"
          name="name"
          class="input"
          type="text"
          maxlength="150"
          autocomplete="off"
          required
          value="${escapeHtml(current.name || '')}"
          placeholder="Gentle Oat Cleanser"
        >
        <p class="field__error"></p>
      </div>

      <div class="field">
        <label for="product-category">Category <span aria-hidden="true">*</span></label>
        <select id="product-category" name="categoryId" class="select" required>
          <option value="">Select a category</option>
          ${categories
            .map(
              (category) =>
                `<option value="${category.id}" ${
                  isEdit && Number(current.category?.id) === Number(category.id) ? 'selected' : ''
                }>${escapeHtml(category.name)}</option>`
            )
            .join('')}
        </select>
        <p class="field__error"></p>
      </div>

      <div class="field">
        <label for="product-slug">Slug <span class="field__optional">${isEdit ? '' : 'optional'}</span></label>
        <input
          id="product-slug"
          name="slug"
          class="input"
          type="text"
          maxlength="100"
          autocomplete="off"
          value="${escapeHtml(current.slug || '')}"
          placeholder="gentle-oat-cleanser"
        >
        <p class="field__hint">Lowercase letters, numbers and single hyphens.${
          isEdit ? '' : ' Generated from the name when left empty.'
        }</p>
        <p class="field__error"></p>
      </div>

      <div class="field">
        <label for="product-price">Price (ETB) <span aria-hidden="true">*</span></label>
        <input
          id="product-price"
          name="price"
          class="input"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          required
          value="${escapeHtml(priceValue)}"
          placeholder="1250.00"
        >
        <p class="field__hint">Non-negative amount, up to 2 decimal places.</p>
        <p class="field__error"></p>
      </div>

      <div class="field">
        <label for="product-rating">Rating <span class="field__optional">optional</span></label>
        <input
          id="product-rating"
          name="rating"
          class="input"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          value="${escapeHtml(ratingValue)}"
          placeholder="0.0"
        >
        <p class="field__hint">0 to 5, up to 1 decimal place${isEdit ? '.' : '. Defaults to 0.'}</p>
        <p class="field__error"></p>
      </div>

      ${
        isEdit
          ? `
            <div class="field field--full">
              <p class="field__hint">
                Current stock: <strong>${escapeHtml(formatNumber(current.stockQuantity ?? 0))}</strong>.
                Use the Stock action in the product list to change it.
              </p>
              <p class="field__hint">
                Current status: <strong>${current.isAvailable ? 'Active' : 'Inactive'}</strong>.
                Use Activate or Deactivate in the product list to change it.
              </p>
            </div>`
          : `
            <div class="field field--full">
              <label for="product-stock">Initial stock quantity <span aria-hidden="true">*</span></label>
              <input
                id="product-stock"
                name="stockQuantity"
                class="input"
                type="text"
                inputmode="numeric"
                autocomplete="off"
                required
                value="0"
                placeholder="0"
              >
              <p class="field__hint">Whole number, 0 or more.</p>
              <p class="field__error"></p>
            </div>`
      }

      <div class="field field--full">
        <label for="product-description">Description <span class="field__optional">optional</span></label>
        <textarea
          id="product-description"
          name="description"
          class="textarea"
          maxlength="5000"
          placeholder="Describe the product, its ingredients and how to use it."
        >${escapeHtml(current.description || '')}</textarea>
        <p class="field__error"></p>
      </div>

      ${
        isEdit
          ? ''
          : `
            <div class="field field--full">
              <label class="checkbox-field" for="product-active">
                <input type="checkbox" id="product-active" name="isAvailable" checked>
                <span class="checkbox-field__copy">
                  <span class="checkbox-field__title">Active</span>
                  <span class="field__hint">Active products are visible in the customer app.</span>
                </span>
              </label>
            </div>`
      }
    </div>

    <div class="modal-footer-actions">
      <button type="button" class="btn btn--secondary" data-cancel>Cancel</button>
      <button type="submit" class="btn btn--primary" data-submit>
        ${icon(isEdit ? 'check' : 'plus', 16)}
        <span>${isEdit ? 'Save changes' : 'Create product'}</span>
      </button>
    </div>`;
  return form;
}

function openProductForm({ product = null, categories, onSaved }) {
  const isEdit = Boolean(product);
  const form = renderProductForm({ product, categories });
  const modal = openModal({
    title: isEdit ? 'Edit product' : 'Add product',
    subtitle: isEdit
      ? `Update the details for “${product.name}”.`
      : 'Create a new product in the Luma Skin Care catalog.',
    content: form,
    size: 'lg',
  });

  const submitButton = form.querySelector('[data-submit]');
  const cancelButton = form.querySelector('[data-cancel]');
  let busy = false;

  cancelButton.addEventListener('click', () => modal.close('cancel'));

  form.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.matches('.input, .select, .textarea')) {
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
    const elements = form.elements;
    const name = elements.namedItem('name').value.trim();
    const categoryRaw = elements.namedItem('categoryId').value;
    const slug = elements.namedItem('slug').value.trim().toLowerCase();
    const price = elements.namedItem('price').value.trim();
    const rating = elements.namedItem('rating').value.trim();
    const description = elements.namedItem('description').value.trim();
    const stockInput = elements.namedItem('stockQuantity');
    const stockRaw = stockInput ? stockInput.value.trim() : '';
    const activeInput = elements.namedItem('isAvailable');

    let valid = true;
    const fail = (field, message) => {
      setFieldError(form, field, message);
      valid = false;
    };

    if (!name) {
      fail('name', 'Product name is required.');
    } else if (name.length < 2 || name.length > 150) {
      fail('name', 'Product name must be between 2 and 150 characters.');
    }

    if (!categoryRaw) {
      fail('categoryId', 'Choose a category.');
    }

    if (!price) {
      fail('price', 'Price is required.');
    } else if (!PRICE_PATTERN.test(price)) {
      fail('price', 'Enter a non-negative price with at most 2 decimal places.');
    }

    if (isEdit && !slug) {
      fail('slug', 'Slug is required.');
    } else if (slug && (slug.length > 100 || !SLUG_PATTERN.test(slug))) {
      fail('slug', 'Use lowercase letters, numbers and single hyphens (max 100 characters).');
    }

    if (!isEdit) {
      if (!stockRaw) {
        fail('stockQuantity', 'Stock quantity is required.');
      } else if (!/^\d+$/.test(stockRaw) || Number(stockRaw) > MAX_QUANTITY) {
        fail('stockQuantity', 'Enter a whole number of 0 or more.');
      }
    }

    if (rating !== '') {
      const ratingNumber = Number(rating);
      if (
        !/^\d+(\.\d)?$/.test(rating) ||
        !Number.isFinite(ratingNumber) ||
        ratingNumber < 0 ||
        ratingNumber > 5
      ) {
        fail('rating', 'Enter a rating from 0 to 5 with at most 1 decimal place.');
      }
    }

    if (description.length > 5000) {
      fail('description', 'Description must not be longer than 5000 characters.');
    }

    if (!valid) {
      focusFirstInvalid(form);
      return;
    }

    const payload = isEdit
      ? {
          name,
          slug,
          description: description || null,
          price,
          categoryId: Number(categoryRaw),
        }
      : {
          name,
          description: description || null,
          price,
          stockQuantity: Number(stockRaw),
          categoryId: Number(categoryRaw),
          isAvailable: activeInput ? activeInput.checked : true,
        };

    if (slug && !isEdit) payload.slug = slug;
    if (rating !== '') payload.rating = rating;

    busy = true;
    setButtonBusy(submitButton, true, isEdit ? 'Saving…' : 'Creating…');
    form.setAttribute('aria-busy', 'true');

    try {
      const result = isEdit
        ? await api.patch(`/admin/products/${product.id}`, payload)
        : await api.post('/admin/products', payload);
      if (!form.isConnected) return;
      modal.close('saved');
      const savedName = result?.product?.name || name;
      showToast(
        isEdit ? `“${savedName}” was updated.` : `“${savedName}” was created.`,
        'success'
      );
      if (typeof onSaved === 'function') onSaved(result?.product || null);
    } catch (error) {
      if (!form.isConnected) return;
      const message = error?.message || 'Could not save the product.';
      showFormAlert(form, message, 'error');
      const mapped = fieldErrorMap(message);
      if (mapped) {
        setFieldError(form, mapped.field, message);
        focusFirstInvalid(form);
      }
    } finally {
      busy = false;
      if (form.isConnected) {
        setButtonBusy(submitButton, false);
        form.removeAttribute('aria-busy');
      }
    }
  });
}

function openStockForm({ product, onSaved }) {
  const form = document.createElement('form');
  form.id = 'stock-form';
  form.className = 'form';
  form.noValidate = true;
  form.innerHTML = `
    <div class="info-banner info-banner--info">
      ${icon('inventory', 18)}
      <span>Current stock for <strong>${escapeHtml(product.name)}</strong> is <strong>${escapeHtml(
        formatNumber(product.stockQuantity ?? 0)
      )}</strong>.</span>
    </div>
    <div class="form-alert" role="alert" hidden></div>
    <div class="form-grid">
      <div class="field field--full">
        <label for="stock-quantity">New stock quantity <span aria-hidden="true">*</span></label>
        <input
          id="stock-quantity"
          name="newQuantity"
          class="input"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          required
          value="${escapeHtml(String(product.stockQuantity ?? 0))}"
          placeholder="0"
        >
        <p class="field__hint">Whole number, 0 or more. It must differ from the current quantity.</p>
        <p class="field__error"></p>
      </div>
      <div class="field field--full">
        <label for="stock-reason">Reason <span aria-hidden="true">*</span></label>
        <input
          id="stock-reason"
          name="reason"
          class="input"
          type="text"
          maxlength="500"
          autocomplete="off"
          required
          placeholder="New stock delivery"
        >
        <p class="field__hint">2 to 500 characters. The reason is saved with the adjustment.</p>
        <p class="field__error"></p>
      </div>
    </div>
    <p class="field__hint">This records a stock adjustment. The full adjustment history is in the Inventory section.</p>
    <div class="modal-footer-actions">
      <button type="button" class="btn btn--secondary" data-cancel>Cancel</button>
      <button type="submit" class="btn btn--primary" data-submit>
        ${icon('check', 16)}<span>Update stock</span>
      </button>
    </div>`;

  const modal = openModal({
    title: 'Adjust stock',
    subtitle: product.name,
    content: form,
    size: 'md',
  });

  const submitButton = form.querySelector('[data-submit]');
  const cancelButton = form.querySelector('[data-cancel]');
  const previousQuantity = Number(product.stockQuantity ?? 0);
  let busy = false;

  cancelButton.addEventListener('click', () => modal.close('cancel'));

  form.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.matches('.input')) {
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
    const newQuantityRaw = form.elements.namedItem('newQuantity').value.trim();
    const reason = form.elements.namedItem('reason').value.trim();
    let valid = true;

    if (!newQuantityRaw) {
      setFieldError(form, 'newQuantity', 'New stock quantity is required.');
      valid = false;
    } else if (!/^\d+$/.test(newQuantityRaw) || Number(newQuantityRaw) > MAX_QUANTITY) {
      setFieldError(form, 'newQuantity', 'Enter a whole number of 0 or more.');
      valid = false;
    } else if (Number(newQuantityRaw) === previousQuantity) {
      setFieldError(form, 'newQuantity', 'New stock quantity must be different from the current quantity.');
      valid = false;
    }

    if (!reason) {
      setFieldError(form, 'reason', 'Reason is required.');
      valid = false;
    } else if (reason.length < 2 || reason.length > 500) {
      setFieldError(form, 'reason', 'Reason must be between 2 and 500 characters.');
      valid = false;
    }

    if (!valid) {
      focusFirstInvalid(form);
      return;
    }

    busy = true;
    setButtonBusy(submitButton, true, 'Updating…');
    form.setAttribute('aria-busy', 'true');

    try {
      const result = await api.post(`/admin/products/${product.id}/stock`, {
        newQuantity: Number(newQuantityRaw),
        reason,
      });
      if (!form.isConnected) return;
      modal.close('saved');
      const updated = result?.product;
      showToast(
        updated
          ? `Stock updated from ${formatNumber(previousQuantity)} to ${formatNumber(updated.stockQuantity)}.`
          : 'Stock was updated.',
        'success'
      );
      if (typeof onSaved === 'function') onSaved(updated || null);
    } catch (error) {
      if (!form.isConnected) return;
      const message = error?.message || 'Could not update stock.';
      showFormAlert(form, message, 'error');
      const mapped = fieldErrorMap(message);
      if (mapped) {
        setFieldError(form, mapped.field, message);
        focusFirstInvalid(form);
      }
    } finally {
      busy = false;
      if (form.isConnected) {
        setButtonBusy(submitButton, false);
        form.removeAttribute('aria-busy');
      }
    }
  });
}

export async function renderProductsPage(container) {
  container.innerHTML = `
    ${pageHeading({
      title: 'Products',
      description: 'Browse, add and update products in the Luma Skin Care catalog. Inactive products are hidden from the customer app.',
      actionsHtml: `<button type="button" class="btn btn--primary" id="add-product">${icon('plus', 16)}<span>Add product</span></button>`,
    })}

    <div class="toolbar toolbar--card" role="search" aria-label="Product filters">
      <div class="toolbar__search search-field">
        <span class="search-field__icon">${icon('search', 18)}</span>
        <label class="sr-only" for="product-search">Search products</label>
        <input
          id="product-search"
          class="input"
          type="search"
          autocomplete="off"
          placeholder="Search products by name…"
        >
      </div>
      <div class="toolbar__filter">
        <label class="sr-only" for="product-category-filter">Filter by category</label>
        <select id="product-category-filter" class="select">
          <option value="">All categories</option>
        </select>
      </div>
      <div class="toolbar__filter">
        <label class="sr-only" for="product-status-filter">Filter by status</label>
        <select id="product-status-filter" class="select">
          <option value="">All statuses</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </div>
      <div class="toolbar__actions">
        <button type="button" class="btn btn--ghost" id="product-clear-filters">${icon('close', 16)}<span>Clear filters</span></button>
        <button type="button" class="btn btn--secondary" id="product-refresh">${icon('refresh', 16)}<span>Refresh</span></button>
      </div>
    </div>

    <div class="card card--flush">
      <div id="products-results">${loadingState('Loading products…')}</div>
      <div id="products-pagination" class="pagination"></div>
    </div>`;

  const results = container.querySelector('#products-results');
  const paginationEl = container.querySelector('#products-pagination');
  const searchInput = container.querySelector('#product-search');
  const categoryFilter = container.querySelector('#product-category-filter');
  const statusFilter = container.querySelector('#product-status-filter');
  const clearButton = container.querySelector('#product-clear-filters');
  const refreshButton = container.querySelector('#product-refresh');
  const addButton = container.querySelector('#add-product');

  const state = {
    page: 1,
    search: '',
    categoryId: '',
    status: '',
    products: [],
    pagination: null,
    categories: [],
    categoriesLoaded: false,
    requestSeq: 0,
  };

  let searchTimer = null;

  function hasActiveFilters() {
    return Boolean(state.search || state.categoryId || state.status);
  }

  function populateCategoryFilter() {
    const currentValue = state.categoryId;
    categoryFilter.innerHTML = `
      <option value="">All categories</option>
      ${state.categories
        .map(
          (category) =>
            `<option value="${category.id}">${escapeHtml(category.name)}</option>`
        )
        .join('')}`;
    categoryFilter.value = currentValue;
  }

  async function ensureCategories({ force = false } = {}) {
    if (state.categoriesLoaded && !force) return state.categories;
    try {
      const data = await api.get('/categories', { auth: false });
      state.categories = Array.isArray(data?.categories) ? data.categories : [];
      state.categoriesLoaded = true;
      populateCategoryFilter();
      return state.categories;
    } catch {
      return null;
    }
  }

  async function loadProducts({ isRefresh = false } = {}) {
    const seq = ++state.requestSeq;
    if (isRefresh) {
      setButtonBusy(refreshButton, true, 'Refreshing…');
    } else {
      results.innerHTML = loadingState('Loading products…');
      results.setAttribute('aria-busy', 'true');
      paginationEl.innerHTML = '';
    }

    try {
      const data = await api.get('/admin/products', { query: productQuery(state) });
      if (seq !== state.requestSeq || !results.isConnected) return;
      state.products = Array.isArray(data?.products) ? data.products : [];
      state.pagination = data?.pagination || null;
      renderProducts();
    } catch (error) {
      if (seq !== state.requestSeq || !results.isConnected) return;
      paginationEl.innerHTML = '';
      renderErrorState(results, error?.message || 'Could not load products.', () =>
        loadProducts()
      );
    } finally {
      if (seq === state.requestSeq) {
        if (refreshButton.isConnected) setButtonBusy(refreshButton, false);
        if (results.isConnected) results.removeAttribute('aria-busy');
      }
    }
  }

  function renderProducts() {
    const { products, pagination } = state;

    if (!products.length) {
      paginationEl.innerHTML = '';
      if (hasActiveFilters()) {
        results.innerHTML = emptyState({
          iconName: 'search',
          title: 'No products match these filters',
          message: 'Try a different search word or clear the filters.',
          actionHtml:
            '<button type="button" class="btn btn--secondary" data-action="clear-filters">Clear filters</button>',
        });
      } else {
        results.innerHTML = emptyState({
          iconName: 'products',
          title: 'No products yet',
          message: 'Add your first product to start building the catalog.',
          actionHtml:
            `<button type="button" class="btn btn--primary" data-action="add">${icon('plus', 16)} Add product</button>`,
        });
      }
      return;
    }

    results.innerHTML = productsTable(products);
    renderPagination(paginationEl, pagination, (nextPage) => {
      state.page = nextPage;
      loadProducts();
      const card = results.closest('.card');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function clearFilters() {
    state.search = '';
    state.categoryId = '';
    state.status = '';
    state.page = 1;
    searchInput.value = '';
    categoryFilter.value = '';
    statusFilter.value = '';
    loadProducts();
  }

  async function handleCreate() {
    const categories = await ensureCategories();
    if (!categories) {
      showToast('Could not load categories. Check the server and try again.', 'error');
      return;
    }
    if (!categories.length) {
      showToast('Add a category before creating a product. Category management is not available in this dashboard yet.', 'warning');
      return;
    }
    openProductForm({
      product: null,
      categories,
      onSaved: () => {
        state.page = 1;
        loadProducts();
      },
    });
  }

  async function handleEdit(product) {
    const categories = await ensureCategories();
    if (!categories) {
      showToast('Could not load categories. Check the server and try again.', 'error');
      return;
    }
    openProductForm({
      product,
      categories,
      onSaved: () => loadProducts(),
    });
  }

  function handleStock(product) {
    openStockForm({ product, onSaved: () => loadProducts() });
  }

  async function handleDelete(product) {
    const historyNote =
      product.isAvailable === false
        ? 'Past orders keep their product name, price and quantity snapshots.'
        : 'It is removed from the catalog and customer carts. Past orders keep their item snapshots. This cannot be undone.';
    const confirmed = await confirmDialog({
      title: `Delete “${product.name}”?`,
      message: historyNote,
      confirmLabel: 'Delete product',
      cancelLabel: 'Cancel',
      tone: 'danger',
    });
    if (!confirmed) return;
    try {
      await api.delete(`/admin/products/${product.id}`);
      showToast(`“${product.name}” was deleted.`, 'success');
      loadProducts();
    } catch (error) {
      showToast(error?.message || 'Could not delete the product.', 'error');
    }
  }

  async function handleToggle(product) {
    const active = Boolean(product.isAvailable);
    const nextActive = !active;
    const verb = nextActive ? 'Activate' : 'Deactivate';
    const confirmed = await confirmDialog({
      title: `${verb} “${product.name}”?`,
      message: nextActive
        ? 'The product will be visible to customers in the app again.'
        : 'The product will be hidden from customers in the app. Existing orders are not changed.',
      confirmLabel: verb,
      cancelLabel: 'Cancel',
      tone: nextActive ? 'primary' : 'danger',
    });
    if (!confirmed) return;

    try {
      await api.patch(`/admin/products/${product.id}/status`, { isAvailable: nextActive });
      showToast(`“${product.name}” was ${nextActive ? 'activated' : 'deactivated'}.`, 'success');
      loadProducts();
    } catch (error) {
      showToast(error?.message || `Could not ${verb.toLowerCase()} the product.`, 'error');
    }
  }

  results.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.dataset.action;
    if (action === 'clear-filters') {
      clearFilters();
      return;
    }
    if (action === 'add') {
      handleCreate();
      return;
    }
    const id = Number(target.dataset.id);
    const product = state.products.find((item) => item.id === id);
    if (!product) return;

    if (action === 'view') {
      openProductDetails(product.id, (fresh) => handleEdit(fresh), () => loadProducts());
    } else if (action === 'edit') {
      handleEdit(product);
    } else if (action === 'stock') {
      handleStock(product);
    } else if (action === 'toggle') {
      handleToggle(product);
    } else if (action === 'delete') {
      handleDelete(product);
    }
  });

  addButton.addEventListener('click', handleCreate);
  clearButton.addEventListener('click', clearFilters);
  refreshButton.addEventListener('click', () => loadProducts({ isRefresh: true }));

  searchInput.addEventListener('input', () => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const nextSearch = searchInput.value.trim();
      if (nextSearch === state.search) return;
      state.search = nextSearch;
      state.page = 1;
      loadProducts();
    }, 350);
  });

  categoryFilter.addEventListener('change', () => {
    state.categoryId = categoryFilter.value;
    state.page = 1;
    loadProducts();
  });

  statusFilter.addEventListener('change', () => {
    state.status = statusFilter.value;
    state.page = 1;
    loadProducts();
  });

  await Promise.all([ensureCategories(), loadProducts()]);
}
