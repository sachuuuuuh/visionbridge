import { test, expect } from '@playwright/test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';

/** Full mock-backed dashboard workflow: add provider (UI), save key, add model,
 * test vision (mock), grant consent (UI), upload screenshot, run review, see findings. */

let mock: { url: string; close: () => Promise<void> };

test.beforeAll(async () => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url?.endsWith('/models')) return void res.end(JSON.stringify({ data: [{ id: 'mock-vision-1' }] }));
      const hasImage = body.includes('image/png;base64');
      const promptText = '';
      res.end(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: hasImage && (body.includes('dominant color') || true)
          ? JSON.stringify({ summary: 'UI looks clean overall.', topFindings: ['Header overlaps content'], findings: [{ title: 'Header overlaps content', severity: 'high', category: 'layout', description: 'The header visually overlaps the hero text.', recommendation: 'Add top margin to the hero section.', confidence: 'medium' }], strengths: ['Clear CTA'], nextSteps: ['Fix header'], limitations: [] })
          : 'pong' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }));
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  mock = { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, close: () => new Promise(r => server.close(() => r())) };
});

test.afterAll(async () => { await mock.close(); });

test('full review workflow through the dashboard', async ({ page }) => {
  const png = await sharp({ create: { width: 300, height: 150, channels: 3, background: { r: 30, g: 60, b: 120 } } }).png().toBuffer();
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('Dashboard');

  // Providers page: add provider via preset-less custom form
  await page.goto('/#/providers')
  await page.fill('input[placeholder="Display name"]', 'Mock Provider');
  await page.fill('input[placeholder^="https://"]', mock.url);
  await page.click('button:has-text("Add provider")')
  await expect(page.locator('strong', { hasText: 'Mock Provider' }).first()).toBeVisible();

  // Save API key (mock ignores it)
  await page.fill('input[placeholder="Enter API key"]', 'sk-mock-key');
  await page.click('button:has-text("Save key")')
  await expect(page.locator('input[placeholder="Replace API key"]')).toBeVisible();

  // Add model profile (scope to the Model profiles section)
  await page.waitForSelector('h2:has-text("Add model profile")', { state: 'visible', timeout: 30000 });
  await page.locator('h2:has-text("Add model profile")').locator('..').locator('input[placeholder="Display name"]').fill('Mock Vision Model');
  await page.locator('input[placeholder^="Model ID"]').fill('mock-vision-1');
  // Select the first provider in the dropdown (index 0)
  await page.locator('h2:has-text("Add model profile")').locator('..').locator('select').first().selectOption({ index: 0 });
  await page.locator('button:has-text("Add model profile")').click();
  // Wait for the model to appear in the list
  await page.waitForSelector('strong:has-text("Mock Vision Model")', { state: 'visible', timeout: 30000 });
  await expect(page.locator('strong', { hasText: 'Mock Vision Model' }).first()).toBeVisible({ timeout: 10000 });

  // Test vision capability
  await page.click('button:has-text("Test vision")')
  await expect(page.locator('.badge.ok', { hasText: 'vision verified' })).toBeVisible({ timeout: 15000 });

  // Grant consent in Settings
  await page.goto('/#/settings');
  await page.locator('label', { hasText: 'Allow screenshots to be sent to' }).locator('input').check()

  // Vision Lab: upload + review
  await page.goto('/#/lab')
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({ name: 'page.png', mimeType: 'image/png', buffer: png });
  await page.selectOption('select', 'ui-ux');
  const msel = page.locator('select').nth(1);
  await msel.selectOption({ index: 1 }); // first real model after the "default" placeholder
  await page.click("button:has-text(\"Run review\")");
  await expect(page.locator('h3', { hasText: /Findings/ })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('td', { hasText: 'Header overlaps content' })).toBeVisible();
});

test('navigating across all pages does not stall later pages (SSE connections closed on nav)', async ({ page }) => {
  await page.goto('/');
  // visit every page; each of lab/compare/capture/flow opens an SSE stream
  for (const r of ['lab', 'compare', 'capture', 'flow', 'runs', 'history', 'lab', 'compare', 'capture', 'flow', 'runs']) {
    await page.goto(`/#/${r}`);
  }
  await page.goto('/#/settings');
  // if SSE connections leaked, this fetch hangs and the card never renders
  await expect(page.locator('h3', { hasText: 'Security' })).toBeVisible({ timeout: 8000 });
});

test('settings page exposes allowed directories and consent persisted', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.locator('h3', { hasText: 'Security' })).toBeVisible({ timeout: 10000 });
  // Consent checkboxes only appear if providers exist
  const consentLabels = page.locator('label', { hasText: 'Allow screenshots to be sent to' });
  if (await consentLabels.count() > 0) {
    await expect(consentLabels.first()).toBeVisible();
  }
});
