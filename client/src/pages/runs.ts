import { api } from '../api';
import { el, statusBadge } from '../dom';

export async function runsPage(view: HTMLElement): Promise<void> {
  view.innerHTML = `<h1>Runs</h1><p class="subtle">Every workflow run with status, timing, and findings.</p>`;
  const runs: any[] = await api.get('/runs');
  const table = el('table', {}, el('tr', {},
    el('th', {}, 'Run ID'), el('th', {}, 'Started'), el('th', {}, 'Trigger'), el('th', {}, 'Kind'),
    el('th', {}, 'Source'), el('th', {}, 'Models'), el('th', {}, 'Status'), el('th', {}, 'Findings'), el('th', {}, ''),
  ));
  for (const r of runs) {
    const openBtn = el('a', { class: 'btn', href: `#/flow` }, 'Open');
    openBtn.addEventListener('click', () => sessionStorage.setItem('flowRun', r.id));
    table.append(el('tr', {},
      el('td', { class: 'mono' }, r.id.slice(0, 20) + '…'),
      el('td', {}, new Date(r.startedAt).toLocaleString()),
      el('td', {}, r.trigger),
      el('td', {}, r.kind),
      el('td', {}, r.sourceLabel ?? '—'),
      el('td', {}, String(r.modelProfileIds.length)),
      el('td', {}, statusBadge(r.status) as any),
      el('td', {}, String(r.findingsCount)),
      el('td', {}, openBtn),
    ));
  }
  view.append(el('div', { class: 'card' }, table));
}
