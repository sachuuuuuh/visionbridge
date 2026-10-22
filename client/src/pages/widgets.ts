import { api, fileToBase64 } from '../api';
import { el, escapeHtml, statusBadge } from '../dom';

export interface UploadedImage { dataBase64: string; label: string; previewUrl: string }

export function uploadWidget(max = 8): { node: HTMLElement; getImages: () => UploadedImage[]; destroy: () => void } {
  const images: UploadedImage[] = [];
  const drop = el('div', { class: 'drop' }, 
    el('div', { style: 'display:flex;flex-direction:column;align-items:center;gap:8px' },
      el('div', { style: 'width:48px;height:48px;border:2px dashed var(--border);border-radius:8px;display:flex;align-items:center;justify-content:center;color:var(--text-dim);font-size:24px' }, '⬆'),
      el('div', {}, 'Drop screenshots here, click to select, or paste from clipboard'),
      el('span', { class: 'subtle', style: 'font-size:11px' }, 'PNG, JPEG, WebP · max 8 files')
    )
  );
  const list = el('div', { class: 'row', style: 'margin-top:10px;flex-wrap:wrap;gap:8px' });
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp'; input.multiple = true; input.style.display = 'none';

  let pasteHandler: ((e: ClipboardEvent) => void) | null = null;

  async function addFiles(files: FileList | File[]) {
    for (const f of Array.from(files)) {
      if (images.length >= max) break;
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) continue;
      images.push({ dataBase64: await fileToBase64(f), label: f.name, previewUrl: URL.createObjectURL(f) });
    }
    renderList();
  }
  function renderList() {
    list.innerHTML = '';
    for (const img of images) {
      const item = el('div', { style: 'display:flex;flex-direction:column;align-items:center;gap:4px;min-width:120px' },
        el('img', { class: 'thumb', src: img.previewUrl, alt: img.label, style: 'object-fit:cover' }),
        el('div', { class: 'subtle', style: 'font-size:11px;max-width:160px;overflow:hidden;text-align:center;white-space:nowrap;text-overflow:ellipsis' }, img.label),
        el('button', { class: 'btn', style: 'padding:2px 8px;font-size:11px;background:var(--err);border-color:var(--err);color:white' }, 'Remove')
      );
      item.querySelector('button')!.addEventListener('click', (e) => { e.stopPropagation(); images.splice(images.indexOf(img), 1); renderList(); });
      list.append(item);
    }
  }
  drop.addEventListener('click', () => input.click());
  input.addEventListener('change', () => addFiles(input.files!));
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('drag'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('drag'); addFiles(e.dataTransfer!.files); });
  
  pasteHandler = (e: ClipboardEvent) => { if (e.clipboardData?.files?.length) addFiles(e.clipboardData.files); };
  document.addEventListener('paste', pasteHandler);

  function destroy() {
    if (pasteHandler) document.removeEventListener('paste', pasteHandler);
    images.forEach(img => URL.revokeObjectURL(img.previewUrl));
  }

  return { node: el('div', {}, drop, input, list), getImages: () => images, destroy };
}

export function modelSelect(models: any[], visionOnly = true): HTMLSelectElement {
  const sel = el('select', {}) as HTMLSelectElement;
  const list = visionOnly ? models.filter((m: any) => m.imageInput !== 'unsupported') : models;
  sel.append(Object.assign(el('option', { value: '' }, '— select a model —')));
  for (const m of list) {
    sel.append(Object.assign(el('option', { value: m.id }, `${m.displayName} (${m.modelId})${m.visionVerified ? ' ✓' : ' ⚠unverified'}`)));
  }
  // Auto-select only if there's exactly ONE vision-verified model and no default set
  const verified = list.filter((m: any) => m.visionVerified);
  if (verified.length === 1 && !sel.value) sel.value = verified[0].id;
  return sel;
}

/** Progress line that shows current run stage + elapsed seconds while active. */
export function runProgress(): { node: HTMLElement; update: (e: { type: string; status?: string; meta?: any }) => void; start: () => void; stop: () => void } {
  const node = el('div', { class: 'subtle', style: 'min-height:22px;font-size:13px' });
  let stage = '';
  let startedAt = 0;
  let timer: number | undefined;
  function render() {
    const elapsed = startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0;
    node.textContent = startedAt ? `Running… stage: ${stage || 'starting'} — ${elapsed}s elapsed` : '';
  }
  return {
    node,
    start() { startedAt = Date.now(); stage = 'starting'; render(); window.clearInterval(timer); timer = window.setInterval(render, 1000); },
    update(e) { if (e.type.startsWith('stage.')) { stage = `${e.meta?.stage}: ${e.status}`; render(); } },
    stop() { window.clearInterval(timer); startedAt = 0; node.textContent = ''; },
  };
}

