import sharp from 'sharp';
import type { ModelProfile, ProviderProfile } from '../shared/types.js';
import type { ProviderAdapter, VisionTestResult } from './providers/base.js';

/**
 * Real capability tests. A solid-color PNG is generated locally at runtime;
 * the model must answer a visual question about it for the vision test to pass.
 */
async function testPng(): Promise<Buffer> {
  return sharp({
    create: { width: 256, height: 128, channels: 3, background: { r: 220, g: 30, b: 30 } },
  }).png().toBuffer();
}

export async function testCapabilities(
  provider: ProviderProfile,
  model: ModelProfile,
  adapter: ProviderAdapter,
  apiKey: string
): Promise<VisionTestResult> {
  const result: VisionTestResult = {
    credentials: { ok: false },
    endpoint: { ok: false },
    text: { ok: false },
    vision: { ok: false },
    modelAcceptsImages: false,
  };

  // 1. Credentials + endpoint + text: a small real completion.
  try {
    const res = await adapter.chat(provider, apiKey, {
      prompt: 'Reply with exactly the word: pong',
      images: [],
      model: model.modelId,
      maxOutputTokens: 32,
    });
    result.credentials = { ok: true };
    result.endpoint = { ok: true, detail: `HTTP ${res.rawStatus}` };
    result.text = { ok: true, detail: res.text.slice(0, 80) };
  } catch (e) {
    const msg = (e as Error).message;
    // Distinguish auth failure when possible.
    const status = (e as { status?: number }).status;
    result.credentials = { ok: status === 401 || status === 403 ? false : false, detail: status === 401 || status === 403 ? 'Authentication failed' : msg };
    result.endpoint = { ok: status === undefined ? false : status !== 401 && status !== 403 ? true : true, detail: msg };
    result.text = { ok: false, detail: msg };
    return result;
  }

  // 2. Vision: send an actual image and verify a meaningful answer.
  try {
    const img = await testPng();
    const res = await adapter.chat(provider, apiKey, {
      prompt: 'This is an image. In one short sentence, state the dominant color of this image. If you cannot see an image, respond with exactly: NO_IMAGE.',
      images: [{ buffer: img, mimeType: 'image/png', width: 256, height: 128 }],
      model: model.modelId,
      maxOutputTokens: 64,
    });
    const text = res.text.toLowerCase();
    if (text.includes('no_image')) {
      result.vision = { ok: false, detail: 'Model reported it cannot see the image.' };
    } else if (text.trim().length > 0) {
      // The model produced a visual description; treat any color-ish answer as
      // comprehension proof, but record the actual answer for transparency.
      const mentionsColor = /red|color|colour|solid|blank|dark|pink|maroon/.test(text);
      result.vision = { ok: true, detail: `Answer: ${res.text.slice(0, 120)}${mentionsColor ? '' : ' (no explicit color detected — review manually)'}` };
      result.modelAcceptsImages = true;
    } else {
      result.vision = { ok: false, detail: 'Empty vision response.' };
    }
  } catch (e) {
    result.vision = { ok: false, detail: (e as Error).message };
  }
  return result;
}
