import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { subdir } from './paths.js';
import type { FlowEvent, RunInfo, RunStatus, StageInfo, StageStatus, WorkflowStageId } from '../shared/types.js';

const STAGE_DEFS: { id: WorkflowStageId; label: string }[] = [
  { id: 'source', label: 'Screenshot source' },
  { id: 'capture', label: 'Playwright capture / upload' },
  { id: 'preprocess', label: 'Image validation & preprocessing' },
  { id: 'model', label: 'Selected provider & model' },
  { id: 'request', label: 'Vision analysis request' },
  { id: 'response', label: 'Model response' },
  { id: 'parse', label: 'Parsing & finding normalization' },
  { id: 'report', label: 'Visual findings & recommendations' },
  { id: 'mcp', label: 'MCP tool response to OpenCode' },
  { id: 'followup', label: 'Follow-up visual review' },
];

export interface Run {
  info: RunInfo;
  stages: StageInfo[];
}

type EventListener = (e: FlowEvent) => void;

/**
 * In-memory run registry + event bus with JSONL persistence.
 * SSE subscribers receive live events; events also spool to
 * <data>/events/<runId>.jsonl respecting retention limits.
 */
export class EventBus {
  private listeners = new Set<EventListener>();
  private runs = new Map<string, Run>();
  private maxEventsPerRun: number;
  private maxRuns: number;
  private files = new Map<string, fs.WriteStream>();
  private counts = new Map<string, number>();

  constructor(opts: { maxEventsPerRun: number; maxRuns: number }) {
    this.maxEventsPerRun = opts.maxEventsPerRun;
    this.maxRuns = opts.maxRuns;
    subdir('events');
  }

  subscribe(fn: EventListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  createRun(partial: Omit<RunInfo, 'id' | 'startedAt' | 'status' | 'findingsCount'> & { id?: string; stages?: WorkflowStageId[] }): Run {
    const id = partial.id ?? 'run-' + crypto.randomUUID();
    const info: RunInfo = {
      id,
      startedAt: new Date().toISOString(),
      status: 'queued',
      findingsCount: 0,
      ...partial,
    };
    const stageIds = partial.stages ?? STAGE_DEFS.map(s => s.id);
    // always include the full pipeline; mark irrelevant stages as skipped later
    const stages: StageInfo[] = STAGE_DEFS.map(d => ({
      id: d.id,
      label: d.label,
      status: stageIds.includes(d.id) ? 'pending' : 'skipped',
    }));
    const run: Run = { info, stages };
    this.runs.set(id, run);
    this.emit({ runId: id, source: 'server', type: 'run.created', level: 'info', status: 'queued', meta: { kind: info.kind, trigger: info.trigger } });
    this.prune();
    return run;
  }

  getRun(id: string): Run | undefined { return this.runs.get(id); }
  listRuns(): RunInfo[] {
    return [...this.runs.values()].map(r => r.info).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  setRunStatus(id: string, status: RunStatus, failureSummary?: string): void {
    const run = this.runs.get(id);
    if (!run) return;
    run.info.status = status;
    if (status === 'completed' || status === 'failed' || status === 'cancelled' || status === 'timed-out') {
      run.info.endedAt = new Date().toISOString();
    }
    if (failureSummary) run.info.failureSummary = failureSummary;
    this.emit({ runId: id, source: 'server', type: 'run.status', level: status === 'failed' ? 'error' : 'info', status, error: failureSummary });
  }

  setStage(id: string, stageId: WorkflowStageId, status: StageStatus, detail?: Record<string, unknown>, error?: string): void {
    const run = this.runs.get(id);
    if (!run) return;
    const stage = run.stages.find(s => s.id === stageId);
    if (!stage) return;
    if (status === 'running' && !stage.startedAt) stage.startedAt = new Date().toISOString();
    if (['completed', 'failed', 'cancelled', 'skipped'].includes(status)) {
      stage.endedAt = new Date().toISOString();
      if (stage.startedAt) stage.durationMs = Date.parse(stage.endedAt) - Date.parse(stage.startedAt);
    }
    stage.status = status;
    if (detail) stage.detail = { ...(stage.detail ?? {}), ...detail };
    if (error) stage.error = error;
    this.emit({ runId: id, source: 'server', type: `stage.${status}`, level: status === 'failed' ? 'error' : 'info', status, meta: { stage: stageId, ...detail }, error, durationMs: stage.durationMs });
  }

  incrementFindings(id: string, n: number): void {
    const run = this.runs.get(id);
    if (run) run.info.findingsCount += n;
  }

  emit(e: Omit<FlowEvent, 'id' | 'ts'>): void {
    const full: FlowEvent = { id: crypto.randomUUID(), ts: new Date().toISOString(), ...e };
    for (const l of this.listeners) {
      try { l(full); } catch { /* ignore */ }
    }
    this.persist(full);
    // Close the per-run event stream once the run reaches a terminal state (FD hygiene).
    if (full.type === 'run.status' && ['completed', 'failed', 'cancelled', 'timed-out'].includes(full.status ?? '')) {
      const ws = this.files.get(full.runId);
      if (ws) { ws.end(); this.files.delete(full.runId); }
    }
  }

  private persist(e: FlowEvent): void {
    const dir = subdir('events');
    const file = path.join(dir, `${e.runId}.jsonl`);
    let ws = this.files.get(e.runId);
    if (!ws) {
      ws = fs.createWriteStream(file, { flags: 'a' });
      this.files.set(e.runId, ws);
      this.counts.set(e.runId, 0);
    }
    const count = (this.counts.get(e.runId) ?? 0) + 1;
    if (count > this.maxEventsPerRun) {
      if (count === this.maxEventsPerRun + 1) {
        ws.write(JSON.stringify({ id: crypto.randomUUID(), ts: new Date().toISOString(), runId: e.runId, source: 'server', type: 'events.truncated', level: 'warn', meta: {} }) + '\n');
      }
      return;
    }
    this.counts.set(e.runId, count);
    ws.write(JSON.stringify(e) + '\n');
  }

  private prune(): void {
    const runs = this.listRuns(); // desc
    for (const extra of runs.slice(this.maxRuns)) {
      this.runs.delete(extra.id);
      this.files.get(extra.id)?.end();
      this.files.delete(extra.id);
      try { fs.unlinkSync(path.join(subdir('events'), `${extra.id}.jsonl`)); } catch {}
    }
  }

  readRunEvents(runId: string): FlowEvent[] {
    const file = path.join(subdir('events'), `${runId}.jsonl`);
    try {
      return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as FlowEvent);
    } catch { return []; }
  }
}
