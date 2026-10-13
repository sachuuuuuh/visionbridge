import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ConfigStore } from '../server/config.js';
import { CredentialStore } from '../server/credentials.js';
import { HistoryStore } from '../server/history.js';
import { resolveAllowedPath, validateCaptureUrl } from '../server/security.js';
import { loadAndValidateImage } from '../server/images.js';
import { runReview } from '../server/review.js';
import { capturePage, VIEWPORT_PRESETS } from '../server/capture.js';
import { getAdapter } from '../server/adapters.js';
import type { FlowEvent, ModelProfile, ProviderProfile, ReviewMode } from '../shared/types.js';
import { dataDir } from '../server/paths.js';

const errRes = (msg: string | undefined) => ({ isError: true as const, content: [{ type: 'text' as const, text: msg ?? 'unknown error' }] });

const REVIEW_MODES: ReviewMode[] = ['visual-audit', 'ui-ux', 'bug-hunt', 'responsive', 'before-after', 'reference', 'design-consistency', 'text-visibility'];

/** Best-effort event reporter to a running dashboard. Never throws; never writes to stdout. */
class McpEventReporter {
  private port?: number;
  private secret?: string;
  private disabled = false;

  constructor() {
    try {
      const info = JSON.parse(fs.readFileSync(path.join(dataDir(), 'server.json'), 'utf8'));
      const cfg = JSON.parse(fs.readFileSync(path.join(dataDir(), 'config.json'), 'utf8'));
      this.port = info.port;
      this.secret = cfg.ipcSecret;
    } catch {
      this.disabled = true; // dashboard not running — fine
    }
  }

  async report(event: Omit<FlowEvent, 'id' | 'ts'>): Promise<void> {
    if (this.disabled) return;
    try {
      await fetch(`http://127.0.0.1:${this.port}/api/ipc/mcp-event`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-visionbridge-secret': this.secret ?? '' },
        body: JSON.stringify({ event }),
        signal: AbortSignal.timeout(1500),
      });
    } catch {
      this.disabled = false; // keep trying; dashboard may come up later
    }
  }
}

function serializeReport(r: Awaited<ReturnType<typeof runReview>>): string {
  return JSON.stringify({
    id: r.id, runId: r.runId, mode: r.mode, ok: r.ok, error: r.error,
    providerName: r.providerName, modelId: r.modelId, durationMs: r.durationMs,
    usage: r.usage, summary: r.summary, topFindings: r.topFindings,
    findings: r.findings, strengths: r.strengths, nextSteps: r.nextSteps, limitations: r.limitations,
  }, null, 2);
}