export function renderFindings(container: HTMLElement, report: any): void {
  container.append(el('div', { class: 'row' },
    el('h3', { style: 'margin:0' }, `Findings (${report.findings.length})`),
    statusBadge(report.ok ? 'completed' : 'failed'),
    el('span', { class: 'subtle' }, `${report.providerName} · ${report.modelId} · ${report.durationMs}ms`),
    report.usage?.inputTokens != null ? el('span', { class: 'badge' }, `in ${report.usage.inputTokens} tok / out ${report.usage.outputTokens} tok`) : '',
  ));
  if (report.summary) container.append(el('p', {}, report.summary));
  if (report.error) container.append(el('p', { class: 'sev-critical' }, report.error));
  const table = el('table', {}, el('tr', {}, el('th', {}, 'Severity'), el('th', {}, 'Finding'), el('th', {}, 'Category'), el('th', {}, 'Recommendation')));
  for (const f of report.findings) {
    table.append(el('tr', {},
      el('td', { class: `sev-${f.severity}` }, f.severity),
      el('td', {}, el('strong', {}, f.title), el('div', { class: 'subtle' }, f.description + (f.evidence ? ` — ${f.evidence}` : ''))),
      el('td', {}, f.category + (f.region ? ` (${f.region})` : '')),
      el('td', {}, f.recommendation),
    ));
  }
  if (report.findings.length) container.append(table);
  for (const [label, items] of [['Strengths', report.strengths], ['Next steps', report.nextSteps], ['Limitations', report.limitations]] as const) {
    if (items?.length) container.append(el('h2', {}, label), el('ul', {}, ...items.map((s: string) => el('li', {}, s))));
  }
  const rawBtn = el('button', {}, 'Show raw response');
  const raw = el('pre', { style: 'display:none' }, report.rawText ?? JSON.stringify(report, null, 2));
  rawBtn.addEventListener('click', () => { raw.style.display = raw.style.display === 'none' ? 'block' : 'none'; });
  const mdBtn = el('button', {}, 'Export Markdown');
  mdBtn.addEventListener('click', () => {
    const md = `# Visual review — ${escapeHtml(report.modelId)}\n\n${report.summary}\n\n` +
      report.findings.map((f: any) => `## [${f.severity}] ${f.title}\n\n- **Category:** ${f.category}\n- **What:** ${f.description}\n- **Why it matters:** ${f.whyItMatters ?? '—'}\n- **Fix:** ${f.recommendation}\n`).join('\n');
    download(`${report.id}.md`, md, 'text/markdown');
  });
  const jsonBtn = el('button', {}, 'Export JSON');
  jsonBtn.addEventListener('click', () => download(`${report.id}.json`, JSON.stringify(report, null, 2), 'application/json'));
  container.append(el('div', { class: 'row', style: 'margin-top:10px' }, rawBtn, mdBtn, jsonBtn), raw);
}

export function download(name: string, content: string, mime: string): void {
  const a = el('a', { href: URL.createObjectURL(new Blob([content], { type: mime })), download: name });
  a.click();
}

export function eventLog(heightPx = 300): { node: HTMLElement; push: (e: any) => void; setPaused: (p: boolean) => void } {
  const log = el('div', { class: 'event-log', style: `max-height:${heightPx}px` });
  let paused = false;
  let entries: string[] = [];
  const node = el('div', {}, el('div', { class: 'row' },
    el('strong', {}, 'Event log'),
    ((pauseBtn) => { pauseBtn.addEventListener('click', () => { paused = !paused; pauseBtn.textContent = paused ? 'Resume' : 'Pause'; }); return pauseBtn; })(el('button', {}, 'Pause')),
    ((clearBtn) => { clearBtn.addEventListener('click', () => { entries = []; log.innerHTML = ''; }); return clearBtn; })(el('button', {}, 'Clear display')),
  ), log);
  function push(e: any) {
    const line = `[${e.ts}] ${e.level.toUpperCase()} ${e.source}/${e.type}${e.status ? ` (${e.status})` : ''}${e.error ? ` — ${e.error}` : ''}`;
    entries.push(line);
    if (entries.length > 500) entries.shift();
    if (!paused) {
      const div = el('div', { class: `event ${e.level}` }, line);
      log.append(div);
      log.scrollTop = log.scrollHeight;
    }
  }
  return { node, push, setPaused: (p: boolean) => { paused = p; } };
}

const openStreams: EventSource[] = [];

/** Close every open SSE stream. Called on every navigation so idle pages
 * don't exhaust the browser's per-origin connection limit (6 for HTTP/1.1),
 * which previously made later page loads hang forever. */
export function closeAllStreams(): void {
  while (openStreams.length) openStreams.pop()!.close();
}

export function connectSSE(onEvent: (e: any) => void): EventSource {
  const es = new EventSource('/api/events');
  es.onmessage = m => { try { onEvent(JSON.parse(m.data)); } catch { /* skip */ } };
  openStreams.push(es);
  return es;
}

export async function findRunReport(runId: string): Promise<any | null> {
  const reports = await api.get('/reports');
  return reports.find((r: any) => r.runId === runId) ?? null;
}
