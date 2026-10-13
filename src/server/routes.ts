import { Router, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import type { ServerContext } from './context.js';
import type { ProviderProfile, ModelProfile, ReviewMode } from '../shared/types.js';
import { PROVIDER_PRESETS, getAdapter } from './adapters.js';
import { ProviderError } from './providers/base.js';
import { validateCaptureUrl, validateProviderUrl, resolveAllowedPath } from './security.js';
import { loadAndValidateImage } from './images.js';
import { runReview } from './review.js';
import { capturePage, VIEWPORT_PRESETS } from './capture.js';
import { testCapabilities } from './visionTest.js';
import { subdir } from './paths.js';

const REVIEW_MODES: ReviewMode[] = ['visual-audit', 'ui-ux', 'bug-hunt', 'responsive', 'before-after', 'reference', 'design-consistency', 'text-visibility'];

const providerSchema = z.object({
  name: z.string().min(1).max(80),
  protocol: z.enum(['openai-compatible', 'anthropic', 'gemini']),
  baseUrl: z.string().url(),
  endpointPath: z.string().max(200).optional().or(z.literal('')),
  headers: z.record(z.string(), z.string().max(500)).optional(),
  timeoutMs: z.number().int().min(1000).max(300000).default(60000),
  maxOutputTokens: z.number().int().min(64).max(32000).default(2048),
  imageDetail: z.enum(['low', 'high', 'auto']).optional(),
  enabled: z.boolean().default(true),
});

const modelSchema = z.object({
  displayName: z.string().min(1).max(120),
  providerId: z.string(),
  modelId: z.string().min(1).max(200),
  role: z.enum(['vision-reviewer', 'text-analyst', 'coding', 'general']).default('general'),
  parameters: z.record(z.string(), z.unknown()).optional(),
  notes: z.string().max(2000).optional(),
});

export function buildRouter(ctx: ServerContext): Router {
  const r = Router();

  const bad = (res: Response, status: number, error: string) => res.status(status).json({ error });

  // ---------- health ----------
  r.get('/health', (_req, res) => {
    res.json({ ok: true, name: 'visionbridge', time: new Date().toISOString() });
  });

  // ---------- settings ----------
  r.get('/settings', (_req, res) => res.json(ctx.config.settings));
  r.put('/settings', (req, res) => {
    const body = req.body ?? {};
    const out = ctx.config.updateSettings(body);
    res.json(out);
  });
  r.post('/settings/consent', (req, res) => {
    const schema = z.object({ providerId: z.string(), consented: z.boolean() });
    const p = schema.safeParse(req.body);
    if (!p.success) return bad(res, 400, 'Invalid consent payload');
    ctx.config.setConsent(p.data.providerId, p.data.consented);
    res.json({ ok: true });
  });
  r.get('/export', (_req, res) => res.json(ctx.config.exportNonSecret()));

  // ---------- providers ----------
  r.get('/providers/presets', (_req, res) => res.json(PROVIDER_PRESETS));
  r.get('/providers', (_req, res) => {
    res.json(ctx.config.listProviders().map(p => ({ ...p, hasKey: ctx.creds.hasKey(p.id), maskedKey: ctx.creds.masked(p.id) })));
  });
  r.post('/providers', (req, res) => {
    const p = providerSchema.safeParse(req.body);
    if (!p.success) return bad(res, 400, p.error.issues.map(i => i.message).join('; '));
    const urlCheck = validateProviderUrl(p.data.baseUrl);
    if (!urlCheck.ok) return bad(res, 400, urlCheck.reason);
    const now = new Date().toISOString();
    const provider: ProviderProfile = {
      id: 'prov-' + crypto.randomBytes(8).toString('hex'),
      ...p.data,
      endpointPath: p.data.endpointPath || undefined,
      createdAt: now,
      updatedAt: now,
    };
    ctx.config.saveProvider(provider);
    res.status(201).json(provider);
  });
  r.put('/providers/:id', (req, res) => {
    const existing = ctx.config.getProvider(req.params.id);
    if (!existing) return bad(res, 404, 'Provider not found');
    const p = providerSchema.partial().safeParse(req.body);
    if (!p.success) return bad(res, 400, p.error.issues.map(i => i.message).join('; '));
    if (p.data.baseUrl) {
      const urlCheck = validateProviderUrl(p.data.baseUrl);
      if (!urlCheck.ok) return bad(res, 400, urlCheck.reason);
    }
    const updated: ProviderProfile = { ...existing, ...p.data, endpointPath: p.data.endpointPath || existing.endpointPath, updatedAt: new Date().toISOString() };
    ctx.config.saveProvider(updated);
    res.json(updated);
  });
  r.delete('/providers/:id', (req, res) => {
    ctx.creds.deleteApiKey(req.params.id);
    ctx.config.deleteProvider(req.params.id);
    res.json({ ok: true });
  });
  r.post('/providers/:id/key', (req, res) => {
    const provider = ctx.config.getProvider(req.params.id);
    if (!provider) return bad(res, 404, 'Provider not found');
    const schema = z.object({ apiKey: z.string().min(1).max(512) });
    const p = schema.safeParse(req.body);
    if (!p.success) return bad(res, 400, 'apiKey required');
    ctx.creds.setApiKey(provider.id, p.data.apiKey);
    res.json({ ok: true, masked: ctx.creds.masked(provider.id) });
  });
  r.delete('/providers/:id/key', (req, res) => {
    ctx.creds.deleteApiKey(req.params.id);
    res.json({ ok: true });
  });
  r.post('/providers/:id/discover-models', async (req, res) => {
    const provider = ctx.config.getProvider(req.params.id);
    if (!provider) return bad(res, 404, 'Provider not found');
    const key = ctx.creds.getApiKey(provider.id) ?? '';
    const adapter = getAdapter(provider.protocol);
    if (!adapter.listModels) return bad(res, 400, `Protocol ${provider.protocol} has no model discovery; enter model IDs manually.`);
    try {
      const models = await adapter.listModels(provider, key);
      res.json({ models });
    } catch (e) {
      bad(res, 502, (e as Error).message);
    }
  });

  // ---------- models ----------
  r.get('/models', (_req, res) => res.json(ctx.config.listModels()));
  r.post('/models', (req, res) => {
    const p = modelSchema.safeParse(req.body);
    if (!p.success) return bad(res, 400, p.error.issues.map(i => i.message).join('; '));
    if (!ctx.config.getProvider(p.data.providerId)) return bad(res, 400, 'Unknown providerId');
    const model: ModelProfile = {
      id: 'mod-' + crypto.randomBytes(8).toString('hex'),
      ...p.data,
      imageInput: 'unknown',
      visionVerified: false,
      tests: [],
      createdAt: new Date().toISOString(),
    };
    ctx.config.saveModel(model);
    res.status(201).json(model);
  });
  r.put('/models/:id', (req, res) => {
    const existing = ctx.config.getModel(req.params.id);
    if (!existing) return bad(res, 404, 'Model not found');
    const p = modelSchema.partial().safeParse(req.body);
    if (!p.success) return bad(res, 400, p.error.issues.map(i => i.message).join('; '));
    const updated = { ...existing, ...p.data };
    ctx.config.saveModel(updated);
    res.json(updated);
  });
  r.delete('/models/:id', (req, res) => {
    ctx.config.deleteModel(req.params.id);
    res.json({ ok: true });
  });

  // ---------- capability testing ----------
  r.post('/models/:id/test', async (req, res) => {
    const model = ctx.config.getModel(req.params.id);
    if (!model) return bad(res, 404, 'Model not found');
    const provider = ctx.config.getProvider(model.providerId);
    if (!provider) return bad(res, 400, 'Model has no valid provider');
    const key = ctx.creds.getApiKey(provider.id);
    const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(new URL(provider.baseUrl).hostname);
    if (!key && !isLocal) return bad(res, 400, 'No API key stored for this provider.');
    const adapter = getAdapter(provider.protocol);
    const run = ctx.bus.createRun({ trigger: 'dashboard', kind: 'test', sourceLabel: model.displayName, modelProfileIds: [model.id], stages: ['model', 'request', 'response'] });
    try {
      const result = await testCapabilities(provider, model, adapter, key ?? '');
      const at = new Date().toISOString();
      model.tests = [
        { kind: 'credentials', ok: result.credentials.ok, at, detail: result.credentials.detail },
        { kind: 'text', ok: result.text.ok, at, detail: result.text.detail },
        { kind: 'vision', ok: result.vision.ok, at, detail: result.vision.detail },
      ];
      model.visionVerified = result.vision.ok;
      model.imageInput = result.vision.ok ? 'supported' : result.text.ok ? 'unsupported' : 'unknown';
      model.lastSuccessfulTest = result.vision.ok ? at : model.lastSuccessfulTest;
      model.lastError = result.vision.ok ? undefined : (result.vision.detail ?? result.text.detail ?? result.credentials.detail);
      ctx.config.saveModel(model);
      ctx.bus.setStage(run.info.id, 'model', 'completed', { model: model.modelId });
      ctx.bus.setStage(run.info.id, 'request', result.text.ok ? 'completed' : 'failed');
      ctx.bus.setStage(run.info.id, 'response', result.vision.ok ? 'completed' : 'failed', undefined, result.vision.detail);
      ctx.bus.setRunStatus(run.info.id, result.vision.ok || result.text.ok ? 'completed' : 'failed', result.vision.detail ?? result.text.detail);
      res.json({ result, model });
    } catch (e) {
      ctx.bus.setRunStatus(run.info.id, 'failed', (e as Error).message);
      bad(res, 500, (e as Error).message);
    }
  });

  // ---------- reviews ----------
  const reviewUploadSchema = z.object({
    mode: z.enum(REVIEW_MODES as [ReviewMode, ...ReviewMode[]]),
    modelProfileId: z.string().optional(),
    instructions: z.string().max(4000).optional(),
    labels: z.object({ page: z.string().max(200).optional(), viewport: z.string().max(100).optional(), source: z.string().max(300).optional() }).optional(),
    images: z.array(z.object({
      dataBase64: z.string().min(10),
      label: z.string().max(200).optional(),
    })).min(1).max(8),
  });

  function activeAbort(runId: string, controller: AbortController): void {
    const unsub = ctx.bus.subscribe(e => {
      if (e.runId !== runId) return;
      if (e.type === 'run.cancel-requested') controller.abort();
      if (e.type === 'run.status' && ['completed', 'failed', 'cancelled', 'timed-out'].includes(e.status ?? '')) unsub();
    });
  }

  r.post('/reviews', async (req, res) => {
    const parsed = reviewUploadSchema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, parsed.error.issues.map(i => i.message).join('; '));
    const modelId = parsed.data.modelProfileId ?? ctx.config.settings.defaultVisionModelProfileId;
    if (!modelId) return bad(res, 400, 'No model selected and no default vision model configured.');
    const model = ctx.config.getModel(modelId);
    if (!model) return bad(res, 404, 'Model profile not found');
    const provider = ctx.config.getProvider(model.providerId);
    if (!provider) return bad(res, 400, 'Model has no provider');
    if (!provider.enabled) return bad(res, 400, 'Provider is disabled');
    if (model.imageInput === 'unsupported') return bad(res, 400, 'This model has been tested and does not accept image input. Choose a vision-verified model.');
    if (!ctx.config.settings.privacy.providerConsent[provider.id]) {
      return bad(res, 403, `Consent required: confirm in Settings that screenshots may be sent to "${provider.name}".`);
    }
    const key = ctx.creds.getApiKey(provider.id);
    const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(new URL(provider.baseUrl).hostname);
    if (!key && !isLocal) return bad(res, 400, 'No API key stored for this provider.');

    const run = ctx.bus.createRun({
      trigger: 'dashboard', kind: 'review',
      sourceLabel: parsed.data.labels?.source ?? parsed.data.labels?.page ?? 'uploaded screenshot(s)',
      modelProfileIds: [model.id],
      stages: ['source', 'capture', 'preprocess', 'model', 'request', 'response', 'parse', 'report'],
    });
    const controller = new AbortController();
    activeAbort(run.info.id, controller);
    ctx.bus.setStage(run.info.id, 'source', 'completed', { origin: 'upload', count: parsed.data.images.length });
    ctx.bus.setStage(run.info.id, 'capture', 'skipped', { reason: 'manual upload (no Playwright capture)' });

    res.status(202).json({ runId: run.info.id });
    (async () => {
      ctx.bus.setRunStatus(run.info.id, 'running');
      try {
        const images = [];
        ctx.bus.setStage(run.info.id, 'preprocess', 'running');
        for (const img of parsed.data.images) {
          const loaded = await loadAndValidateImage(Buffer.from(img.dataBase64, 'base64'), ctx.config.settings.image, provider.protocol);
          if (!loaded.ok) {
            ctx.bus.setStage(run.info.id, 'preprocess', 'failed', undefined, loaded.reason);
            throw new Error(loaded.reason);
          }
          images.push({ buffer: loaded.image.buffer, mimeType: loaded.image.mimeType, width: loaded.image.width, height: loaded.image.height });
          ctx.bus.emit({
            runId: run.info.id, source: 'image', type: 'image.processed', level: 'info',
            meta: { label: img.label, width: loaded.image.width, height: loaded.image.height, bytes: loaded.image.processedBytes, resized: loaded.image.resized, format: loaded.image.mimeType },
          });
        }
        ctx.bus.setStage(run.info.id, 'preprocess', 'completed', { count: images.length });
        ctx.bus.setStage(run.info.id, 'model', 'completed', { provider: provider.name, model: model.modelId, visionVerified: model.visionVerified });
        const report = await runReview({
          mode: parsed.data.mode, instructions: parsed.data.instructions, labels: parsed.data.labels,
          images, model, provider, adapter: getAdapter(provider.protocol), apiKey: key ?? '',
          runId: run.info.id, bus: ctx.bus, signal: controller.signal,
        });
        if (!report.ok) {
          ctx.bus.setRunStatus(run.info.id, 'failed', report.error);
          return;
        }
        ctx.bus.setStage(run.info.id, 'report', 'completed', { findings: report.findings.length, reportId: report.id });
        ctx.bus.setStage(run.info.id, 'mcp', 'skipped', { reason: 'dashboard-triggered review (not via OpenCode)' });
        ctx.bus.setStage(run.info.id, 'followup', 'skipped', { reason: 'no follow-up capture requested' });
        ctx.history.save(report);
        ctx.bus.setRunStatus(run.info.id, 'completed');
      } catch (e) {
        ctx.bus.setRunStatus(run.info.id, controller.signal.aborted ? 'cancelled' : 'failed', (e as Error).message);
      }
    })();
  });

  r.post('/reviews/:runId/cancel', (req, res) => {
    const run = ctx.bus.getRun(req.params.runId);
    if (!run) return bad(res, 404, 'Run not found');
    ctx.bus.emit({ runId: run.info.id, source: 'server', type: 'run.cancel-requested', level: 'warn' });
    res.json({ ok: true });
  });

  // ---------- multi-model compare ----------
  r.post('/compare', async (req, res) => {
    const schema = reviewUploadSchema.omit({ modelProfileId: true }).extend({
      modelProfileIds: z.array(z.string()).min(2).max(6),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, parsed.error.issues.map(i => i.message).join('; '));
    if (parsed.data.images.length < 1) return bad(res, 400, 'At least one image required.');

    const models: { model: ModelProfile; provider: ProviderProfile }[] = [];
    for (const mid of parsed.data.modelProfileIds) {
      const model = ctx.config.getModel(mid);
      if (!model) return bad(res, 404, `Model ${mid} not found`);
      const provider = ctx.config.getProvider(model.providerId);
      if (!provider) return bad(res, 400, `Model ${mid} has no provider`);
      if (!ctx.config.settings.privacy.providerConsent[provider.id]) {
        return bad(res, 403, `Consent required for provider "${provider.name}".`);
      }
      models.push({ model, provider });
    }

    const run = ctx.bus.createRun({
      trigger: 'dashboard', kind: 'compare',
      sourceLabel: parsed.data.labels?.source ?? 'comparison',
      modelProfileIds: parsed.data.modelProfileIds,
      stages: ['source', 'capture', 'preprocess', 'model', 'request', 'response', 'parse', 'report'],
    });
    res.status(202).json({ runId: run.info.id });

    (async () => {
      ctx.bus.setRunStatus(run.info.id, 'running');
      ctx.bus.setStage(run.info.id, 'source', 'completed', { count: parsed.data.images.length });
      ctx.bus.setStage(run.info.id, 'capture', 'skipped', { reason: 'manual upload' });
      try {
        const imagesByProvider = new Map<string, { buffer: Buffer; mimeType: string; width: number; height: number }[]>();
        ctx.bus.setStage(run.info.id, 'preprocess', 'running');
        for (const { provider } of models) {
          if (imagesByProvider.has(provider.id)) continue;
          const imgs = [];
          for (const img of parsed.data.images) {
            const loaded = await loadAndValidateImage(Buffer.from(img.dataBase64, 'base64'), ctx.config.settings.image, provider.protocol);
            if (!loaded.ok) throw new Error(loaded.reason);
            imgs.push({ buffer: loaded.image.buffer, mimeType: loaded.image.mimeType, width: loaded.image.width, height: loaded.image.height });
          }
          imagesByProvider.set(provider.id, imgs);
        }
        ctx.bus.setStage(run.info.id, 'preprocess', 'completed');
        ctx.bus.setStage(run.info.id, 'model', 'completed', { models: models.map(m => m.model.modelId) });

        const limit = Math.min(ctx.config.settings.concurrency.maxParallelProviderCalls, 3);
        const queue = [...models];
        const reports = [] as Awaited<ReturnType<typeof runReview>>[];
        const workers = Array.from({ length: limit }, async () => {
          while (queue.length) {
            const entry = queue.shift();
            if (!entry) break;
            const key = ctx.creds.getApiKey(entry.provider.id);
            const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(new URL(entry.provider.baseUrl).hostname);
            if (!key && !isLocal) continue;
            const report = await runReview({
              mode: parsed.data.mode, instructions: parsed.data.instructions, labels: parsed.data.labels,
              images: imagesByProvider.get(entry.provider.id)!, model: entry.model, provider: entry.provider,
              adapter: getAdapter(entry.provider.protocol), apiKey: key ?? '',
              runId: run.info.id, bus: ctx.bus,
            });
            reports.push(report);
            if (report.ok) ctx.history.save(report);
          }
        });
        await Promise.all(workers);
        const okReports = reports.filter(x => x.ok);
        if (okReports.length === 0) {
          ctx.bus.setRunStatus(run.info.id, 'failed', 'All model calls failed.');
          return;
        }
        const agreement = summarizeAgreement(okReports);
        ctx.bus.setStage(run.info.id, 'report', 'completed', { modelsOk: okReports.length, modelsTotal: models.length });
        ctx.bus.setStage(run.info.id, 'mcp', 'skipped');
        ctx.bus.setStage(run.info.id, 'followup', 'skipped');
        ctx.bus.emit({ runId: run.info.id, source: 'compare', type: 'compare.summary', level: 'info', meta: agreement });
        ctx.bus.setRunStatus(run.info.id, okReports.length < models.length ? 'failed' : 'completed',
          okReports.length < models.length ? `${models.length - okReports.length} model(s) failed.` : undefined);
      } catch (e) {
        ctx.bus.setRunStatus(run.info.id, 'failed', (e as Error).message);
      }
    })();
  });

  // ---------- capture ----------
  r.post('/capture', async (req, res) => {
    const schema = z.object({
      url: z.string().url(),
      preset: z.enum(['desktop', 'tablet', 'mobile']).optional(),
      viewport: z.object({ width: z.number().int().min(200).max(7680), height: z.number().int().min(200).max(7680) }).optional(),
      fullPage: z.boolean().optional(),
      label: z.string().max(200).optional(),
      extraDelayMs: z.number().int().min(0).max(30000).optional(),
      waitStrategy: z.enum(['load', 'domcontentloaded', 'networkidle']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, parsed.error.issues.map(i => i.message).join('; '));
    const check = await validateCaptureUrl(parsed.data.url, {
      trustedHosts: ctx.config.settings.trustedCaptureHosts,
      allowPrivateNetworks: ctx.config.settings.allowPrivateNetworks,
    });
    if (!check.ok) return bad(res, 403, check.reason);

    const run = ctx.bus.createRun({
      trigger: 'dashboard', kind: 'capture', sourceLabel: parsed.data.url, modelProfileIds: [],
      stages: ['source', 'capture'],
    });
    res.status(202).json({ runId: run.info.id });
    (async () => {
      ctx.bus.setRunStatus(run.info.id, 'running');
      ctx.bus.setStage(run.info.id, 'source', 'completed', { url: parsed.data.url });
      try {
        const result = await capturePage({
          ...parsed.data,
          keepScreenshot: ctx.config.settings.retention.keepScreenshots,
          runId: run.info.id,
        }, ctx.config.settings, ctx.bus);
        ctx.bus.emit({ runId: run.info.id, source: 'capture', type: 'capture.result', level: 'info', meta: { ...result, buffer: undefined } });
        ctx.bus.setRunStatus(run.info.id, 'completed');
      } catch (e) {
        ctx.bus.setRunStatus(run.info.id, 'failed', (e as Error).message);
        // Also record the screenshot (unretained) into the run as an event for the modal.
        ctx.bus.emit({ runId: run.info.id, source: 'capture', type: 'capture.error', level: 'error', error: (e as Error).message });
      }
    })();
  });

  // ---------- capture + review (one call) ----------
  r.post('/capture-review', async (req, res) => {
    const schema = z.object({
      url: z.string().url(),
      preset: z.enum(['desktop', 'tablet', 'mobile']).optional(),
      viewport: z.object({ width: z.number().int().min(200).max(7680), height: z.number().int().min(200).max(7680) }).optional(),
      fullPage: z.boolean().optional(),
      mode: z.enum(REVIEW_MODES as [ReviewMode, ...ReviewMode[]]).default('ui-ux'),
      instructions: z.string().max(4000).optional(),
      modelProfileId: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return bad(res, 400, parsed.error.issues.map(i => i.message).join('; '));
    const modelId = parsed.data.modelProfileId ?? ctx.config.settings.defaultVisionModelProfileId;
    if (!modelId) return bad(res, 400, 'No model selected and no default vision model configured.');
    const model = ctx.config.getModel(modelId);
    if (!model) return bad(res, 404, 'Model profile not found');
    const provider = ctx.config.getProvider(model.providerId);
    if (!provider) return bad(res, 400, 'Model has no provider');
    if (model.imageInput === 'unsupported') return bad(res, 400, 'This model does not accept image input.');
    if (!ctx.config.settings.privacy.providerConsent[provider.id]) {
      return bad(res, 403, `Consent required: enable image transmission for "${provider.name}" in Settings.`);
    }
    const check = await validateCaptureUrl(parsed.data.url, { trustedHosts: ctx.config.settings.trustedCaptureHosts, allowPrivateNetworks: ctx.config.settings.allowPrivateNetworks });
    if (!check.ok) return bad(res, 403, check.reason);

    const run = ctx.bus.createRun({
      trigger: 'dashboard', kind: 'capture-review', sourceLabel: parsed.data.url, modelProfileIds: [model.id],
      stages: ['source', 'capture', 'preprocess', 'model', 'request', 'response', 'parse', 'report'],
    });
    res.status(202).json({ runId: run.info.id });
    (async () => {
      ctx.bus.setRunStatus(run.info.id, 'running');
      ctx.bus.setStage(run.info.id, 'source', 'completed', { url: parsed.data.url });
      try {
        const shot = await capturePage({
          url: parsed.data.url, preset: parsed.data.preset, viewport: parsed.data.viewport, fullPage: parsed.data.fullPage,
          keepScreenshot: ctx.config.settings.retention.keepScreenshots, runId: run.info.id,
        }, ctx.config.settings, ctx.bus);
        ctx.bus.setStage(run.info.id, 'preprocess', 'running');
        const loaded = await loadAndValidateImage(shot.buffer!, ctx.config.settings.image, provider.protocol);
        if (!loaded.ok) throw new Error(loaded.reason);
        ctx.bus.setStage(run.info.id, 'preprocess', 'completed', { width: loaded.image.width, height: loaded.image.height, resized: loaded.image.resized });
        ctx.bus.setStage(run.info.id, 'model', 'completed', { provider: provider.name, model: model.modelId });
        const key = ctx.creds.getApiKey(provider.id) ?? '';
        const report = await runReview({
          mode: parsed.data.mode, instructions: parsed.data.instructions,
          labels: { page: shot.finalUrl, viewport: `${shot.width}x${shot.height}` },
          images: [{ buffer: loaded.image.buffer, mimeType: loaded.image.mimeType, width: loaded.image.width, height: loaded.image.height }],
          model, provider, adapter: getAdapter(provider.protocol), apiKey: key, runId: run.info.id, bus: ctx.bus,
        });
        if (!report.ok) { ctx.bus.setRunStatus(run.info.id, 'failed', report.error); return; }
        ctx.bus.setStage(run.info.id, 'report', 'completed', { findings: report.findings.length, reportId: report.id });
        ctx.bus.setStage(run.info.id, 'mcp', 'skipped');
        ctx.bus.setStage(run.info.id, 'followup', 'skipped');
        ctx.history.save(report);
        ctx.bus.setRunStatus(run.info.id, 'completed');
      } catch (e) {
        ctx.bus.setRunStatus(run.info.id, 'failed', (e as Error).message);
      }
    })();
  });

  // ---------- runs / events ----------
  r.get('/runs', (_req, res) => res.json(ctx.bus.listRuns()));
  r.get('/runs/:id', (req, res) => {
    const run = ctx.bus.getRun(req.params.id);
    if (!run && !ctx.bus.listRuns().find(x => x.id === req.params.id)) {
      const events = ctx.bus.readRunEvents(req.params.id);
      if (events.length === 0) return bad(res, 404, 'Run not found');
      return res.json({ info: events.find(e => e.type === 'run.created'), stages: [], events });
    }
    res.json({ ...run, events: ctx.bus.readRunEvents(req.params.id) });
  });
  r.get('/events', (req, res) => {
    res.setHeader('content-type', 'text/event-stream');
    res.setHeader('cache-control', 'no-cache');
    res.setHeader('connection', 'keep-alive');
    res.flushHeaders();
    const unsub = ctx.bus.subscribe(e => {
      res.write(`data: ${JSON.stringify(e)}\n\n`);
    });
    const ping = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => { clearInterval(ping); unsub(); });
  });

  // ---------- reports / history ----------
  r.get('/reports', (_req, res) => res.json(ctx.history.list()));
  r.get('/reports/:id', (req, res) => {
    const report = ctx.history.get(req.params.id);
    if (!report) return bad(res, 404, 'Report not found');
    res.json(report);
  });
  r.delete('/reports/:id', (req, res) => {
    if (!ctx.history.delete(req.params.id)) return bad(res, 404, 'Report not found');
    res.json({ ok: true });
  });
  r.delete('/reports', (_req, res) => {
    const n = ctx.history.clear();
    res.json({ ok: true, deleted: n });
  });

  // ---------- MCP integration ----------
  r.post('/ipc/mcp-event', (req, res) => {
    const secret = req.headers['x-visionbridge-secret'];
    if (secret !== ctx.config.ipcSecret) return bad(res, 403, 'Invalid IPC secret');
    const e = req.body?.event;
    if (!e || typeof e.runId !== 'string' || typeof e.type !== 'string') return bad(res, 400, 'Invalid event');
    // Correlate MCP tool events into an actual Run so they appear in Live Flow/Runs.
    if (e.type === 'tool.invoked') {
      const kind = e.meta?.tool === 'capture_page' ? 'capture'
        : e.meta?.tool === 'capture_and_review' ? 'capture-review'
        : e.meta?.tool === 'compare_screenshots' ? 'compare' : 'review';
      const stages = (kind === 'capture' ? ['source', 'capture']
        : ['source', 'capture', 'preprocess', 'model', 'request', 'response', 'parse', 'report', 'mcp']) as never as import('../shared/types.js').WorkflowStageId[];
      ctx.bus.createRun({
        id: e.runId, trigger: 'mcp', kind, sourceLabel: (e.meta?.url as string) ?? (e.meta?.tool as string) ?? 'mcp tool', modelProfileIds: [], stages,
      });
      ctx.bus.setRunStatus(e.runId, 'running');
      ctx.bus.setStage(e.runId, 'source', 'completed', { origin: 'mcp tool' });
      if (e.meta?.tool !== 'capture_page') ctx.bus.setStage(e.runId, 'mcp', 'running', { tool: e.meta?.tool });
    }
    if (e.type === 'tool.execution-started') {
      ctx.bus.emit(e as never); // counted below by generic emit; here update mcp stage
      ctx.bus.setStage(e.runId, 'mcp', 'running', { started: true });
    }
    if (e.type === 'tool.result-delivered') {
      ctx.bus.setStage(e.runId, 'mcp', 'completed', { durationMs: e.durationMs });
      ctx.bus.setStage(e.runId, 'followup', 'skipped');
      ctx.bus.setRunStatus(e.runId, 'completed');
    }
    if (e.type === 'tool.execution-failed') {
      ctx.bus.setStage(e.runId, 'mcp', 'failed', undefined, e.error);
      ctx.bus.setRunStatus(e.runId, 'failed', e.error);
    }
    if (e.type.startsWith('stage.')) {
      const stage = (e.meta?.stage as string) ?? 'request';
      if (['running','waiting-for-provider','receiving-response','processing','completed','failed','cancelled','skipped'].includes(e.status ?? '')) {
        ctx.bus.setStage(e.runId, stage as never, e.status as never, e.meta, e.error);
      }
    }
    ctx.bus.emit({
      runId: e.runId, source: e.source ?? 'mcp', type: e.type, level: e.level ?? 'info',
      status: e.status, durationMs: e.durationMs, meta: e.meta, error: e.error,
    });
    res.json({ ok: true });
  });
  r.get('/ipc/info', (_req, res) => {
    res.json({ port: ctx.port, pid: process.pid, version: 1 });
  });

  // ---------- vision lab raw image read (only from screenshots dir / allowed dirs) ----------
  r.get('/images/:file', (req, res) => {
    const file = path.join(subdir('screenshots'), path.basename(req.params.file));
    if (!fs.existsSync(file)) return bad(res, 404, 'Not found');
    res.setHeader('content-type', 'image/png');
    fs.createReadStream(file).pipe(res);
  });

  return r;
}

function summarizeAgreement(reports: { findings: { title: string; severity: string }[]; modelProfileId: string; providerName: string; modelId: string }[]) {
  const byTitle = new Map<string, Set<string>>();
  for (const r of reports) {
    for (const f of r.findings) {
      const key = f.title.toLowerCase();
      if (!byTitle.has(key)) byTitle.set(key, new Set());
      byTitle.get(key)!.add(r.modelProfileId);
    }
  }
  const shared = [...byTitle.entries()].filter(([, s]) => s.size > 1).map(([t]) => t);
  const unique = [...byTitle.entries()].filter(([, s]) => s.size === 1).map(([t, s]) => ({ title: t, modelProfileId: [...s][0] }));
  return {
    modelsCompared: reports.map(r => ({ modelProfileId: r.modelProfileId, providerName: r.providerName, modelId: r.modelId, findings: r.findings.length })),
    sharedFindingCount: shared.length,
    uniqueFindings: unique,
    consensus: reports.length > 1 ? (shared.length >= unique.length ? 'models largely agreed' : 'models disagreed on several findings') : 'single model result',
  };
}
