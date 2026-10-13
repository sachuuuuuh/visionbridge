import type { ProviderProfile } from '../../shared/types.js';
import type { ProviderAdapter, ProviderRequest, ProviderResponse } from './base.js';
import { ProviderError } from './base.js';

/** Native Anthropic Messages API adapter. */
export class AnthropicAdapter implements ProviderAdapter {
  readonly protocol = 'anthropic';

  async chat(profile: ProviderProfile, apiKey: string, req: ProviderRequest): Promise<ProviderResponse> {
    const base = new URL(profile.baseUrl || 'https://api.anthropic.com');
    const path = profile.endpointPath || `${base.pathname.replace(/\/$/, '')}/v1/messages`;
    const url = new URL(path, base.origin).toString();

    const supported = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
    for (const img of req.images) {
      if (!supported.has(img.mimeType)) {
        throw new ProviderError(`Anthropic does not accept ${img.mimeType}; convert the image first.`, 400);
      }
    }

    const content: unknown[] = req.images.map(img => ({
      type: 'image',
      source: { type: 'base64', media_type: img.mimeType, data: img.buffer.toString('base64') },
    }));
    content.push({ type: 'text', text: req.prompt });

    const body = {
      model: req.model,
      max_tokens: req.maxOutputTokens,
      ...(req.systemPrompt ? { system: req.systemPrompt } : {}),
      messages: [{ role: 'user', content }],
      ...(req.parameters ?? {}),
    };

    const started = Date.now();
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          ...(profile.headers ?? {}),
        },
        body: JSON.stringify(body),
        signal: req.signal
          ? AbortSignal.any([req.signal, AbortSignal.timeout(profile.timeoutMs)])
          : AbortSignal.timeout(profile.timeoutMs),
      });
    } catch (e) {
      const err = e as Error;
      throw new ProviderError(`Connection failed: ${err.message}`, undefined, undefined, true);
    }
    const durationMs = Date.now() - started;

    if (!res.ok) {
      let detail = '';
      try {
        const json = await res.json();
        detail = json?.error?.message || JSON.stringify(json).slice(0, 500);
      } catch { /* ignore */ }
      throw new ProviderError(`Anthropic HTTP ${res.status}`, res.status, detail, res.status === 429 || res.status >= 500);
    }
    const json: any = await res.json().catch(() => null);
    const blocks = Array.isArray(json?.content) ? json.content : [];
    const text = blocks.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n');
    if (!text.trim()) throw new ProviderError('Anthropic returned an empty response.', res.status);
    return {
      text,
      usage: { inputTokens: json?.usage?.input_tokens, outputTokens: json?.usage?.output_tokens },
      rawStatus: res.status,
      durationMs,
    };
  }

  async listModels(_profile: ProviderProfile, _apiKey: string): Promise<{ id: string; vision?: boolean }[]> {
    // Anthropic does not expose a models list API on the classic endpoint.
    // Provide known vision-capable IDs as a convenience, marked explicitly.
    return [
      { id: 'claude-3-5-sonnet-20241022', vision: true },
      { id: 'claude-3-5-haiku-20241022', vision: true },
      { id: 'claude-3-opus-20240229', vision: true },
      { id: 'claude-3-sonnet-20240229', vision: true },
      { id: 'claude-2.1', vision: false },
    ];
  }
}
