import { api } from '../api';
import { el, badge, statusBadge } from '../dom';

export async function dashboardPage(view: HTMLElement): Promise<void> {
  view.innerHTML = `<h1>Dashboard</h1><p class="subtle">Overview of providers, models, and recent runs.</p>`;
  const [providers, models, runs] = await Promise.all([
    api.get('/providers'), api.get('/models'), api.get('/runs'),
  ]);
  const verified = models.filter((m: any) => m.visionVerified);

  const grid = el('div', { class: 'grid cols-3' });
  const stat = (label: string, value: string | number, note = '') =>
    el('div', { class: 'card' }, el('h3', {}, label), el('div', { style: 'font-size:26px;font-weight:700' }, String(value)), note ? el('div', { class: 'subtle' }, note) : '');
  grid.append(
    stat('Providers', providers.length),
    stat('Model profiles', models.length),
    stat('Verified vision models', verified.length, verified.length === 0 ? 'No verified vision models — test one in Providers & Models' : ''),
    stat('Recent runs', runs.length),
  );
  view.append(grid);

  const actions = el('div', { class: 'card' }, el('h3', {}, 'Quick actions'));
  actions.append(el('div', { class: 'row' },
    Object.assign(el('a', { class: 'btn', href: '#/providers' }, 'Test a model')),
    Object.assign(el('a', { class: 'btn', href: '#/lab' }, 'Upload a screenshot')),
    Object.assign(el('a', { class: 'btn', href: '#/capture' }, 'Capture a website')),
    Object.assign(el('a', { class: 'btn', href: '#/compare' }, 'Compare models')),
  ));
  view.append(actions);

  const warnings: string[] = [];
  for (const p of providers) if (!p.hasKey) warnings.push(`Provider "${p.name}" has no API key stored.`);
  for (const m of models) if (m.role === 'vision-reviewer' && !m.visionVerified) warnings.push(`Vision-reviewer "${m.displayName}" is not vision-verified.`);
  if (models.length === 0) warnings.push('No model profiles configured yet.');
  if (warnings.length) {
    const card = el('div', { class: 'card' }, el('h3', {}, 'Warnings'));
    for (const w of warnings) card.append(el('div', { class: 'row' }, badge('warning', 'warn'), w));
    view.append(card);
  }

  const recent = el('div', { class: 'card' }, el('h3', {}, 'Recent runs'));
  if (runs.length === 0) recent.append(el('p', { class: 'subtle' }, 'No runs yet.'));
  else {
    const table = el('table', {}, el('tr', {}, el('th', {}, 'Started'), el('th', {}, 'Kind'), el('th', {}, 'Source'), el('th', {}, 'Status'), el('th', {}, 'Findings')));
    for (const r of runs.slice(0, 10)) {
      table.append(el('tr', {},
        el('td', {}, new Date(r.startedAt).toLocaleString()),
        el('td', {}, r.kind),
        el('td', {}, r.sourceLabel ?? '—'),
        el('td', {}, statusBadge(r.status)),
        el('td', {}, String(r.findingsCount)),
      ));
    }
    recent.append(table);
  }
  view.append(recent);
}
