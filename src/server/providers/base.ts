import type { Finding, ProviderProfile, ModelProfile } from '../../shared/types.js';

export interface ImagePayload {
  buffer: Buffer;
  mimeType: string;
  width: number;
  height: number;
}

export interface ProviderRequest {
  prompt: string;
  images: ImagePayload[];
  model: string;
  maxOutputTokens: number;
  parameters?: Record<string, unknown>;
  imageDetail?: 'low' | 'high' | 'auto';
  systemPrompt?: string;
  signal?: AbortSignal;
}

export interface ProviderResponse {
  text: string;
  usage?: { inputTokens?: number; outputTokens?: number };
  rawStatus: number;
  durationMs: number;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly providerMessage?: string,
    public readonly retryable = false
  ) {
    super(message);
  }
}

export interface VisionTestResult {
  credentials: { ok: boolean; detail?: string };
  endpoint: { ok: boolean; detail?: string };
  text: { ok: boolean; detail?: string };
  vision: { ok: boolean; detail?: string };
  modelAcceptsImages: boolean;
}

/** Adapter interface. Each new provider protocol implements this. */
export interface ProviderAdapter {
  readonly protocol: string;
  /** Submit a prompt with images and return plain text. */
  chat(profile: ProviderProfile, apiKey: string, req: ProviderRequest): Promise<ProviderResponse>;
  /** Optional: list available models for discovery. */
  listModels?(profile: ProviderProfile, apiKey: string): Promise<{ id: string; vision?: boolean }[]>;
}

export function maskPath(u: URL): string {
  // keep path but redact any query params which might carry keys
  return u.pathname + (u.search ? '?[redacted]' : '');
}
