import { api } from '../api';
import { el, toast, badge } from '../dom';

export async function settingsPage(view: HTMLElement): Promise<void> {
  view.innerHTML = `<h1>Settings</h1><p class="subtle">Privacy, retention, allowed directories, capture, and performance.</p>`;
  const settings = await api.get('/settings');
  const providers = await api.get('/providers');

  const card = el('div', { class: 'card' }, el('h3', {}, 'Privacy & consent'));
  card.append(el('p', { class: 'subtle' }, 'Screenshots are transmitted only to providers you explicitly allow below.'));
  for (const p of providers) {
    const cb = Object.assign(el('input', { type: 'checkbox' }), { checked: !!settings.privacy.providerConsent[p.id] }) as HTMLInputElement;
    cb.addEventListener('change', async () => {
      await api.post('/settings/consent', { providerId: p.id, consented: cb.checked });
      toast(`${p.name}: image transmission ${cb.checked ? 'allowed' : 'blocked'}`);
    });
    card.append(el('label', { style: 'display:flex;gap:8px;align-items:center' }, cb, el('span', {}, `Allow screenshots to be sent to `, el('strong', {}, p.name)), badge(p.protocol, '')));
  }

  const ret = el('div', { class: 'card' }, el('h3', {}, 'Retention'));
  const keepShots = Object.assign(el('input', { type: 'checkbox' }), { checked: settings.retention.keepScreenshots }) as HTMLInputElement;
  const keepReports = Object.assign(el('input', { type: 'checkbox' }), { checked: settings.retention.keepReports }) as HTMLInputElement;
  ret.append(
    el('label', { style: 'display:flex;gap:8px;align-items:center' }, keepShots, 'Retain screenshot files after analysis'),
    el('label', { style: 'display:flex;gap:8px;align-items:center' }, keepReports, 'Retain review reports'),
    el('p', { class: 'subtle', style: 'font-size:12px' }, 'Findings-only retention: leave screenshots OFF to keep only textual reports.'),
  );

  const sec = el('div', { class: 'card' }, el('h3', {}, 'Security'));
  const allowed = el('textarea', { rows: '3' }, ) as HTMLTextAreaElement;
  allowed.value = (settings.allowedDirectories ?? []).join('\n');
  allowed.placeholder = 'One allowed directory per line (absolute paths)';
  const hosts = el('textarea', { rows: '3' }) as HTMLTextAreaElement;
  hosts.value = (settings.trustedCaptureHosts ?? []).join('\n');
  const allowPrivate = Object.assign(el('input', { type: 'checkbox' }), { checked: settings.allowPrivateNetworks }) as HTMLInputElement;
  sec.append(
    el('label', {}, 'Allowed screenshot directories (uploads/MCP file access)'), allowed,
    el('label', {}, 'Trusted capture hosts'), hosts,
    el('label', { style: 'display:flex;gap:8px;align-items:center' }, allowPrivate, 'Allow private-network capture targets'),
  );

  const perf = el('div', { class: 'card' }, el('h3', {}, 'Performance & image limits'));
  const conc = el('input', { type: 'number', min: '1', max: '6', value: String(settings.concurrency.maxParallelProviderCalls) }) as HTMLInputElement;
  const maxDim = el('input', { type: 'number', value: String(settings.image.maxDimension) }) as HTMLInputElement;
  const quality = el('input', { type: 'number', value: String(settings.image.jpegQuality) }) as HTMLInputElement;
  perf.append(
    el('label', {}, 'Max parallel provider calls'), conc,
    el('label', {}, 'Max image dimension'), maxDim,
    el('label', {}, 'JPEG/WebP quality'), quality,
  );

  const saveAll = el('button', { class: 'primary', style: 'margin-top:12px' }, 'Save settings');
  saveAll.addEventListener('click', async () => {
    try {
      await api.put('/settings', {
        retention: { ...settings.retention, keepScreenshots: keepShots.checked, keepReports: keepReports.checked },
        allowedDirectories: allowed.value.split('\n').map(s => s.trim()).filter(Boolean),
        trustedCaptureHosts: hosts.value.split('\n').map(s => s.trim()).filter(Boolean),
        allowPrivateNetworks: allowPrivate.checked,
        concurrency: { maxParallelProviderCalls: parseInt(conc.value) || 3 },
        image: { ...settings.image, maxDimension: parseInt(maxDim.value) || 2048, jpegQuality: parseInt(quality.value) || 85 },
      });
      toast('Settings saved');
    } catch (e) { toast((e as Error).message, 'err'); }
  });
  const exportBtn = el('button', {}, 'Export nonsecret settings');
  exportBtn.addEventListener('click', async () => {
    const data = await api.get('/export');
    const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: 'visionbridge-config.json' });
    a.click();
  });
  const savedDefaultSel = el('select', {}) as HTMLSelectElement;
  const models = await api.get('/models');
  savedDefaultSel.append(Object.assign(el('option', { value: '' }, '— none —')));
  for (const m of models) {
    const opt = el('option', { value: m.id }, m.displayName);
    if (settings.defaultVisionModelProfileId === m.id) opt.selected = true;
    savedDefaultSel.append(opt);
  }
  const defBtn = el('button', {}, 'Set default');
  defBtn.addEventListener('click', async () => {
    await api.put('/settings', { defaultVisionModelProfileId: savedDefaultSel.value || undefined });
    toast('Default vision model updated');
  });

  view.append(card, ret, sec, perf,
    el('div', { class: 'card' }, el('h3', {}, 'Defaults'), el('label', {}, 'Default vision model'), savedDefaultSel, defBtn, el('h2', {}, 'Backup'), exportBtn),
    saveAll);
}
