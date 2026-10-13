import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { loadAndValidateImage } from '../../src/server/images.js';
import { DEFAULT_SETTINGS } from '../../src/shared/types.js';

async function makePng(w: number, h: number): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 20, b: 20 } } }).png().toBuffer();
}

describe('loadAndValidateImage', () => {
  it('accepts a valid PNG without modification when small', async () => {
    const buf = await makePng(200, 100);
    const out = await loadAndValidateImage(buf, DEFAULT_SETTINGS.image, 'openai-compatible');
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.image.width).toBe(200);
      expect(out.image.mimeType).toBe('image/png');
      expect(out.image.resized).toBe(false);
    }
  });

  it('resizes oversized images and reports that detail was reduced', async () => {
    const buf = await makePng(8000, 4000);
    const out = await loadAndValidateImage(buf, DEFAULT_SETTINGS.image, 'openai-compatible');
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.image.resized).toBe(true);
      expect(Math.max(out.image.width, out.image.height)).toBeLessThanOrEqual(DEFAULT_SETTINGS.image.maxDimension);
    }
  });

  it('rejects non-image data', async () => {
    const out = await loadAndValidateImage(Buffer.from('not an image'), DEFAULT_SETTINGS.image, 'openai-compatible');
    expect(out.ok).toBe(false);
  });

  it('rejects empty buffers', async () => {
    const out = await loadAndValidateImage(Buffer.alloc(0), DEFAULT_SETTINGS.image, 'openai-compatible');
    expect(out.ok).toBe(false);
  });

  it('rejects oversized files', async () => {
    const out = await loadAndValidateImage(Buffer.alloc(DEFAULT_SETTINGS.image.maxBytes + 1), { ...DEFAULT_SETTINGS.image }, 'openai-compatible');
    expect(out.ok).toBe(false);
  });
});
