import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../src/server/index.js';

let dir: string;
let port: number;
let stop: () => Promise<void>;
let token: string;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-server-'));
  process.env.VISIONBRIDGE_DATA_DIR = dir;
  const srv = await startServer({ port: 0 });
  port = srv.port;
  stop = srv.close;
  token = (await (await fetch(`http://127.0.0.1:${port}/api/token`)).json()).token;
});

afterAll(async () => {
  await stop();
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.VISIONBRIDGE_DATA_DIR;
});

const authed = (init: RequestInit = {}): RequestInit => ({
  ...init,
  headers: { 'content-type': 'application/json', 'x-visionbridge-session': token, ...(init.headers ?? {}) },
});

describe('dashboard API security', () => {
  it('rejects requests without a session token for mutations', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/settings`, { method: 'PUT', headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json' }, body: '{}' });
    expect(res.status).toBe(403);
  });

  it('rejects non-loopback Host headers', async () => {
    const http = await import('node:http');
    const status = await new Promise<number>((resolve) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/health', headers: { Host: 'evil.example.com' } }, res => resolve(res.statusCode ?? 0));
      req.end();
    });
    expect(status).toBe(403);
  });

  it('serves health on loopback', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(res.ok).toBe(true);
  });
});

describe('provider + credential flows through the HTTP API', () => {
  let providerId: string;

  it('creates a provider', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/providers`, authed({ method: 'POST', body: JSON.stringify({ name: 'NVIDIA NIM', protocol: 'openai-compatible', baseUrl: 'https://integrate.api.nvidia.com/v1' }) }));
    expect(res.status).toBe(201);
    providerId = (await res.json()).id;
  });

  it('stores and masks keys; never returns them', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/providers/${providerId}/key`, authed({ method: 'POST', body: JSON.stringify({ apiKey: 'sk-should-never-appear' }) }));
    expect(res.ok).toBe(true);
    const masked = (await res.json()).masked as string;
    expect(masked).not.toContain('sk-should-never-appear');
    const list = await (await fetch(`http://127.0.0.1:${port}/api/providers`)).json();
    expect(JSON.stringify(list)).not.toContain('sk-should-never-appear');
    expect(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).not.toContain('sk-should-never-appear');
  });

  it('rejects invalid provider URLs', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/providers`, authed({ method: 'POST', body: JSON.stringify({ name: 'x', protocol: 'openai-compatible', baseUrl: 'ftp://nope' }) }));
    expect(res.status).toBe(400);
  });

  it('creates a model profile with unknown image capability', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/models`, authed({ method: 'POST', body: JSON.stringify({ displayName: 'Kimi K3', providerId, modelId: 'moonshotai/kimi-k3', role: 'vision-reviewer' }) }));
    expect(res.status).toBe(201);
    const model = await res.json();
    expect(model.imageInput).toBe('unknown');
    expect(model.visionVerified).toBe(false);
  });
});

describe('review request gating', () => {
  it('refuses to transmit images without consent', async () => {
    const providers = await (await fetch(`http://127.0.0.1:${port}/api/providers`)).json();
    const models = await (await fetch(`http://127.0.0.1:${port}/api/models`)).json();
    if (!providers.length || !models.length) return;
    const res = await fetch(`http://127.0.0.1:${port}/api/reviews`, authed({ method: 'POST', body: JSON.stringify({
      mode: 'ui-ux', modelProfileId: models[0].id,
      images: [{ dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP8z8DwnwgRAAA+Agf/PUuweQAAAABJRU5ErkJggg==', label: 'x.png' }],
    }) }));
    expect(res.status).toBe(403);
  });
});
