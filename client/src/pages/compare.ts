import { api } from '../api';
import { el, toast, statusBadge } from '../dom';
import { uploadWidget, renderFindings, eventLog, connectSSE, runProgress } from './widgets';

const MODES = ['visual-audit', 'ui-ux', 'bug-hunt', 'responsive', 'before-after', 'reference', 'design-consistency', 'text-visibility'];

export async function comparePage(view: HTMLElement): Promise<void> {
  view.innerHTML = `<h1>Model Comparison</h1><p class="subtle">Run the same screenshot(s) through multiple vision models.</p>`;
  const models = await api.get('/models');
  const visionModels = models.filter((m: any) => m.imageInput !== 'unsupported');

  const upload = uploadWidget();
  const modeSel = el('select', {}) as HTMLSelectElement;
  for (const m of MODES) modeSel.append(Object.assign(el('option', { value: m }, m)));
  const instructions = el('textarea', { rows: '2', placeholder: 'Optional instructions…' }) as HTMLTextAreaElement;
  const selectorBox = el('div', { class: 'card' }, el('h3', {}, 'Models (2–6)'));
  const checked = new Set<string>();
  const selList = el('div', { class: 'grid cols-2' });
  for (const m of visionModels) {
    const cb = Object.assign(el('input', { type: 'checkbox' }), { value: m.id }) as HTMLInputElement;
    cb.addEventListener('change', () => { cb.checked ? checked.add(m.id) : checked.delete(m.id); });
    selList.append(el('label', { style: 'display:flex;gap:8px;align-items:center' }, cb,
      el('span', {}, `${m.displayName} `, el('span', { class: 'mono subtle' }, m.modelId), m.visionVerified ? ' ✓' : '')));
  }
  selectorBox.append(selList);

  const runBtn = el('button', { class: 'primary' }, 'Compare models');
  const results = el('div');
  const log = eventLog();
  const progress = runProgress();
  let currentRunId: string | null = null;

  runBtn.addEventListener('click', async () => {
    if (upload.getImages().length === 0) return toast('Add at least one screenshot', 'err');
    if (checked.size < 2) return toast('Select at least two models', 'err');
    runBtn.disabled = true;
    try {
      const out = await api.post('/compare', {
        mode: modeSel.value,
        modelProfileIds: [...checked],
        instructions: instructions.value || undefined,
        images: upload.getImages().map(i => ({ dataBase64: i.dataBase64, label: i.label })),
      });
      currentRunId = out.runId;
      progress.start();
      toast('Comparison running');
    } catch (e) { toast((e as Error).message, 'err'); runBtn.disabled = false; }
  });

  view.append(el('div', { class: 'grid cols-2' },
    el('div', { class: 'card' }, el('h3', {}, 'Screenshots'), upload.node),
    selectorBox,
  ), el('div', { class: 'card' }, el('label', {}, 'Review mode'), modeSel, el('label', {}, 'Instructions'), instructions, runBtn),
  results, el('div',{style:'margin:8px 0'},progress.node), log.node);

  connectSSE(async e => {
    if (!currentRunId || e.runId !== currentRunId) return;
    log.push(e);
    progress.update(e);
    if (e.type === 'compare.summary') {
      const card = el('div', { class: 'card' }, el('h3', {}, 'Comparison summary'));
      card.append(el('p', {}, e.meta.consensus),
        el('p', { class: 'subtle' }, `Shared findings: ${e.meta.sharedFindingCount}; unique findings: ${e.meta.uniqueFindings.length}`));
      results.append(card);
    }
    if (e.type === 'run.status' && ['completed', 'failed'].includes(e.status)) {
      runBtn.disabled = false; progress.stop();
      const reports = (await api.get('/reports')).filter((r: any) => r.runId === currentRunId);
      results.innerHTML = '';
      results.append(el('div', { class: 'grid cols-2' },
        ...reports.map((rep: any) => {
          const c = el('div', { class: 'card' }, el('h3', {}, `${rep.providerName} / ${rep.modelId}`), statusBadge(rep.ok ? 'completed' : 'failed'));
          renderFindings(c, rep);
          return c;
        }),
      ));
    }
  });

  // Cleanup on navigation away
  const observer = new MutationObserver(() => {
    if (!document.body.contains(view)) {
      upload.destroy();
      observer.disconnect();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}
