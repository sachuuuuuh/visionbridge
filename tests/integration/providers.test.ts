import { describe, it, expect, afterEach } from 'vitest';
import { OpenAiCompatAdapter } from '../../src/server/providers/openaiCompat.js';
import { testCapabilities } from '../../src/server/visionTest.js';
import { runReview, parseModelOutput } from '../../src/server/review.js';
import { EventBus } from '../../src/server/events.js';
import { loadAndValidateImage } from '../../src/server/images.js';
import { DEFAULT_SETTINGS, type ProviderProfile, type ModelProfile } from '../../src/shared/types.js';
import { startMockProvider } from './mockProvider.js';
import sharp from 'sharp';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function makeProvider(url: string): ProviderProfile {
  return {
    id: 'prov-test', name: 'Mock', protocol: 'openai-compatible', baseUrl: url,
    timeoutMs: 5000, maxOutputTokens: 512, enabled: true,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
}
function makeModel(profile: ProviderProfile): ModelProfile {
  return {
    id: 'mod-test', displayName: 'Mock Vision', providerId: profile.id, modelId: 'mock-vision-1',
    role: 'vision-reviewer', imageInput: 'unknown', visionVerified: false, tests: [],
    createdAt: new Date().toISOString(),
  };
}

let dir: string;
function freshBus(): EventBus {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-ev-'));
  process.env.VISIONBRIDGE_DATA_DIR = dir;
  return new EventBus({ maxEventsPerRun: 100, maxRuns: 10 });
}

afterEach(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

describe('OpenAiCompatAdapter against mock server', () => {
  it('sends Authorization header and image as base64 data URL', async () => {
    const mock = await startMockProvider();
    const adapter = new OpenAiCompatAdapter();
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer();
    const res = await adapter.chat(makeProvider(mock.url), 'sk-real-key', {
      prompt: 'describe', images: [{ buffer: png, mimeType: 'image/png', width: 8, height: 8 }],
      model: 'mock-vision-1', maxOutputTokens: 512,
    });
    expect(res.text).toContain('Mock visual analysis complete');
    expect(mock.requests[0].auth).toBe('Bearer sk-real-key');
    const content = mock.requests[0].body.messages.at(-1).content;
    expect(content.some((c: any) => c.type === 'image_url' && c.image_url.url.startsWith('data:image/png;base64,'))).toBe(true);
    expect(res.usage?.inputTokens).toBe(100);
    await mock.close();
  });

  it('surfaces HTTP errors with provider message', async () => {
    const mock = await startMockProvider({ failStatus: 429 });
    const adapter = new OpenAiCompatAdapter();
    await expect(adapter.chat(makeProvider(mock.url), 'k', { prompt: 'hi', images: [], model: 'm', maxOutputTokens: 64 }))
      .rejects.toThrow(/429/);
    await mock.close();
  });

  it('rejects malformed responses', async () => {
    const mock = await startMockProvider({ malformed: true });
    const adapter = new OpenAiCompatAdapter();
    await expect(adapter.chat(makeProvider(mock.url), 'k', { prompt: 'hi', images: [], model: 'm', maxOutputTokens: 64 }))
      .rejects.toThrow(/Malformed/);
    await mock.close();
  });

  it('discovers models via /models', async () => {
    const mock = await startMockProvider();
    const adapter = new OpenAiCompatAdapter();
    const models = await adapter.listModels!(makeProvider(mock.url), 'k');
    expect(models.map(m => m.id)).toContain('mock-vision-1');
    await mock.close();
  });
});

describe('testCapabilities', () => {
  it('passes text and vision checks against an image-capable mock', async () => {
    const mock = await startMockProvider();
    const res = await testCapabilities(makeProvider(mock.url), makeModel(makeProvider(mock.url)), new OpenAiCompatAdapter(), 'k');
    expect(res.credentials.ok).toBe(true);
    expect(res.text.ok).toBe(true);
    expect(res.vision.ok).toBe(true);
    await mock.close();
  });
});

describe('runReview end-to-end through mock adapter', () => {
  it('produces a normalized report with findings', async () => {
    const mock = await startMockProvider();
    const bus = freshBus();
    const provider = makeProvider(mock.url);
    const model = makeModel(provider);
    const png = await makePngBuf();
    const run = bus.createRun({ trigger: 'dashboard', kind: 'review', sourceLabel: 'test', modelProfileIds: [model.id] });
    const report = await runReview({
      mode: 'ui-ux', images: [{ buffer: png, mimeType: 'image/png', width: 16, height: 16 }],
      model, provider, adapter: new OpenAiCompatAdapter(), apiKey: 'k', runId: run.info.id, bus,
    });
    expect(report.ok).toBe(true);
    expect(report.findings[0].title).toBe('Mock critical finding');
    expect(bus.getRun(run.info.id)?.stages.find(s => s.id === 'request')?.status).toBe('completed');
    await mock.close();
  });

  it('records failure honestly when the provider rejects images', async () => {
    const mock = await startMockProvider({ requireImage: true });
    const png = await makePngBuf();
    const loaded = await loadAndValidateImage(png, DEFAULT_SETTINGS.image, 'openai-compatible');
    expect(loaded.ok).toBe(true);
    const mock2 = await startMockProvider({ failStatus: 400 });
    const bus = freshBus();
    const provider = makeProvider(mock2.url);
    const model = makeModel(provider);
    const run = bus.createRun({ trigger: 'dashboard', kind: 'review', sourceLabel: 't', modelProfileIds: [model.id] });
    const report = await runReview({
      mode: 'ui-ux', images: [{ buffer: png, mimeType: 'image/png', width: 16, height: 16 }],
      model, provider, adapter: new OpenAiCompatAdapter(), apiKey: 'k', runId: run.info.id, bus,
    });
    expect(report.ok).toBe(false);
    expect(report.error).toContain('400');
    expect(bus.getRun(run.info.id)?.stages.find(s => s.id === 'request')?.status).toBe('failed');
    await mock.close(); await mock2.close();
  });
});

async function makePngBuf(): Promise<Buffer> {
  return sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 0, g: 100, b: 200 } } }).png().toBuffer();
}
