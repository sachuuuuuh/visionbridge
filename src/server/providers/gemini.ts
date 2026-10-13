import type { ProviderProfile } from '../../shared/types.js';
import type { ProviderAdapter, ProviderRequest, ProviderResponse } from './base.js';
import { ProviderError } from './base.js';

/** Native Google Gemini generateContent adapter. */
export class GeminiAdapter implements ProviderAdapter {
  readonly protocol = 'gemini';

  async chat(profile: ProviderProfile, apiKey: string, req: ProviderRequest): Promise<ProviderResponse> {
    const base = new URL(profile.baseUrl || 'https://generativelanguage.googleapis.com');
    const modelPath = req.model.startsWith('models/') ? req.model : `models/${req.model}`;
    const path = profile.endpointPath || `${base.pathname.replace(/\/$/, '')}/v1beta/${modelPath}:generateContent`;
    const url = new URL(path, base.origin);
    url.searchParams.set('key', apiKey);

    const parts: unknown[] = [{ text: (req.systemPrompt ? req.systemPrompt + '\n\n' : '') + req.prompt }];
    for (const img of req.images) {
      parts.push({ inline_data: { mime_type: img.mimeType, data: img.buffer.toString('base64') } });
    }

    const body = {
      contents: [{ role: 'user', parts }],
      generationConfig: {
        maxOutputTokens: req.maxOutputTokens,
        ...(req.parameters ?? {}),
      },
    };

    const started = Date.now();
    let res: Response;
    try {
      res = await fetch(url.toString(), {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(profile.headers ?? {}) },
        body: JSON.stringify(body),
        signal: req.signal
          ? AbortSignal.any([req.signal, AbortSignal.timeout(profile.timeoutMs)])
          : AbortSignal.timeout(profile.timeoutMs),
      });
    } catch (e) {
      throw new ProviderError(`Connection failed: ${(e as Error).message}`, undefined, undefined, true);
    }
    const durationMs = Date.now() - started;

    if (!res.ok) {
      let detail = '';
      try {
        const json = await res.json();
        detail = json?.error?.message || JSON.stringify(json).slice(0, 500);
      } catch { /* ignore */ }
      throw new ProviderError(`Gemini HTTP ${res.status}`, res.status, detail, res.status === 429 || res.status >= 500);
    }
    const json: any = await res.json().catch(() => null);
    const partsOut = json?.candidates?.[0]?.content?.parts;
    const text = Array.isArray(partsOut) ? partsOut.map((p: any) => p.text ?? '').join('') : '';
    if (!text.trim()) throw new ProviderError('Gemini returned an empty response.', res.status);
    const um = json?.usageMetadata;
    return {
      text,
      usage: { inputTokens: um?.promptTokenCount, outputTokens: um?.candidatesTokenCount },
      rawStatus: res.status,
      durationMs,
    };
  }

  async listModels(profile: ProviderProfile, apiKey: string): Promise<{ id: string; vision?: boolean }[]> {
    const base = new URL(profile.baseUrl || 'https://generativelanguage.googleapis.com');
    const url = new URL(`${base.pathname.replace(/\/$/, '')}/v1beta/models`, base.origin);
    url.searchParams.set('key', apiKey);
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(profile.timeoutMs) });
    if (!res.ok) throw new ProviderError(`Model discovery failed: HTTP ${res.status}`, res.status, undefined, res.status >= 500);
    const json = await res.json();
    const models = Array.isArray(json?.models) ? json.models : [];
    return models
      .filter((m: any) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m: any) => ({
        id: String(m.name).replace(/^models\//, ''),
        // Heuristic from official metadata: vision models accept image input modalities.
        vision: Array.isArray(m.inputTokenLimit) ? undefined : true,
      }));
  }
}
