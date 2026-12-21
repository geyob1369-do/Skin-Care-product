const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

export function formatMoney(amount, currency = 'ETB') {
  if (amount === null || amount === undefined || amount === '') return '—';
  const value = Number(amount);
  if (!Number.isFinite(value)) return '—';
  const code = typeof currency === 'string' && currency.trim() ? currency.trim() : 'ETB';
  return `${code} ${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return number.toLocaleString('en-US');
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

const STATUS_LABELS = {
  pending_payment: 'Pending payment',
  under_review: 'Under review',
  submitted: 'Submitted',
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  ready_for_delivery: 'Ready for delivery',
  shipped: 'Shipped',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  simulated: 'Simulated (DEMO)',
  paid: 'Paid',
  rejected: 'Rejected',
  failed: 'Failed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  open: 'Open',
  resolved: 'Resolved',
  active: 'Active',
  inactive: 'Inactive',
  bank_transfer: 'Bank transfer',
  online: 'Online payment',
  chapa: 'Chapa',
};

export function formatStatus(value) {
  if (value === null || value === undefined || value === '') return '—';
  const key = String(value).toLowerCase();
  if (STATUS_LABELS[key]) return STATUS_LABELS[key];
  return key
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

const STATUS_TONES = {
  paid: 'green',
  confirmed: 'green',
  delivered: 'green',
  resolved: 'green',
  active: 'green',
  pending_payment: 'amber',
  pending: 'amber',
  processing: 'amber',
  ready_for_delivery: 'amber',
  shipped: 'terracotta',
  out_for_delivery: 'terracotta',
  submitted: 'amber',
  under_review: 'terracotta',
  open: 'terracotta',
  rejected: 'red',
  failed: 'red',
  cancelled: 'neutral',
  refunded: 'neutral',
  inactive: 'neutral',
};

export function statusBadge(status) {
  const key = status === null || status === undefined ? '' : String(status).toLowerCase();
  const tone = STATUS_TONES[key] || 'neutral';
  return `<span class="badge badge--${tone}">${escapeHtml(formatStatus(status))}</span>`;
}

export function stockBadge(quantity) {
  const value = Number(quantity);
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '<span class="badge badge--red">Out of stock</span>';
  if (value <= 5) {
    return `<span class="stock-pill stock-pill--low">${escapeHtml(formatNumber(value))} · Low</span>`;
  }
  return `<span class="stock-pill">${escapeHtml(formatNumber(value))}</span>`;
}

export function getInitials(name, email = '') {
  const raw = String(name || email || 'Admin')
    .replace(/\([^)]*\)/g, ' ')
    .trim();
  const source = raw || String(name || email || 'Admin').trim();
  const parts = source
    .split(/\s+/)
    .map((part) => part.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ''))
    .filter(Boolean);
  if (parts.length === 0) return 'A';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function truncate(value, maxLength = 80) {
  const text = String(value ?? '');
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1))}…`;
}

export function formatPercentLabel(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return `${number.toFixed(1)}`;
}
