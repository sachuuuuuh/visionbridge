export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) node.append(c);
  return node;
}

export function badge(text: string, kind: string): HTMLElement {
  return el('span', { class: `badge ${kind}` }, text);
}

export function statusBadge(status: string): HTMLElement {
  const cls = status === 'completed' || status === 'supported' ? 'ok'
    : status === 'failed' || status === 'unsupported' ? 'err'
    : status === 'running' || status === 'waiting-for-provider' || status === 'processing' || status === 'receiving-response' ? 'warn'
    : '';
  return badge(status, cls);
}

export function toast(msg: string, kind = ''): void {
  const sticky = kind === 'err';
  const t = el('div', { class: `card`, style: `position:fixed;bottom:18px;right:18px;z-index:20;max-width:420px;border-color:${sticky ? 'var(--err)' : 'var(--ok)'}` }, msg);
  const close = el('button', { style: 'float:right;margin:-6px -6px 0 8px;font-size:11px;padding:1px 7px' }, '×');
  t.prepend(close);
  close.addEventListener('click', () => t.remove());
  document.body.append(t);
  if (!sticky) setTimeout(() => t.remove(), 4000);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": '\'' }[c]!));
}

export function setFieldError(input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, message: string) {
  input.classList.add('error');
  let errorEl = input.parentElement?.querySelector('.input-error');
  if (!errorEl) {
    errorEl = document.createElement('div');
    errorEl.className = 'input-error';
    input.parentElement?.appendChild(errorEl);
  }
  errorEl.textContent = message;
}

export function clearFieldError(input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) {
  input.classList.remove('error');
  const errorEl = input.parentElement?.querySelector('.input-error');
  if (errorEl) errorEl.remove();
}

export function validateRequired(input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): boolean {
  const value = (input.value || '').trim();
  if (!value) {
    setFieldError(input, 'This field is required');
    return false;
  }
  clearFieldError(input);
  return true;
}

export function validateUrl(input: HTMLInputElement): boolean {
  const value = input.value.trim();
  if (!value) return validateRequired(input);
  try {
    new URL(value);
    clearFieldError(input);
    return true;
  } catch {
    setFieldError(input, 'Please enter a valid URL (including http:// or https://)');
    return false;
  }
}

export function validateNumber(input: HTMLInputElement, min?: number, max?: number): boolean {
  const value = parseFloat(input.value);
  if (isNaN(value)) {
    setFieldError(input, 'Please enter a valid number');
    return false;
  }
  if (min !== undefined && value < min) {
    setFieldError(input, `Value must be at least ${min}`);
    return false;
  }
  if (max !== undefined && value > max) {
    setFieldError(input, `Value must be at most ${max}`);
    return false;
  }
  clearFieldError(input);
  return true;
}