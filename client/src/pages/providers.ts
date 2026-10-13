import { api } from '../api';
import { el, badge, statusBadge, toast, escapeHtml } from '../dom';

export async function providersPage(view: HTMLElement): Promise<void> {
  view.innerHTML = `<h1>Providers & Models</h1><p class="subtle">Connections, credentials, model profiles, and capability tests.</p>`;
  await renderProviders(view);
  await renderModels(view);

  async function renderProviders(root: HTMLElement) {
    const providers = await api.get('/providers');
    const presets = await api.get('/providers/presets');
    const card = el('div', { class: 'card' }, el('h3', {}, 'Provider connections'));
    if (providers.length === 0) card.append(el('p', { class: 'subtle' }, 'No providers yet. Add one below (presets available).'));

    for (const p of providers) {
      const row = el('div', { class: 'card', style: 'background:var(--bg-3)' });
      row.append(el('div', { class: 'row' },
        el('strong', {}, p.name),
        badge(p.protocol, ''),
        p.hasKey ? badge(`key: ${p.maskedKey}`, 'ok') : badge('no API key', 'err'),
        p.enabled ? badge('enabled', 'ok') : badge('disabled', 'warn'),
        el('span', { class: 'spacer' }),
        delBtn('provider', p.id),
      ));
      row.append(el('div', { class: 'mono subtle', style: 'margin:6px 0' }, `${p.baseUrl}${p.endpointPath ?? ''}`));
      const keyInput = el('input', { type: 'password', placeholder: p.hasKey ? 'Replace API key' : 'Enter API key', autocomplete: 'off' }) as HTMLInputElement;
      const show = el('button', {}, 'show');
      show.addEventListener('click', () => { keyInput.type = keyInput.type === 'password' ? 'text' : 'password'; });
      const saveKey = el('button', {}, 'Save key');
      saveKey.addEventListener('click', async () => {
        if (!keyInput.value) return toast('Enter a key first', 'err');
        await api.post(`/providers/${p.id}/key`, { apiKey: keyInput.value });
        toast('Key saved securely');
        view.innerHTML = ''; await providersPage(view);
      });
      const delKey = el('button', {}, 'Delete key');
      delKey.addEventListener('click', async () => { await api.del(`/providers/${p.id}/key`); view.innerHTML = ''; await providersPage(view); });
      const discover = el('button', {}, 'Discover models');
      discover.addEventListener('click', async () => {
        const out = await api.post(`/providers/${p.id}/discover-models`);
        alert(out.models.map((m: any) => m.id + (m.vision ? ' (vision)' : '')).join('\n') || 'No models returned.');
      });
      const consent = el('button', {}, 'Toggle image-consent');
      row.append(el('div', { class: 'row' }, keyInput, show, saveKey, delKey, discover));
      card.append(row);
    }

    // add provider form
    const presetsSel = el('select', {}) as HTMLSelectElement;
    presetsSel.append(Object.assign(el('option', { value: '' }, '— preset (optional) —')));
    for (const pr of presets) presetsSel.append(Object.assign(el('option', { value: pr.id }, `${pr.name} (${pr.baseUrl})`)));
    const nameIn = el('input', { placeholder: 'Display name' }) as HTMLInputElement;
    const urlIn = el('input', { placeholder: 'https://api.example.com/v1' }) as HTMLInputElement;
    const protoSel = el('select', {}) as HTMLSelectElement;
    for (const pr of ['openai-compatible', 'anthropic', 'gemini']) protoSel.append(Object.assign(el('option', { value: pr }, pr)));
    const pathIn = el('input', { placeholder: 'Endpoint path override (optional)' }) as HTMLInputElement;
    presetsSel.addEventListener('change', () => {
      const pr = presets.find((x: any) => x.id === presetsSel.value);
      if (!pr) return;
      nameIn.value = pr.name; urlIn.value = pr.baseUrl; protoSel.value = pr.protocol;
    });
    const addBtn = el('button', { class: 'primary' }, 'Add provider');
    addBtn.addEventListener('click', async () => {
      try {
        await api.post('/providers', { name: nameIn.value, protocol: protoSel.value, baseUrl: urlIn.value, endpointPath: pathIn.value || undefined });
        toast('Provider added');
        view.innerHTML = ''; await providersPage(view);
      } catch (e) { toast((e as Error).message, 'err'); }
    });
    card.append(el('h2', {}, 'Add provider'), el('label', {}, 'Preset'), presetsSel,
      el('label', {}, 'Name'), nameIn, el('label', {}, 'Protocol'), protoSel,
      el('label', {}, 'Base URL'), urlIn, el('label', {}, 'Endpoint path override'), pathIn, addBtn);
    return root.append(card);
  }

  async function renderModels(root: HTMLElement) {
    const models = await api.get('/models');
    const providers = await api.get('/providers');
    const card = el('div', { class: 'card' }, el('h3', {}, 'Model profiles'));
    if (models.length === 0) card.append(el('p', { class: 'subtle' }, 'No model profiles yet.'));
    for (const m of models) {
      const prov = providers.find((p: any) => p.id === m.providerId);
      const row = el('div', { class: 'card', style: 'background:var(--bg-3)' });
      const lastTest = m.tests?.length ? m.tests[m.tests.length - 1] : null;
      row.append(el('div', { class: 'row' },
        el('strong', {}, m.displayName), el('span', { class: 'mono subtle' }, m.modelId),
        badge(m.role, ''),
        statusBadge(m.imageInput),
        m.visionVerified ? badge('vision verified', 'ok') : badge('vision unverified', 'warn'),
        el('span', { class: 'spacer' }),
        delBtn('model', m.id),
      ));
      if (m.lastError) row.append(el('div', { class: 'sev-critical', style: 'font-size:12px;margin-top:4px' }, `last error: ${escapeHtml(m.lastError)}`));
      if (lastTest) row.append(el('div', { class: 'subtle', style: 'font-size:12px' }, `last ${lastTest.kind} test: ${lastTest.ok ? 'ok' : 'failed'} ${lastTest.at}`));
      const testBtn = el('button', { class: 'primary' }, 'Test vision');
      testBtn.addEventListener('click', async () => {
        testBtn.disabled = true; testBtn.textContent = 'Testing…';
        try {
          const out = await api.post(`/models/${m.id}/test`);
          toast(out.result.vision.ok ? 'Vision test PASSED' : `Vision test failed: ${out.result.vision.detail ?? ''}`, out.result.vision.ok ? '' : 'err');
        } catch (e) { toast((e as Error).message, 'err'); }
        view.innerHTML = ''; await providersPage(view);
      });
      row.append(el('div', { class: 'row', style: 'margin-top:8px' }, testBtn));
      card.append(row);
    }

    // add model form
    const provSel = el('select', {}) as HTMLSelectElement;
    for (const p of providers) provSel.append(Object.assign(el('option', { value: p.id }, p.name)));
    const dIn = el('input', { placeholder: 'Display name' }) as HTMLInputElement;
    const idIn = el('input', { placeholder: 'Model ID (e.g. moonshotai/kimi-k3)' }) as HTMLInputElement;
    const roleSel = el('select', {}) as HTMLSelectElement;
    for (const r of ['vision-reviewer', 'text-analyst', 'coding', 'general']) roleSel.append(Object.assign(el('option', { value: r }, r)));
    const addBtn = el('button', { class: 'primary' }, 'Add model profile');
    addBtn.addEventListener('click', async () => {
      try {
        await api.post('/models', { displayName: dIn.value, providerId: provSel.value, modelId: idIn.value, role: roleSel.value });
        toast('Model profile added');
        view.innerHTML = ''; await providersPage(view);
      } catch (e) { toast((e as Error).message, 'err'); }
    });
    card.append(el('h2', {}, 'Add model profile'), el('label', {}, 'Provider'), provSel,
      el('label', {}, 'Display name'), dIn, el('label', {}, 'Model ID'), idIn,
      el('label', {}, 'Role'), roleSel, addBtn);
    root.append(card);
  }

  function delBtn(kind: string, id: string): HTMLElement {
    const b = el('button', { class: 'danger' }, 'Delete');
    b.addEventListener('click', async () => {
      if (!confirm(`Delete this ${kind}?`)) return;
      await api.del(`/${kind}s/${id}`);
      view.innerHTML = ''; await providersPage(view);
    });
    return b;
  }
}
