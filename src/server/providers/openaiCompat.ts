import type { ProviderProfile } from '../../shared/types.js';
import type { ProviderAdapter, ProviderRequest, ProviderResponse } from './base.js';
import { ProviderError } from './base.js';

/**
 * OpenAI Chat Completions-compatible adapter.
 * Covers: NVIDIA NIM, Moonshot/Kimi, Z.ai/GLM, OpenRouter, OpenAI,
 * LM Studio, Ollama (OpenAI-compatible endpoint), vLLM, etc.
 */
export class OpenAiCompatAdapter implements ProviderAdapter {
  readonly protocol = 'openai-compatible';

  async chat(profile: ProviderProfile, apiKey: string, req: ProviderRequest): Promise<ProviderResponse> {
    const base = new URL(profile.baseUrl);
    const path = profile.endpointPath || `${base.pathname.replace(/\/$/, '')}/chat/completions`;
    const url = new URL(path, base.origin).toString();

    const content: unknown[] = [{ type: 'text', text: req.prompt }];
    for (const img of req.images) {
      const b64 = img.buffer.toString('base64');
      const imageUrl: Record<string, unknown> = { url: `data:${img.mimeType};base64,${b64}` };
      if (req.imageDetail) imageUrl.detail = req.imageDetail;
      content.push({ type: 'image_url', image_url: imageUrl });
    }

    const body: Record<string, unknown> = {
      model: req.model,
      messages: [
        ...(req.systemPrompt ? [{ role: 'system', content: req.systemPrompt }] : []),
        { role: 'user', content },
      ],
      max_tokens: req.maxOutputTokens,
      ...(req.parameters ?? {}),
    };

    const started = Date.now();
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
          ...(profile.headers ?? {}),
        },
        body: JSON.stringify(body),
        signal: req.signal
          ? AbortSignal.any([req.signal, AbortSignal.timeout(profile.timeoutMs)])
          : AbortSignal.timeout(profile.timeoutMs),
      });
    } catch (e) {
      const err = e as Error;
      if (err.name === 'AbortError' || err.name === 'TimeoutError') {
        throw new ProviderError(`Provider request timed out after ${profile.timeoutMs}ms`, undefined, err.message, true);
      }
      throw new ProviderError(`Connection failed: ${err.message}`, undefined, undefined, true);
    }
    const durationMs = Date.now() - started;

    if (!res.ok) {
      let detail = '';
      try {
        const txt = await res.text();
        try {
          const parsed = JSON.parse(txt);
          detail = parsed?.error?.message || parsed?.message || txt.slice(0, 500);
        } catch { detail = txt.slice(0, 500); }
      } catch { /* ignore */ }
      const retryable = res.status === 429 || res.status >= 500;
      const hint = res.status === 401 ? 'Check the API key.'
        : res.status === 404 ? 'Check the model ID and endpoint path.'
        : res.status === 429 ? 'Rate limited; slow down or reduce concurrency.'
        : undefined;
      throw new ProviderError(`HTTP ${res.status} from provider${hint ? ` — ${hint}` : ''}`, res.status, detail, retryable);
    }

    let json: any;
    try {
      json = await res.json();
    } catch {
      throw new ProviderError('Malformed provider response (not JSON).', res.status);
    }
    const text: string | undefined = json?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) {
      throw new ProviderError('Provider returned an empty or malformed completion.', res.status);
    }
    return {
      text,
      usage: {
        inputTokens: json?.usage?.prompt_tokens,
        outputTokens: json?.usage?.completion_tokens,
      },
      rawStatus: res.status,
      durationMs,
    };
  }

  async listModels(profile: ProviderProfile, apiKey: string): Promise<{ id: string; vision?: boolean }[]> {
    const base = new URL(profile.baseUrl);
    const url = new URL(`${base.pathname.replace(/\/$/, '')}/models`, base.origin).toString();
    const res = await fetch(url, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(profile.timeoutMs),
    });
    if (!res.ok) throw new ProviderError(`Model discovery failed: HTTP ${res.status}`, res.status, undefined, res.status >= 500);
    const json = await res.json();
    const data = Array.isArray(json?.data) ? json.data : [];
    return data.map((m: any) => ({ id: String(m.id) }));
  }
}
