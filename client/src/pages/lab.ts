import { api } from '../api';
import { el, toast, validateRequired } from '../dom';
import { uploadWidget, modelSelect, renderFindings, eventLog, connectSSE, findRunReport, runProgress } from './widgets';

const MODES = ['visual-audit', 'ui-ux', 'bug-hunt', 'responsive', 'before-after', 'reference', 'design-consistency', 'text-visibility'];

export async function labPage(view: HTMLElement): Promise<void> {
  view.innerHTML = `<h1>Vision Lab</h1><p class="subtle">Upload screenshots, pick a vision model, run a review.</p>`;
  const models = await api.get('/models');
  const settings = await api.get('/settings');

  const upload = uploadWidget();
  const modeSel = el('select', {}) as HTMLSelectElement;
  for (const m of MODES) modeSel.append(Object.assign(el('option', { value: m }, m)));
  const modelSel = modelSelect(models);
  const instructions = el('textarea', { rows: '3', placeholder: 'Optional instructions for the reviewer…' }) as HTMLTextAreaElement;
  const pageIn = el('input', { placeholder: 'Page/URL label (optional)' }) as HTMLInputElement;
  const vpIn = el('input', { placeholder: 'Viewport label (optional, e.g. desktop 1440x900)' }) as HTMLInputElement;
  const runBtn = el('button', { class: 'primary' }, 'Run review');
  const results = el('div');
  const progress = runProgress();
  const log = eventLog();

  let currentRunId: string | null = null;
  let cancelled = false;
  const cancelBtn = el('button', { class: 'danger', style: 'display:none' }, 'Cancel run');
  cancelBtn.addEventListener('click', async () => {
    if (currentRunId) {
      await api.post(`/reviews/${currentRunId}/cancel`);
      cancelled = true;
    }
  });

  runBtn.addEventListener('click', async () => {
    const imgs = upload.getImages();
    if (imgs.length === 0) return toast('Add at least one screenshot', 'err');
    if (!modelSel.value) return toast('Select a model', 'err');
    if (!modeSel.value) return toast('Select a review mode', 'err');
    
    cancelled = false;
    runBtn.disabled = true;
    cancelBtn.style.display = '';
    try {
      const out = await api.post('/reviews', {
        mode: modeSel.value,
        modelProfileId: modelSel.value || undefined,
        instructions: instructions.value || undefined,
        labels: { page: pageIn.value || undefined, viewport: vpIn.value || undefined },
        images: imgs.map(i => ({ dataBase64: i.dataBase64, label: i.label })),
      });
      currentRunId = out.runId;
      progress.start();
      toast('Review started — watch Live Flow for the pipeline');
    } catch (e) { toast((e as Error).message, 'err'); runBtn.disabled = false; cancelBtn.style.display = 'none'; }
  });

  view.append(
    el('div', { class: 'grid cols-2' },
      el('div', { class: 'card' }, el('h3', {}, 'Screenshots'), upload.node),
      el('div', { class: 'card' }, el('h3', {}, 'Review options'),
        el('label', {}, 'Review mode'), modeSel,
        el('label', {}, 'Model (vision-verified recommended)'), modelSel,
        el('label', {}, 'Instructions'), instructions,
        el('label', {}, 'Page label'), pageIn, el('label', {}, 'Viewport label'), vpIn,
        el('div', { class: 'row', style: 'margin-top:12px' }, runBtn, cancelBtn),
        progress.node,
        el('p', { class: 'subtle', style: 'font-size:12px' }, settings.retention.keepScreenshots ? 'Screenshots are retained (see Settings).' : 'Screenshots are not retained after analysis (see Settings).'),
      ),
    ),
    results, log.node,
  );

  const es = connectSSE(async e => {
    if (currentRunId && e.runId === currentRunId) {
      log.push(e);
      progress.update(e);
      if (e.type === 'run.status' && ['completed', 'failed', 'cancelled'].includes(e.status)) {
        runBtn.disabled = false; cancelBtn.style.display = 'none';
        progress.stop();
        if (e.status === 'completed') {
          const report = await findRunReport(currentRunId);
          results.innerHTML = '';
          if (report) renderFindings(results, report);
          else results.append(el('p', { class: 'subtle' }, 'Report not retained (see Settings).'));
        } else if (cancelled || e.status === 'cancelled') {
          results.append(el('div', { class: 'card', style: 'border-color:var(--warn)' }, 'Run cancelled.'));
        } else if (e.status === 'failed') {
          const run = await api.get(`/runs/${currentRunId}`).catch(() => null);
          const reason = run?.info?.failureSummary ?? 'unknown error';
          results.innerHTML = '';
          results.append(el('div', { class: 'card', style: 'border-color:var(--err)' },
            el('strong', { class: 'sev-critical' }, 'Review failed: '), reason,
            el('div', { class: 'subtle', style: 'margin-top:6px;font-size:12px' }, 'See Live Flow for stage diagnostics. If this is a 429/503, the provider is rate-limiting — retry in a minute.')));
        }
      }
    }
  });

  // Cleanup on navigation away
  const observer = new MutationObserver(() => {
    if (!document.body.contains(view)) {
      upload.destroy();
      es.close();
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
