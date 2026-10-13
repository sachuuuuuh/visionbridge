import path from 'node:path';
import crypto from 'node:crypto';
import type { Settings } from '../shared/types.js';
import { subdir } from './paths.js';
import type { EventBus } from './events.js';

export const VIEWPORT_PRESETS: Record<string, { width: number; height: number }> = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
};

export interface CaptureOptions {
  url: string;
  viewport?: { width: number; height: number };
  preset?: keyof typeof VIEWPORT_PRESETS;
  fullPage?: boolean;
  label?: string;
  extraDelayMs?: number;
  waitStrategy?: 'load' | 'domcontentloaded' | 'networkidle';
  keepScreenshot: boolean;
  runId?: string;
}

export interface CaptureResult {
  path: string;
  finalUrl: string;
  width: number;
  height: number;
  capturedAt: string;
  consoleErrors: string[];
  buffer?: Buffer;
}

export async function capturePage(
  opts: CaptureOptions,
  settings: Settings,
  bus?: EventBus
): Promise<CaptureResult> {
  const { chromium } = await import('playwright');
  const vp = opts.viewport ?? (opts.preset ? VIEWPORT_PRESETS[String(opts.preset)] : VIEWPORT_PRESETS.desktop);
  const runId = opts.runId ?? 'manual-' + crypto.randomUUID();
  bus?.setStage(runId, 'capture', 'running', { url: opts.url, viewport: vp, fullPage: !!opts.fullPage });
  const t0 = Date.now();

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (e) {
    const msg = (e as Error).message;
    bus?.setStage(runId, 'capture', 'failed', undefined, msg);
    throw new Error(
      `Playwright browser launch failed: ${msg}. Run \`npm run browsers:install\` to install Chromium.`
    );
  }
  const consoleErrors: string[] = [];
  try {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage();
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 500)); });
    page.on('pageerror', e => consoleErrors.push(String(e).slice(0, 500)));

    const waitStrategy = opts.waitStrategy ?? settings.capture.waitStrategy;
    await page.goto(opts.url, { waitUntil: waitStrategy, timeout: settings.capture.timeoutMs });
    const delay = opts.extraDelayMs ?? settings.capture.extraDelayMs;
    if (delay > 0) await page.waitForTimeout(delay);
    const finalUrl = page.url();

    const dir = subdir('screenshots');
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(4).toString('hex')}.png`;
    const file = path.join(dir, name);
    const buffer = await page.screenshot({ fullPage: !!opts.fullPage, type: 'png' });
    let resultPath = file;
    if (opts.keepScreenshot) {
      const fs = await import('node:fs');
      fs.writeFileSync(file, buffer);
    } else {
      resultPath = '(not retained — enable screenshot retention in Settings to persist)';
    }
    await ctx.close();
    const r: CaptureResult = {
      path: resultPath,
      finalUrl,
      width: vp.width,
      height: vp.height,
      capturedAt: new Date().toISOString(),
      consoleErrors,
      buffer,
    };
    bus?.setStage(runId, 'capture', 'completed', {
      finalUrl, viewport: vp, ms: Date.now() - t0, retained: opts.keepScreenshot,
      consoleErrors: consoleErrors.length,
    });
    return r;
  } catch (e) {
    bus?.setStage(runId, 'capture', 'failed', undefined, (e as Error).message);
    throw e;
  } finally {
    await browser.close().catch(() => {});
  }
}