export function registerTools(server: McpServer): void {
  const config = new ConfigStore();
  const creds = new CredentialStore();
  const history = new HistoryStore(() => config.settings);
  const reporter = new McpEventReporter();

  async function resolveModel(modelProfileId?: string): Promise<{ model: ModelProfile; provider: ProviderProfile; apiKey: string } | { error: string }> {
    const id = modelProfileId ?? config.settings.defaultVisionModelProfileId;
    if (!id) return { error: 'No modelProfileId supplied and no default vision model configured in the VisionBridge dashboard.' };
    const model = config.getModel(id);
    if (!model) return { error: `Model profile ${id} not found.` };
    const provider = config.getProvider(model.providerId);
    if (!provider) return { error: `Model profile ${id} references an unknown provider.` };
    if (!provider.enabled) return { error: `Provider "${provider.name}" is disabled.` };
    if (model.imageInput === 'unsupported') return { error: `Model "${model.displayName}" previously failed image-input testing. Choose a vision-verified model.` };
    const host = new URL(provider.baseUrl).hostname;
    const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(host);
    const apiKey = creds.getApiKey(provider.id);
    if (!apiKey && !isLocal) return { error: `No API key stored for provider "${provider.name}".` };
    return { model, provider, apiKey: apiKey ?? '' };
  }

  async function loadImages(paths: string[], protocol: string, runId: string) {
    const images = [];
    for (const p of paths) {
      const resolved = resolveAllowedPath(p, config.settings.allowedDirectories);
      if (!resolved.ok) return { error: resolved.reason };
      let buf: Buffer;
      try { buf = fs.readFileSync(resolved.resolved); } catch (e) { return { error: `Cannot read ${resolved.resolved}: ${(e as Error).message}` }; }
      const loaded = await loadAndValidateImage(buf, config.settings.image, protocol);
      if (!loaded.ok) return { error: `Invalid image ${path.basename(p)}: ${loaded.reason}` };
      images.push({ buffer: loaded.image.buffer, mimeType: loaded.image.mimeType, width: loaded.image.width, height: loaded.image.height });
      await reporter.report({ runId, source: 'image', type: 'image.processed', level: 'info', meta: { path: resolved.resolved, width: loaded.image.width, height: loaded.image.height, format: loaded.image.mimeType, resized: loaded.image.resized } });
    }
    return { images };
  }

  server.registerTool(
    'review_screenshot',
    {
      description: 'Submit a screenshot to the configured vision model and return structured visual findings. The image is transmitted to the provider configured in the VisionBridge dashboard for the selected model profile.',
      inputSchema: {
        imagePaths: z.array(z.string()).min(1).max(8).describe('Absolute path(s) to the screenshot(s); must be inside a directory allowed in VisionBridge settings.'),
        instructions: z.string().optional().describe('Optional review instructions.'),
        modelProfileId: z.string().optional().describe('Optional model profile ID; defaults to the configured default vision model.'),
        page: z.string().optional().describe('Optional page name/URL label.'),
        viewport: z.string().optional().describe('Optional viewport label, e.g. "desktop" or "390x844".'),
        mode: z.enum(REVIEW_MODES as [ReviewMode, ...ReviewMode[]]).optional().describe('Review mode. Default: ui-ux.'),
      },
      annotations: { title: 'Review screenshot with vision model' },
    },
    async ({ imagePaths, instructions, modelProfileId, page, viewport, mode }) => {
      const runId = 'run-' + crypto.randomUUID();
      await reporter.report({ runId, source: 'mcp', type: 'tool.invoked', level: 'info', meta: { tool: 'review_screenshot' } });
      const resolved = await resolveModel(modelProfileId);
      if ('error' in resolved) return errRes(resolved.error);
      const { model, provider, apiKey } = resolved;
      if (!config.settings.privacy.providerConsent[provider.id]) {
        return { isError: true, content: [{ type: 'text', text: `Consent required: enable image transmission for provider "${provider.name}" in the VisionBridge dashboard (Settings).` }] };
      }
      await reporter.report({ runId, source: 'capture', type: 'stage.skipped', level: 'info', status: 'skipped', meta: { stage: 'capture', reason: 'manual screenshot path supplied' } });
      const loaded = await loadImages(imagePaths, provider.protocol, runId);
      if ('error' in loaded) return errRes(loaded.error);
      await reporter.report({ runId, source: 'mcp', type: 'tool.execution-started', level: 'info', meta: { tool: 'review_screenshot', model: model.modelId } });
      const { EventBus } = await import('../server/events.js');
      const busShim = new EventBus({ maxEventsPerRun: 10, maxRuns: 5 }); // unused for emission
      // Patch: route bus emits to reporter
      const origEmit = busShim.emit.bind(busShim);
      busShim.emit = (e: Omit<FlowEvent, 'id' | 'ts'>) => { origEmit(e); /* fire-and-forget */ void reporter.report(e); };
      busShim.setStage = (id, sid, status, detail, error) => { void reporter.report({ runId: id, source: 'review', type: `stage.${status}`, level: status === 'failed' ? 'error' : 'info', status, meta: { stage: sid, ...detail }, error }); };
      busShim.incrementFindings = () => {};
      try {
        const report = await runReview({
          mode: mode ?? 'ui-ux', instructions, labels: { page, viewport },
          images: loaded.images!, model, provider, adapter: getAdapter(provider.protocol), apiKey,
          runId, bus: busShim,
        });
        history.save(report);
        await reporter.report({ runId, source: 'mcp', type: report.ok ? 'tool.result-delivered' : 'tool.execution-failed', level: report.ok ? 'info' : 'error', durationMs: report.durationMs, error: report.error });
        if (!report.ok) return { isError: true, content: [{ type: 'text', text: `Vision review failed: ${report.error}` }] };
        return { content: [{ type: 'text', text: serializeReport(report) }] };
      } catch (e) {
        await reporter.report({ runId, source: 'mcp', type: 'tool.execution-failed', level: 'error', error: (e as Error).message });
        return { isError: true, content: [{ type: 'text', text: `Vision review failed: ${(e as Error).message}` }] };
      }
    }
  );

  server.registerTool(
    'compare_screenshots',
    {
      description: 'Compare a BEFORE screenshot with an AFTER screenshot using the configured vision model. Both images are transmitted to the selected provider.',
      inputSchema: {
        beforePath: z.string().describe('Absolute path to the before screenshot.'),
        afterPath: z.string().describe('Absolute path to the after screenshot.'),
        instructions: z.string().optional(),
        modelProfileId: z.string().optional(),
      },
      annotations: { title: 'Compare before and after screenshots' },
    },
    async ({ beforePath, afterPath, instructions, modelProfileId }) => {
      const runId = 'run-' + crypto.randomUUID();
      await reporter.report({ runId, source: 'mcp', type: 'tool.invoked', level: 'info', meta: { tool: 'compare_screenshots' } });
      const resolved = await resolveModel(modelProfileId);
      if ('error' in resolved) return errRes(resolved.error);
      const { model, provider, apiKey } = resolved;
      if (!config.settings.privacy.providerConsent[provider.id]) {
        return { isError: true, content: [{ type: 'text', text: `Consent required for provider "${provider.name}".` }] };
      }
      const loaded = await loadImages([beforePath, afterPath], provider.protocol, runId);
      if ('error' in loaded) return errRes(loaded.error);
      const { EventBus } = await import('../server/events.js');
      const busShim = new EventBus({ maxEventsPerRun: 10, maxRuns: 5 });
      busShim.setStage = (id, sid, status, detail, error) => { void reporter.report({ runId: id, source: 'review', type: `stage.${status}`, level: status === 'failed' ? 'error' : 'info', status, meta: { stage: sid, ...detail }, error }); };
      busShim.incrementFindings = () => {};
      try {
        const report = await runReview({
          mode: 'before-after', instructions: (instructions ?? '') + '\n\nThe FIRST image is BEFORE, the SECOND image is AFTER.', labels: {},
          images: loaded.images!, model, provider, adapter: getAdapter(provider.protocol), apiKey,
          runId, bus: busShim,
        });
        history.save(report);
        await reporter.report({ runId, source: 'mcp', type: report.ok ? 'tool.result-delivered' : 'tool.execution-failed', level: report.ok ? 'info' : 'error', durationMs: report.durationMs, error: report.error });
        if (!report.ok) return { isError: true, content: [{ type: 'text', text: `Comparison failed: ${report.error}` }] };
        return { content: [{ type: 'text', text: serializeReport(report) }] };
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: `Comparison failed: ${(e as Error).message}` }] };
      }
    }
  );

  server.registerTool(
    'capture_page',
    {
      description: 'Capture a screenshot of a web page with Playwright. Returns the saved path (if retention is enabled) plus capture metadata and any console errors.',
      inputSchema: {
        url: z.string().url(),
        preset: z.enum(['desktop', 'tablet', 'mobile']).optional(),
        width: z.number().int().min(200).max(7680).optional(),
        height: z.number().int().min(200).max(7680).optional(),
        fullPage: z.boolean().optional(),
        label: z.string().optional(),
      },
      annotations: { title: 'Capture a web page screenshot' },
    },
    async ({ url, preset, width, height, fullPage, label }) => {
      const runId = 'run-' + crypto.randomUUID();
      await reporter.report({ runId, source: 'mcp', type: 'tool.invoked', level: 'info', meta: { tool: 'capture_page', url } });
      const check = await validateCaptureUrl(url, { trustedHosts: config.settings.trustedCaptureHosts, allowPrivateNetworks: config.settings.allowPrivateNetworks });
      if (!check.ok) return errRes(check.reason);
      try {
        const result = await capturePage({
          url, preset, viewport: width && height ? { width, height } : undefined, fullPage, label,
          keepScreenshot: config.settings.retention.keepScreenshots,
          runId,
        }, config.settings);
        await reporter.report({ runId, source: 'mcp', type: 'tool.result-delivered', level: 'info', meta: { finalUrl: result.finalUrl } });
        const { buffer, ...meta } = result;
        // Return base64 so the caller (and a follow-up review call) has the pixels
        // even when retention is off.
        return { content: [{ type: 'text', text: JSON.stringify({ ...meta, imageBase64: buffer?.toString('base64') }, null, 2) }] };
      } catch (e) {
        await reporter.report({ runId, source: 'mcp', type: 'tool.execution-failed', level: 'error', error: (e as Error).message });
        return { isError: true, content: [{ type: 'text', text: `Capture failed: ${(e as Error).message}` }] };
      }
    }
  );

  server.registerTool(
    'capture_and_review',
    {
      description: 'Capture a web page screenshot with Playwright and immediately review it with the configured vision model. One-call visual review workflow for coding agents.',
      inputSchema: {
        url: z.string().url(),
        preset: z.enum(['desktop', 'tablet', 'mobile']).optional(),
        width: z.number().int().min(200).max(7680).optional(),
        height: z.number().int().min(200).max(7680).optional(),
        fullPage: z.boolean().optional(),
        instructions: z.string().optional(),
        modelProfileId: z.string().optional(),
        mode: z.enum(REVIEW_MODES as [ReviewMode, ...ReviewMode[]]).optional(),
      },
      annotations: { title: 'Capture a page and run a visual review' },
    },
    async ({ url, preset, width, height, fullPage, instructions, modelProfileId, mode }) => {
      const runId = 'run-' + crypto.randomUUID();
      await reporter.report({ runId, source: 'mcp', type: 'tool.invoked', level: 'info', meta: { tool: 'capture_and_review', url } });
      const resolved = await resolveModel(modelProfileId);
      if ('error' in resolved) return errRes(resolved.error);
      const { model, provider, apiKey } = resolved;
      if (!config.settings.privacy.providerConsent[provider.id]) {
        return { isError: true, content: [{ type: 'text', text: `Consent required for provider "${provider.name}".` }] };
      }
      const check = await validateCaptureUrl(url, { trustedHosts: config.settings.trustedCaptureHosts, allowPrivateNetworks: config.settings.allowPrivateNetworks });
      if (!check.ok) return errRes(check.reason);
      try {
        await reporter.report({ runId, source: 'capture', type: 'stage.running', level: 'info', status: 'running', meta: { stage: 'capture', url } });
        const shot = await capturePage({
          url, preset, viewport: width && height ? { width, height } : undefined, fullPage,
          keepScreenshot: config.settings.retention.keepScreenshots, runId,
        }, config.settings);
        const vp = width && height ? { width, height } : VIEWPORT_PRESETS[preset ?? 'desktop'];
        const loaded = await loadAndValidateImage(shot.buffer!, config.settings.image, provider.protocol);
        if (!loaded.ok) return { isError: true, content: [{ type: 'text', text: `Captured image invalid: ${loaded.reason}` }] };
        const { EventBus } = await import('../server/events.js');
        const busShim = new EventBus({ maxEventsPerRun: 10, maxRuns: 5 });
        busShim.setStage = (id, sid, status, detail, error) => { void reporter.report({ runId: id, source: 'review', type: `stage.${status}`, level: status === 'failed' ? 'error' : 'info', status, meta: { stage: sid, ...detail }, error }); };
        busShim.incrementFindings = () => {};
        const report = await runReview({
          mode: mode ?? 'ui-ux', instructions,
          labels: { page: url, viewport: `${vp.width}x${vp.height}` },
          images: [{ buffer: loaded.image.buffer, mimeType: loaded.image.mimeType, width: loaded.image.width, height: loaded.image.height }],
          model, provider, adapter: getAdapter(provider.protocol), apiKey, runId, bus: busShim,
        });
        history.save(report);
        await reporter.report({ runId, source: 'mcp', type: report.ok ? 'tool.result-delivered' : 'tool.execution-failed', level: report.ok ? 'info' : 'error', durationMs: report.durationMs, error: report.error });
        const { buffer, ...meta } = shot;
        return {
          isError: !report.ok,
          content: [{ type: 'text', text: JSON.stringify({ capture: meta, review: JSON.parse(serializeReport(report)) }, null, 2) }],
        };
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: `capture_and_review failed: ${(e as Error).message}` }] };
      }
    }
  );
}
