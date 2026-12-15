import { api } from '../api.js';
import {
  emptyState,
  icon,
  loadingState,
  openModal,
  pageHeading,
  renderErrorState,
  setButtonBusy,
  showToast,
} from '../ui.js';
import { escapeHtml } from '../utils.js';

function categoryThumb(category, size = '') {
  const url = category?.imageUrl;
  const sizeClass = size ? ` product-thumb--${size}` : '';
  const fallback = `<span class="product-thumb__fallback" ${url ? 'hidden' : ''}>${icon(
    'categories',
    size === 'lg' ? 30 : 20
  )}</span>`;
  if (!url) {
    return `<span class="product-thumb product-thumb--placeholder${sizeClass}" aria-hidden="true">${fallback}</span>`;
  }
  return `<span class="product-thumb${sizeClass}"><img src="${escapeHtml(url)}" alt="" loading="lazy" data-product-image>${fallback}</span>`;
}

function matchingCategories(categories, searchTerm) {
  const term = searchTerm.trim().toLowerCase();
  if (!term) return categories;
  return categories.filter((category) => {
    const name = String(category.name || '').toLowerCase();
    const description = String(category.description || '').toLowerCase();
    return name.includes(term) || description.includes(term);
  });
}

function categoriesTable(categories) {
  return `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Category</th>
            <th scope="col">Description</th>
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
                  <td class="cell-actions">
                    <div class="table-actions">
                      <button type="button" class="btn btn--ghost btn--sm" data-action="view" data-id="${category.id}" title="View category details">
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

function openCategoryDetails(category) {
  const name = escapeHtml(category.name || 'Category');
  const content = document.createElement('div');
  content.className = 'modal-content-stack';
  content.innerHTML = `
    <div class="profile-head">
      ${categoryThumb(category, 'lg')}
      <div>
        <div class="profile-name">${name}</div>
        <div class="profile-email">Category #${escapeHtml(category.id)}</div>
      </div>
    </div>

    <div class="detail-section">
      <h3 class="detail-section__title">${icon('categories', 18)} Category information</h3>
      <div class="detail-grid">
        <div class="detail-item">
          <div class="detail-item__label">Name</div>
          <div class="detail-item__value detail-item__value--strong">${name}</div>
        </div>
        <div class="detail-item">
          <div class="detail-item__label">Category ID</div>
          <div class="detail-item__value">#${escapeHtml(category.id)}</div>
        </div>
        <div class="detail-item">
          <div class="detail-item__label">Image URL</div>
          <div class="detail-item__value">${
            category.imageUrl
              ? `<code class="code-block">${escapeHtml(category.imageUrl)}</code>`
              : '<span class="muted">No image provided.</span>'
          }</div>
        </div>
      </div>
    </div>

    <div class="detail-section">
      <h3 class="detail-section__title">${icon('info', 18)} Description</h3>
      ${
        category.description
          ? `<p class="detail-item__value text-preline">${escapeHtml(category.description)}</p>`
          : '<p class="detail-item__value muted">No description provided.</p>'
      }
    </div>

    <div class="detail-section">
      <div class="info-banner info-banner--info">
        ${icon('lock', 18)}
        <span>Categories are read-only. The backend does not provide admin endpoints to create, edit or delete categories.</span>
      </div>
    </div>

    <div class="modal-footer-actions">
      <button type="button" class="btn btn--secondary" data-close>Close</button>
    </div>`;

  const modal = openModal({
    title: 'Category details',
    subtitle: category.name || 'Category',
    content,
    size: 'md',
  });
  content.querySelector('[data-close]').addEventListener('click', () => modal.close('close'));
}

export async function renderCategoriesPage(container) {
  container.innerHTML = `
    ${pageHeading({
      title: 'Categories',
      description: 'Browse the product categories returned by the Luma Skin Care backend.',
      actionsHtml: `<button type="button" class="btn btn--secondary" id="categories-refresh">${icon('refresh', 16)}<span>Refresh</span></button>`,
    })}

    <div class="info-banner info-banner--info" role="note">
      ${icon('lock', 18)}
      <span><strong>Read-only:</strong> Category editing is currently unavailable. The backend provides only the public category list, with no admin endpoints to create, edit or delete categories.</span>
    </div>

    <div class="card card--flush">
      <div class="card__toolbar">
        <div class="toolbar__search search-field">
          <span class="search-field__icon">${icon('search', 18)}</span>
          <label class="sr-only" for="category-search">Search categories</label>
          <input
            id="category-search"
            class="input"
            type="search"
            autocomplete="off"
            placeholder="Search categories by name or description…"
          >
        </div>
        <span id="category-count" class="muted"></span>
      </div>
      <div id="categories-content">${loadingState('Loading categories…')}</div>
    </div>`;

  const content = container.querySelector('#categories-content');
  const refreshButton = container.querySelector('#categories-refresh');
  const searchInput = container.querySelector('#category-search');
  const countEl = container.querySelector('#category-count');

  let categories = [];
  let loaded = false;
  let requestSeq = 0;

  function renderCategories() {
    const filtered = matchingCategories(categories, searchInput.value);

    if (!categories.length) {
      countEl.textContent = '';
      content.innerHTML = emptyState({
        iconName: 'categories',
        title: 'No categories yet',
        message: 'The backend returned no categories. Add categories on the server before creating products.',
      });
      return;
    }

    countEl.textContent =
      filtered.length === categories.length
        ? `${categories.length} ${categories.length === 1 ? 'category' : 'categories'}`
        : `Showing ${filtered.length} of ${categories.length} categories`;

    if (!filtered.length) {
      content.innerHTML = emptyState({
        iconName: 'search',
        title: 'No categories match your search',
        message: 'Try a different search word.',
        actionHtml:
          '<button type="button" class="btn btn--secondary" data-action="clear-search">Clear search</button>',
      });
      return;
    }

    content.innerHTML = categoriesTable(filtered);
  }

  async function loadCategories({ isRefresh = false } = {}) {
    const seq = ++requestSeq;
    let succeeded = false;
    if (isRefresh) {
      setButtonBusy(refreshButton, true, 'Refreshing…');
    } else if (!loaded) {
      content.innerHTML = loadingState('Loading categories…');
      content.setAttribute('aria-busy', 'true');
    }

    try {
      const data = await api.get('/categories', { auth: false });
      if (seq !== requestSeq || !content.isConnected) return false;
      categories = Array.isArray(data?.categories) ? data.categories : [];
      loaded = true;
      renderCategories();
      succeeded = true;
    } catch (error) {
      if (seq !== requestSeq || !content.isConnected) return false;
      countEl.textContent = '';
      renderErrorState(content, error?.message || 'Could not load categories.', () =>
        loadCategories()
      );
    } finally {
      if (seq === requestSeq) {
        if (refreshButton.isConnected) setButtonBusy(refreshButton, false);
        if (content.isConnected) content.removeAttribute('aria-busy');
      }
    }
    return succeeded;
  }

  content.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    if (target.dataset.action === 'clear-search') {
      searchInput.value = '';
      renderCategories();
      searchInput.focus();
      return;
    }
    if (target.dataset.action === 'view') {
      const id = Number(target.dataset.id);
      const category = categories.find((item) => item.id === id);
      if (category) openCategoryDetails(category);
    }
  });

  searchInput.addEventListener('input', () => {
    if (loaded) renderCategories();
  });

  refreshButton.addEventListener('click', async () => {
    const ok = await loadCategories({ isRefresh: true });
    if (ok) showToast('Categories refreshed.', 'info');
  });

  await loadCategories();
}
