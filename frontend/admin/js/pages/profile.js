import { refreshCurrentAdmin } from '../auth.js';
import { api } from '../api.js';
import {
  confirmDialog,
  emptyState,
  icon,
  loadingState,
  pageHeading,
  renderErrorState,
  showToast,
} from '../ui.js';
import { escapeHtml, formatDateTime, statusBadge } from '../utils.js';
import { getAdmin } from '../session.js';

function detailItem(label, valueHtml) {
  return `
    <div class="detail-item">
      <div class="detail-item__label">${escapeHtml(label)}</div>
      <div class="detail-item__value">${valueHtml}</div>
    </div>`;
}

function adminsTable(admins, currentAdminId) {
  return `
    <div class="table-wrap">
      <table class="data-table" aria-label="Admin accounts">
        <thead>
          <tr>
            <th scope="col">Admin</th>
            <th scope="col">Status</th>
            <th scope="col" class="cell-nowrap">Last login</th>
            <th scope="col" class="cell-nowrap">Created</th>
            <th scope="col" class="cell-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${admins
            .map((admin) => {
              const active = Boolean(admin.isActive);
              const self = admin.id === currentAdminId;
              return `
                <tr>
                  <td>
                    <div class="cell-strong">${escapeHtml(admin.fullName)} ${self ? '<span class="badge badge--neutral">You</span>' : ''}</div>
                    <div class="cell-sub">${escapeHtml(admin.email)}</div>
                  </td>
                  <td>${statusBadge(active ? 'Active' : 'Inactive')}</td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(admin.lastLoginAt))}</td>
                  <td class="cell-nowrap">${escapeHtml(formatDateTime(admin.createdAt))}</td>
                  <td class="cell-actions">
                    ${
                      self
                        ? '<span class="muted">Manage your own session from the top bar</span>'
                        : `<button type="button" class="btn btn--sm ${active ? 'btn--danger-outline' : 'btn--secondary'}" data-action="toggle" data-id="${escapeHtml(admin.id)}" data-active="${active}">
                             ${icon(active ? 'lock' : 'check', 15)}<span>${active ? 'Deactivate' : 'Activate'}</span>
                           </button>`
                    }
                  </td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
}

export async function renderProfilePage(container) {
  container.innerHTML = `
    ${pageHeading({
      title: 'Admin Profile',
      description: 'Your administrator account, session information and the other admin accounts in this store.',
      actionsHtml: `<button type="button" class="btn btn--secondary" id="profile-refresh">${icon('refresh', 16)}<span>Refresh</span></button>`,
    })}
    <div id="profile-content">${loadingState('Loading admin profile…')}</div>`;

  const content = container.querySelector('#profile-content');
  const refreshButton = container.querySelector('#profile-refresh');
  const state = { adminId: getAdmin()?.id ?? null, admins: [] };

  function render(admin, admins) {
    content.innerHTML = `
      <div class="stack">
        <section class="card">
          <div class="profile-head">
            <span class="avatar avatar--xl">${escapeHtml((admin.fullName || admin.email || 'A').slice(0, 2).toUpperCase())}</span>
            <div>
              <div class="profile-name">${escapeHtml(admin.fullName || 'Administrator')}</div>
              <div class="profile-email">${escapeHtml(admin.email || '')}</div>
              <div class="cluster" style="margin-top: 10px">
                ${statusBadge(admin.isActive ? 'Active' : 'Inactive')}
                <span class="badge badge--neutral">Administrator</span>
              </div>
            </div>
          </div>
          <div class="detail-grid detail-grid--three" style="margin-top: 18px">
            ${detailItem('Admin ID', `#${escapeHtml(admin.id)}`)}
            ${detailItem('Full name', escapeHtml(admin.fullName || '—'))}
            ${detailItem('Email', escapeHtml(admin.email || '—'))}
            ${detailItem('Account status', statusBadge(admin.isActive ? 'Active' : 'Inactive'))}
            ${detailItem('Last login', escapeHtml(formatDateTime(admin.lastLoginAt)))}
            ${detailItem('Account created', escapeHtml(formatDateTime(admin.createdAt)))}
            ${detailItem('Last updated', escapeHtml(formatDateTime(admin.updatedAt)))}
          </div>
        </section>

        <div class="info-banner info-banner--info">${icon('lock', 18)}<span>Your admin session is kept in memory for this browser tab only. Refreshing or closing the tab signs you out. Use <strong>Log out</strong> in the top bar to end the session.</span></div>

        <section class="card card--flush">
          <div class="card__header card__header--bordered">
            <div>
              <h3 class="card__title">Admin accounts</h3>
              <p class="card__subtitle">Deactivating another admin blocks their existing tokens immediately. The last active admin cannot be deactivated.</p>
            </div>
          </div>
          <div id="admins-list">${
            admins.length
              ? adminsTable(admins, admin.id)
              : emptyState({ iconName: 'profile', title: 'No admin accounts found', message: 'No administrator records were returned.' })
          }</div>
        </section>
      </div>`;
  }

  async function load() {
    content.innerHTML = loadingState('Loading admin profile…');
    try {
      const [meData, adminsData] = await Promise.all([
        api.get('/admin/auth/me'),
        api.get('/admin/admins'),
      ]);
      if (!content.isConnected) return;
      const admin = meData?.admin;
      if (!admin) throw new Error('The server returned an invalid admin profile response.');
      state.adminId = admin.id;
      state.admins = Array.isArray(adminsData?.admins) ? adminsData.admins : [];
      render(admin, state.admins);
    } catch (error) {
      if (!content.isConnected) return;
      content.innerHTML = '';
      renderErrorState(content, error?.message || 'Could not load the admin profile.', () => load());
    }
  }

  content.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action="toggle"]') : null;
    if (!target) return;
    const id = Number(target.dataset.id);
    const currentlyActive = target.dataset.active === 'true';
    const nextActive = !currentlyActive;
    const admin = state.admins.find((item) => item.id === id);
    const confirmed = await confirmDialog({
      title: `${nextActive ? 'Activate' : 'Deactivate'} ${admin?.fullName || 'this admin'}?`,
      message: nextActive
        ? 'The administrator can sign in and use the dashboard again.'
        : 'The administrator will be signed out immediately and cannot sign in until reactivated.',
      confirmLabel: nextActive ? 'Activate admin' : 'Deactivate admin',
      cancelLabel: 'Cancel',
      tone: nextActive ? 'primary' : 'danger',
    });
    if (!confirmed) return;
    try {
      await api.patch(`/admin/admins/${id}/status`, { isActive: nextActive });
      showToast(`${admin?.fullName || 'Admin'} was ${nextActive ? 'activated' : 'deactivated'}.`, 'success');
      load();
    } catch (error) {
      showToast(error?.message || 'Could not update the admin account.', 'error');
    }
  });

  refreshButton.addEventListener('click', async () => {
    try {
      await refreshCurrentAdmin();
    } catch {
      // The shared API client already handles expired sessions.
    }
    load();
  });

  await load();
}
