import { api } from '../api';
import { el, badge, statusBadge, toast, escapeHtml, validateRequired, validateUrl, setFieldError, clearFieldError } from '../dom';

export async function providersPage(view: HTMLElement): Promise<void> {
  view.innerHTML = `<h1>Providers & Models</h1><p class="subtle">Connections, credentials, model profiles, and capability tests.</p>`;
  
  // Container for providers list
  const providersContainer = el('div');
  const modelsContainer = el('div');
  
  view.append(
    el('div', { class: 'grid cols-2' },
      el('div', { class: 'card' }, el('h3', {}, 'Provider connections'), providersContainer),
      el('div', { class: 'card' }, el('h3', {}, 'Model profiles'), modelsContainer),
    )
  );

  // --- Providers ---
  async function refreshProviders() {
    await renderProvidersList();
  }

  async function renderProvidersList() {
    const providers = await api.get('/providers');
    const presetsList = await api.get('/providers/presets');
    const container = providersContainer;
    container.innerHTML = '';
    
    if (providers.length === 0) {
      container.append(el('p', { class: 'subtle' }, 'No providers yet. Add one below (presets available).'));
    }

    for (const p of providers) {
      const row = el('div', { class: 'card', style: 'background:var(--bg-3)', id: `provider-${p.id}` });
      row.append(el('div', { class: 'row' },
        el('strong', {}, p.name),
        badge(p.protocol, ''),
        p.hasKey ? badge(`key: ${p.maskedKey}`, 'ok') : badge('no API key', 'err'),
        p.enabled ? badge('enabled', 'ok') : badge('disabled', 'warn'),
        el('span', { class: 'spacer' }),
        delBtn('provider', p.id, refreshProviders),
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
        await refreshProviders();
      });
      const delKey = el('button', {}, 'Delete key');
      delKey.addEventListener('click', async () => { await api.del(`/providers/${p.id}/key`); await refreshProviders(); });
      const discover = el('button', {}, 'Discover models');
      discover.addEventListener('click', async () => {
        const out = await api.post(`/providers/${p.id}/discover-models`);
        showModal('Discovered Models', out.models.map((m: any) => `${m.id} ${m.vision ? '✓ vision' : ''}`).join('\n') || 'No models returned.');
      });
      
      row.append(el('div', { class: 'row' }, keyInput, show, saveKey, delKey, discover));
      container.append(row);
    }

    // Add provider form
    const presets = await api.get('/providers/presets');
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
      // Validate form
      let valid = true;
      if (!validateRequired(nameIn)) valid = false;
      if (!validateUrl(urlIn)) valid = false;
      if (!validateRequired(protoSel)) valid = false;
      if (!valid) return;
      
      // Clear errors on valid fields
      clearFieldError(nameIn);
      clearFieldError(urlIn);
      clearFieldError(protoSel);
      
      try {
        await api.post('/providers', { name: nameIn.value, protocol: protoSel.value, baseUrl: urlIn.value, endpointPath: pathIn.value || undefined });
        toast('Provider added');
        nameIn.value = ''; urlIn.value = ''; pathIn.value = ''; presetsSel.value = '';
        await Promise.all([refreshProviders(), refreshModels()]);
      } catch (e) { toast((e as Error).message, 'err'); }
    });
    container.append(el('hr', { style: 'margin:16px 0;border-color:var(--border)' }));
    container.append(el('h2', {}, 'Add provider'), el('label', {}, 'Preset'), presetsSel,
      el('label', {}, 'Name'), nameIn, el('label', {}, 'Protocol'), protoSel,
      el('label', {}, 'Base URL'), urlIn, el('label', {}, 'Endpoint path override'), pathIn, addBtn);
  }

  // --- Models ---
  async function refreshModels() {
    await renderModelsList();
  }

  async function renderModelsList() {
    const models = await api.get('/models');
    const providers = await api.get('/providers');
    const container = modelsContainer;
    container.innerHTML = '';
    
    if (models.length === 0) {
      container.append(el('p', { class: 'subtle' }, 'No model profiles yet.'));
    } else {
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
          delBtn('model', m.id, refreshModels),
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
          await refreshModels();
        });
        row.append(el('div', { class: 'row', style: 'margin-top:8px' }, testBtn));
        container.append(row);
      }
    }
    
    // Always show the add model form
    const providersList = await api.get('/providers');
    const provSel = el('select', {}) as HTMLSelectElement;
    for (const p of providersList) provSel.append(Object.assign(el('option', { value: p.id }, p.name)));
    const dIn = el('input', { placeholder: 'Display name' }) as HTMLInputElement;
    const idIn = el('input', { placeholder: 'Model ID (e.g. moonshotai/kimi-k3)' }) as HTMLInputElement;
    const roleSel = el('select', {}) as HTMLSelectElement;
    for (const r of ['vision-reviewer', 'text-analyst', 'coding', 'general']) roleSel.append(Object.assign(el('option', { value: r }, r)));
    const addBtn = el('button', { class: 'primary' }, 'Add model profile');
    addBtn.addEventListener('click', async () => {
      // Validate form
      let valid = true;
      if (!validateRequired(dIn)) valid = false;
      if (!validateRequired(idIn)) valid = false;
      if (!validateRequired(provSel)) valid = false;
      if (!validateRequired(roleSel)) valid = false;
      if (!valid) return;
      
      // Clear errors on valid fields
      clearFieldError(dIn);
      clearFieldError(idIn);
      clearFieldError(provSel);
      clearFieldError(roleSel);
      
      try {
        await api.post('/models', { displayName: dIn.value, providerId: provSel.value, modelId: idIn.value, role: roleSel.value });
        toast('Model profile added');
        dIn.value = ''; idIn.value = ''; roleSel.value = 'general';
        await refreshModels();
      } catch (e) { toast((e as Error).message, 'err'); }
    });
    container.append(el('hr', { style: 'margin:16px 0;border-color:var(--border)' }));
    container.append(el('h2', {}, 'Add model profile'), el('label', {}, 'Provider'), provSel,
      el('label', {}, 'Display name'), dIn, el('label', {}, 'Model ID'), idIn,
      el('label', {}, 'Role'), roleSel, addBtn);
  }

  function delBtn(kind: string, id: string, onSuccess: () => Promise<void>): HTMLElement {
    const b = el('button', { class: 'danger' }, 'Delete');
    b.addEventListener('click', async () => {
      if (!confirm(`Delete this ${kind}?`)) return;
      await api.del(`/${kind}s/${id}`);
      await onSuccess();
    });
    return b;
  }

  // Initial load
  await Promise.all([refreshProviders(), refreshModels()]);
}

function showModal(title: string, content: string) {
  const backdrop = el('div', { class: 'modal-backdrop' });
  const okBtn = el('button', { class: 'primary' }, 'OK');
  okBtn.addEventListener('click', () => backdrop.remove());
  const modal = el('div', { class: 'modal' },
    el('h3', {}, title),
    el('pre', { style: 'white-space:pre-wrap;font-family:inherit;font-size:13px' }, content),
    el('div', { class: 'row', style: 'margin-top:16px;justify-content:flex-end' }, okBtn)
  );
  backdrop.append(modal);
  document.body.append(backdrop);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });
}