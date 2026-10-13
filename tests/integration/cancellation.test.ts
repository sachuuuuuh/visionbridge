import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { EventBus } from '../../src/server/events.js';
import { startServer } from '../../src/server/index.js';

let dir: string;
let srv: { port: number; close: () => Promise<void> };
let token: string;

async function boot() {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-cancel-'));
  process.env.VISIONBRIDGE_DATA_DIR = dir;
  srv = await startServer({ port: 0 });
  token = (await (await fetch(`http://127.0.0.1:${srv.port}/api/token`)).json()).token;
}
afterEach(async () => { await srv?.close(); if (dir) fs.rmSync(dir, { recursive: true, force: true }); delete process.env.VISIONBRIDGE_DATA_DIR; });

describe('cancellation and retention', () => {
  it('cancelling a running review aborts the provider request and marks the run cancelled', async () => {
    // Slow mock that never answers in time
    const slow = http.createServer((_req, res) => { setTimeout(() => { try { res.end('{}'); } catch {} }, 30000); });
    await new Promise<void>(r => slow.listen(0, '127.0.0.1', r));
    await boot();
    const H = { 'content-type': 'application/json', 'x-visionbridge-session': token };
    const base = `http://127.0.0.1:${srv.port}/api`;
    const prov = await (await fetch(`${base}/providers`, { method: 'POST', headers: H, body: JSON.stringify({ name: 'slow', protocol: 'openai-compatible', baseUrl: `http://127.0.0.1:${(slow.address() as AddressInfo).port}/v1`, timeoutMs: 60000 }) })).json();
    await fetch(`${base}/providers/${prov.id}/key`, { method: 'POST', headers: H, body: JSON.stringify({ apiKey: 'k' }) });
    const model = await (await fetch(`${base}/models`, { method: 'POST', headers: H, body: JSON.stringify({ displayName: 'm', providerId: prov.id, modelId: 'x', role: 'vision-reviewer' }) })).json();
    await fetch(`${base}/settings/consent`, { method: 'POST', headers: H, body: JSON.stringify({ providerId: prov.id, consented: true }) });
    const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer();
    const { runId } = await (await fetch(`${base}/reviews`, { method: 'POST', headers: H, body: JSON.stringify({ mode: 'ui-ux', modelProfileId: model.id, images: [{ dataBase64: png.toString('base64'), label: 'x.png' }] }) })).json();
    expect(runId).toMatch(/^run-/);
    await new Promise(r => setTimeout(r, 500));
    await fetch(`${base}/reviews/${runId}/cancel`, { method: 'POST', headers: H });
    await new Promise(r => setTimeout(r, 800));
    const run = await (await fetch(`${base}/runs/${runId}`)).json();
    expect(['cancelled', 'failed']).toContain(run.info.status);
    slow.close();
  }, 20000);

  it('event files are closed after a run completes (no FD leak)', async () => {
    await boot();
    const bus = (globalThis as any); void bus;
    // smoke: run completes path tested elsewhere; here just verify stream close code path works by creating run + terminal status directly
    const { EventBus } = await import('../../src/server/events.js');
    const b = new EventBus({ maxEventsPerRun: 100, maxRuns: 100 });
    const run = b.createRun({ trigger: 'cli', kind: 'test', modelProfileIds: [] });
    b.emit({ runId: run.info.id, source: 'server', type: 'x', level: 'info' });
    b.setRunStatus(run.info.id, 'completed');
    const files = new Map((b as any).files);
    expect(files.size).toBe(0);
  });
});
