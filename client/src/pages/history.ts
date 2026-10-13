import { api } from '../api';
import { el, statusBadge, toast } from '../dom';
import { renderFindings, download } from './widgets';

export async function historyPage(view: HTMLElement): Promise<void> {
  view.innerHTML = `<h1>Review History</h1><p class="subtle">Retained review reports. Deletion is permanent.</p>`;
  const settings = await api.get('/settings');
  view.append(el('div', { class: 'card', style: 'background:var(--bg-3)' },
    el('strong', {}, settings.retention.keepReports ? 'Report retention: ON' : 'Report retention: OFF'),
    el('span', { class: 'subtle' }, ' · change in Settings. Screenshots retention is separate.')));

  const list = el('div');
  async function refresh() {
    list.innerHTML = '';
    const reports = await api.get('/reports');
    if (reports.length === 0) { list.append(el('p', { class: 'subtle' }, 'No retained reports.')); return; }
    for (const rep of reports) {
      const card = el('div', { class: 'card' });
      card.append(el('div', { class: 'row' },
        el('strong', {}, `${rep.providerName} / ${rep.modelId}`),
        statusBadge(rep.ok ? 'completed' : 'failed'),
        el('span', { class: 'subtle' }, new Date(rep.createdAt).toLocaleString()),
        el('span', { class: 'spacer' }),
        (() => { const b = el('button', {}, 'Export JSON'); b.addEventListener('click', () => download(`${rep.id}.json`, JSON.stringify(rep, null, 2), 'application/json')); return b; })(),
        (() => { const b = el('button', { class: 'danger' }, 'Delete'); b.addEventListener('click', async () => { if (confirm('Delete this report?')) { await api.del(`/reports/${rep.id}`); refresh(); } }); return b; })(),
      ));
      renderFindings(card, rep);
      list.append(card);
    }
  }
  const clearAll = el('button', { class: 'danger' }, 'Clear all history');
  clearAll.addEventListener('click', async () => {
    if (confirm('Delete ALL retained reports?')) { const out = await api.del('/reports'); toast(`Deleted ${out.deleted} reports`); refresh(); }
  });
  view.append(el('div', { class: 'row', style: 'margin:10px 0' }, clearAll), list);
  await refresh();
}
