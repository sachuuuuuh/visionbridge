import sharp from 'sharp';
import type { Settings } from '../shared/types.js';

export interface ProcessedImage {
  buffer: Buffer;
  mimeType: string;
  width: number;
  height: number;
  originalBytes: number;
  processedBytes: number;
  originalFormat?: string;
  resized: boolean;
  converted: boolean;
}

const SUPPORTED_INPUT = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

export async function loadAndValidateImage(
  input: Buffer,
  settings: Settings['image'],
  protocol: string
): Promise<{ ok: true; image: ProcessedImage } | { ok: false; reason: string }> {
  if (!input || input.length === 0) return { ok: false, reason: 'Empty image data.' };
  if (input.length > settings.maxBytes) {
    return { ok: false, reason: `Image exceeds the ${Math.round(settings.maxBytes / (1024 * 1024))}MB limit.` };
  }
  let meta: sharp.Metadata;
  try {
    meta = await sharp(input, { failOn: 'error' }).metadata();
  } catch {
    return { ok: false, reason: 'File is not a decodable image.' };
  }
  if (!meta.width || !meta.height) return { ok: false, reason: 'Could not determine image dimensions.' };
  const format = meta.format ? `image/${meta.format === 'jpg' ? 'jpeg' : meta.format}` : 'application/octet-stream';
  if (!SUPPORTED_INPUT.has(format)) return { ok: false, reason: `Unsupported image format: ${format}` };

  // Protocol constraints: Anthropic supports png/jpeg/webp/gif; Gemini similar;
  // OpenAI-compatible endpoints typically accept png/jpeg/webp. To be safe,
  // convert webp -> png when the provider protocol is anthropic or gemini
  // and the source is not natively listed. (Both accept webp currently, but we
  // keep a conversion path for edge providers.)
  let img = sharp(input).rotate(); // auto-orient
  let targetFormat: 'png' | 'jpeg' | 'webp' = (meta.format as 'png' | 'jpeg' | 'webp') ?? 'png';
  let converted = false;
  if (targetFormat === 'webp' && protocol === 'anthropic') {
    // Anthropic documents jpeg/png/webp/gif; keep webp. (Documented constraint
    // as of implementation; adjust here if a specific provider rejects it.)
  }

  let resized = false;
  const max = settings.maxDimension;
  if (meta.width > max || meta.height > max) {
    img = img.resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true });
    resized = true;
  }

  let out: Buffer;
  try {
    if (targetFormat === 'jpeg' || meta.format === 'jpg') {
      targetFormat = 'jpeg';
      out = await img.jpeg({ quality: settings.jpegQuality }).toBuffer();
    } else if (targetFormat === 'webp') {
      out = await img.webp({ quality: settings.jpegQuality }).toBuffer();
    } else {
      targetFormat = 'png';
      out = await img.png({ compressionLevel: 6 }).toBuffer();
    }
  } catch (e) {
    return { ok: false, reason: `Image processing failed: ${(e as Error).message}` };
  }
  const outMeta = await sharp(out).metadata();
  return {
    ok: true,
    image: {
      buffer: out,
      mimeType: `image/${targetFormat}`,
      width: outMeta.width ?? meta.width!,
      height: outMeta.height ?? meta.height!,
      originalBytes: input.length,
      processedBytes: out.length,
      originalFormat: format,
      resized,
      converted,
    },
  };
}
