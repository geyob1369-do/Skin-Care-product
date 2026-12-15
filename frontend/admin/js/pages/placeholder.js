import { icon, pageHeading } from '../ui.js';
import { escapeHtml } from '../utils.js';

// Honest placeholder for dashboard sections that are not connected yet.
// It shows no business data and no action buttons.
export function renderPlaceholderPage(container, { route }) {
  container.innerHTML = `
    ${pageHeading({
      title: route.label,
      description: route.summary || 'This section is part of the seller dashboard.',
    })}
    <div class="card">
      <div class="state state--empty">
        <span class="state__icon">${icon(route.icon || 'info', 26)}</span>
        <h3 class="state__title">${escapeHtml(route.label)} is coming next</h3>
        <p class="state__text">The dashboard foundation is working. This section will be connected to the real backend endpoints in the next step.</p>
      </div>
    </div>`;
}
