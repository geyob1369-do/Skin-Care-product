import { loginAdmin } from '../auth.js';
import {
  clearFormErrors,
  focusFirstInvalid,
  icon,
  setButtonBusy,
  setFieldError,
  showFormAlert,
} from '../ui.js';
import { escapeHtml } from '../utils.js';

export function renderLoginPage(container, { onSuccess, message = '' } = {}) {
  container.innerHTML = `
    <div class="login-layout">
      <section class="login-hero" aria-label="About the seller dashboard">
        <div class="login-hero__brand">
          <span class="login-hero__mark">${icon('leaf', 22)}</span>
          <span>Luma Skin Care</span>
        </div>
        <div class="login-hero__content">
          <p class="login-hero__eyebrow">Local Skincare Ethiopia</p>
          <h1 class="login-hero__title">Care for your store,<br>from one calm place.</h1>
          <p class="login-hero__text">The seller dashboard for Luma Skin Care. Review store activity, confirm bank transfers and keep your catalog in order.</p>
          <ul class="login-hero__features">
            <li>${icon('check', 16)} Live order and payment figures</li>
            <li>${icon('check', 16)} Real data from your store backend</li>
            <li>${icon('check', 16)} A private session for authorized admins</li>
          </ul>
        </div>
        <p class="login-hero__footer">Luma Skin Care · Seller Studio</p>
      </section>

      <section class="login-panel" aria-label="Admin sign in">
        <form id="login-form" class="login-card" novalidate>
          <div class="login-card__brand-mobile">
            ${icon('leaf', 20)}
            <span>Luma Skin Care</span>
          </div>
          <h2 class="login-card__title">Welcome back</h2>
          <p class="login-card__subtitle">Sign in with your administrator account.</p>

          ${message ? `<div class="info-banner info-banner--warning" role="status">${icon('info', 18)}<span>${escapeHtml(message)}</span></div>` : ''}
          <div class="form-alert" role="alert" hidden></div>

          <div class="field">
            <label for="login-email">Email address</label>
            <input
              id="login-email"
              name="email"
              type="email"
              class="input"
              autocomplete="username"
              inputmode="email"
              placeholder="owner@example.com"
              required
              aria-describedby="login-email-error"
            >
            <p class="field__error" id="login-email-error"></p>
          </div>

          <div class="field">
            <label for="login-password">Password</label>
            <div class="password-wrap">
              <input
                id="login-password"
                name="password"
                type="password"
                class="input"
                autocomplete="current-password"
                placeholder="Enter your password"
                required
                aria-describedby="login-password-error"
              >
              <button type="button" id="toggle-password" class="password-toggle" aria-label="Show password" aria-pressed="false">
                ${icon('eye', 18)}
              </button>
            </div>
            <p class="field__error" id="login-password-error"></p>
          </div>

          <button type="submit" id="login-submit" class="btn btn--primary btn--lg btn--block">
            ${icon('lock', 17)}
            <span>Sign in</span>
          </button>

          <p class="login-card__note">
            ${icon('info', 15)}
            <span>Your session stays in memory for this tab only. Refreshing or closing the tab signs you out.</span>
          </p>
        </form>
      </section>
    </div>`;

  const form = container.querySelector('#login-form');
  const emailInput = container.querySelector('#login-email');
  const passwordInput = container.querySelector('#login-password');
  const toggleButton = container.querySelector('#toggle-password');
  const submitButton = container.querySelector('#login-submit');
  let busy = false;

  [emailInput, passwordInput].forEach((input) => {
    input.addEventListener('input', () => {
      input.classList.remove('input--invalid');
      input.removeAttribute('aria-invalid');
      const errorEl = input.closest('.field')?.querySelector('.field__error');
      if (errorEl) errorEl.textContent = '';
    });
  });

  toggleButton.addEventListener('click', () => {
    const showPassword = passwordInput.type === 'password';
    passwordInput.type = showPassword ? 'text' : 'password';
    toggleButton.setAttribute('aria-pressed', String(showPassword));
    toggleButton.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
    passwordInput.focus();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;

    clearFormErrors(form);
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    let valid = true;

    if (!email) {
      setFieldError(form, 'email', 'Enter your email address.');
      valid = false;
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFieldError(form, 'email', 'Enter a valid email address.');
      valid = false;
    }

    if (!password) {
      setFieldError(form, 'password', 'Enter your password.');
      valid = false;
    }

    if (!valid) {
      focusFirstInvalid(form);
      return;
    }

    busy = true;
    setButtonBusy(submitButton, true, 'Signing in…');
    form.setAttribute('aria-busy', 'true');

    try {
      const admin = await loginAdmin(email, password);
      busy = false;
      form.removeAttribute('aria-busy');
      if (!form.isConnected) return;
      if (typeof onSuccess === 'function') onSuccess(admin);
    } catch (error) {
      busy = false;
      if (!form.isConnected) return;
      setButtonBusy(submitButton, false);
      form.removeAttribute('aria-busy');
      showFormAlert(form, error?.message || 'Sign in failed. Try again.', 'error');
      if (error?.status === 401) {
        passwordInput.value = '';
        passwordInput.focus();
      }
    }
  });
}
