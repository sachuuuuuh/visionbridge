import { api } from '../api';
import { el, toast, statusBadge, validateRequired, validateUrl, setFieldError, clearFieldError } from '../dom';
import { eventLog, connectSSE, modelSelect, renderFindings, findRunReport, runProgress } from './widgets';

export async function capturePage(view: HTMLElement): Promise<void> {
  view.innerHTML = `<h1>Browser Capture</h1><p class="subtle">Capture a website with Playwright, then optionally review it.</p>`;

  const urlIn = el('input', { placeholder: 'https://example.com or http://localhost:3000' }) as HTMLInputElement;
  urlIn.addEventListener('blur', () => validateUrl(urlIn));
  urlIn.addEventListener('input', () => { if (urlIn.classList.contains('error')) validateUrl(urlIn); });
  const presetSel = el('select', {}) as HTMLSelectElement;
  for (const p of ['desktop', 'tablet', 'mobile']) presetSel.append(Object.assign(el('option', { value: p }, p)));
  const wIn = el('input', { placeholder: 'width (custom)' }) as HTMLInputElement;
  const hIn = el('input', { placeholder: 'height (custom)' }) as HTMLInputElement;
  const fullPage = Object.assign(el('input', { type: 'checkbox' }), { checked: false }) as HTMLInputElement;
  const captureBtn = el('button', { class: 'primary' }, 'Capture page');
  const reviewBtn = el('button', { class: 'primary' }, 'Capture & review');
  const resultCard = el('div', { class: 'card', style: 'display:none' });
  const findingsCard = el('div', { class: 'card', style: 'display:none' });
  const log = eventLog();
  const progress = runProgress();
  let currentRunId: string | null = null;

  captureBtn.addEventListener('click', async () => {
    // Validate URL
    if (!validateUrl(urlIn)) return;
    clearFieldError(urlIn);
    
    captureBtn.disabled = true;
    captureBtn.classList.add('loading');
    resultCard.style.display = 'none';
    try {
      const out = await api.post('/capture', {
        url: urlIn.value,
        preset: wIn.value && hIn.value ? undefined : presetSel.value,
        viewport: wIn.value && hIn.value ? { width: parseInt(wIn.value), height: parseInt(hIn.value) } : undefined,
        fullPage: fullPage.checked,
      });
      currentRunId = out.runId;
      progress.start();
    } catch (e) { toast((e as Error).message, 'err'); } finally {
      captureBtn.disabled = false;
      captureBtn.classList.remove('loading');
    }
  });

  const models = await api.get('/models');
  const reviewModelSel = modelSelect(models);
  let reviewRunId: string | null = null;
  reviewBtn.addEventListener('click', async () => {
    // Validate URL
    if (!validateUrl(urlIn)) return;
    clearFieldError(urlIn);
    if (!reviewModelSel.value) return toast('Select a model for review', 'err');
    
    reviewBtn.disabled = true;
    reviewBtn.classList.add('loading');
    findingsCard.style.display = 'none';
    try {
      const out = await api.post('/capture-review', {
        url: urlIn.value,
        preset: wIn.value && hIn.value ? undefined : presetSel.value,
        viewport: wIn.value && hIn.value ? { width: parseInt(wIn.value), height: parseInt(hIn.value) } : undefined,
        fullPage: fullPage.checked,
        modelProfileId: reviewModelSel.value || undefined,
      });
      reviewRunId = out.runId;
      progress.start();
      toast('Capture + review started');
    } catch (e) { toast((e as Error).message, 'err'); } finally {
      reviewBtn.disabled = false;
      reviewBtn.classList.remove('loading');
    }
  });

  view.append(el('div', { class: 'card' },
    el('h3', {}, 'Target'),
    el('label', {}, 'URL'), urlIn,
    el('div', { class: 'grid cols-3' },
      el('div', {}, el('label', {}, 'Preset'), presetSel),
      el('div', {}, el('label', {}, 'Custom width'), wIn),
      el('div', {}, el('label', {}, 'Custom height'), hIn)),
    el('label', { style: 'display:flex;gap:8px;align-items:center' }, fullPage, 'Full page'),
    el('div', { class: 'row' }, captureBtn, reviewBtn, el('span', { class: 'subtle' }, 'review model:'), reviewModelSel),
  ), progress.node, resultCard, findingsCard, log.node);

  connectSSE(async e => {
    if (reviewRunId && e.runId === reviewRunId) {
      log.push(e);
      progress.update(e);
      if (e.type === 'run.status' && ['completed', 'failed'].includes(e.status)) {
        reviewBtn.disabled = false; progress.stop();
        findingsCard.style.display = '';
        findingsCard.innerHTML = '';
        if (e.status === 'completed') {
          const report = await findRunReport(reviewRunId);
          if (report) renderFindings(findingsCard, report);
          else findingsCard.append(el('p', { class: 'subtle' }, 'Report not retained (see Settings).'));
        } else if (e.status === 'failed') {
          const run = await api.get(`/runs/${reviewRunId}`).catch(() => null);
          findingsCard.append(el('div', { class: 'row' }, el('strong', { class: 'sev-critical' }, 'Failed: '), run?.info?.failureSummary ?? 'unknown error'));
        } else if (e.status === 'cancelled') {
          findingsCard.append(el('p', { class: 'subtle' }, 'Run cancelled.'));
        }
      }
      return;
    }
    if (!currentRunId || e.runId !== currentRunId) return;
    log.push(e);
    progress.update(e);
    if (e.type === 'capture.result') {
      resultCard.style.display = '';
      resultCard.innerHTML = '<h3>Capture result</h3>';
      resultCard.append(
        el('div', { class: 'row' }, statusBadge('completed'), el('code', {}, e.meta.finalUrl), el('span', { class: 'subtle' }, `${e.meta.width}×${e.meta.height}`)),
        el('p', { class: 'subtle' }, `Captured ${e.meta.capturedAt}. Console errors: ${e.meta.consoleErrors}. File: ${e.meta.path}`),
        el('p', { class: 'subtle', style: 'font-size:12px' }, 'To review this capture, enable screenshot retention and use the saved path with the Vision Lab upload or MCP tool.'),
      );
      captureBtn.disabled = false;
    }
    if (e.type === 'run.status' && ['failed', 'cancelled'].includes(e.status)) { captureBtn.disabled = false; progress.stop(); }
  });

  // Cleanup on navigation away
  const observer = new MutationObserver(() => {
    if (!document.body.contains(view)) {
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
