import { api } from '../api';
import { el, statusBadge } from '../dom';
import { eventLog, connectSSE } from './widgets';

const STAGE_ORDER = ['source', 'capture', 'preprocess', 'model', 'request', 'response', 'parse', 'report', 'mcp', 'followup'];

/** Live Flow: interactive per-run workflow graph + event log. */
export async function flowPage(view: HTMLElement): Promise<void> {
  view.innerHTML = `<h1>Live Flow</h1><p class="subtle">Real-time workflow monitor. Graph nodes reflect actual backend operations.</p>`;
  const runs: any[] = await api.get('/runs');
  const runSel = el('select', {}) as HTMLSelectElement;
  runSel.append(Object.assign(el('option', { value: '' }, '— select a run —')));
  for (const r of runs) {
    runSel.append(Object.assign(el('option', { value: r.id }, `${r.id.slice(0, 18)}… ${r.kind} ${r.status} ${new Date(r.startedAt).toLocaleTimeString()}`)));
  }
  const graphBox = el('div', { class: 'card' }, el('p', { class: 'subtle' }, 'Select a run above or start one from the Vision Lab.'));
  const detailBox = el('div', { class: 'card', style: 'display:none' });
  const log = eventLog(260);
  view.append(el('div', { class: 'card' }, el('div', { class: 'row' }, el('strong', {}, 'Run:'), runSel)), graphBox, detailBox, log.node);

  let currentRunId: string | null = null;
  const stagesMap = new Map<string, any>();

  function renderGraph() {
    graphBox.innerHTML = '';
    const flow = el('div', { class: 'flow' });
    const stages = STAGE_ORDER.map(id => stagesMap.get(id)).filter(Boolean);
    stages.forEach((st, i) => {
      const node = el('div', { class: 'flow-node clickable' },
        el('div', { class: 'row' }, el('strong', {}, st.label), el('span', { class: 'spacer' }), statusBadge(st.status)),
        st.durationMs != null ? el('div', { class: 'subtle', style: 'font-size:12px' }, `${st.durationMs}ms`) : '',
        st.error ? el('div', { class: 'sev-critical', style: 'font-size:12px' }, st.error) : '');
      node.addEventListener('click', () => {
        detailBox.style.display = '';
        detailBox.innerHTML = `<h3>${st.label}</h3>`;
        detailBox.append(el('pre', {}, JSON.stringify(st, null, 2)));
      });
      flow.append(node);
      if (i < stages.length - 1) flow.append(el('div', { class: 'flow-edge' }));
    });
    graphBox.append(flow);
  }

  async function loadRun(id: string) {
    stagesMap.clear();
    log.node.querySelector('.event-log')!.innerHTML = '';
    const data = await api.get(`/runs/${id}`);
    for (const st of data.stages ?? []) stagesMap.set(st.id, st);
    for (const e of data.events ?? []) log.push(e);
    renderGraph();
    currentRunId = id;
  }

  runSel.addEventListener('change', () => { if (runSel.value) loadRun(runSel.value); });

  connectSSE(e => {
    if (currentRunId && e.runId === currentRunId) {
      log.push(e);
      if (e.type.startsWith('stage.')) {
        const existing = stagesMap.get(e.meta.stage) ?? { id: e.meta.stage, label: e.meta.stage, status: 'pending' };
        existing.status = e.status;
        if (e.durationMs != null) existing.durationMs = e.durationMs;
        if (e.error) existing.error = e.error;
        existing.detail = { ...(existing.detail ?? {}), ...(e.meta ?? {}) };
        stagesMap.set(e.meta.stage, existing);
        renderGraph();
      }
    } else if (e.type === 'run.created') {
      // new run started elsewhere (e.g., MCP) — prepend and select it
      const opt = Object.assign(el('option', { value: e.runId }, `${e.runId.slice(0, 18)}… ${e.meta.kind} (live)`));
      runSel.prepend(opt);
    }
  });

  // auto-select run passed from the Runs page, else most recent
  const wanted = sessionStorage.getItem('flowRun');
  sessionStorage.removeItem('flowRun');
  const initial = (wanted && runs.find(r => r.id === wanted)) ? wanted : runs[0]?.id;
  if (initial) { runSel.value = initial; loadRun(initial); }
}
