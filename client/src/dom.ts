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
  const t = el('div', { class: `card`, style: `position:fixed;bottom:18px;right:18px;z-index:20;border-color:${kind === 'err' ? 'var(--err)' : 'var(--ok)'}` }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 4000);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
