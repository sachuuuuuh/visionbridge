# Providers

Adapters implement one interface (`chat`, optional `listModels`). The UI offers presets — presets only fill in the base URL/protocol; vision support must still be verified with **Test vision**.

| Preset | Protocol | Base URL | Notes |
|---|---|---|---|
| NVIDIA NIM | openai-compatible | `https://integrate.api.nvidia.com/v1` | Vision models (e.g. Nemotron VLMs) accept `image_url`. Verify per model. |
| Moonshot / Kimi | openai-compatible | `https://api.moonshot.ai/v1` | Vision models: `moonshot-v1-*-vision-preview`. |
| Z.ai / GLM | openai-compatible | `https://api.z.ai/api/paas/v4` | GLM-4V family accepts images. |
| OpenRouter | openai-compatible | `https://openrouter.ai/api/v1` | Aggregator; vision depends on selected model. |
| OpenAI | openai-compatible | `https://api.openai.com/v1` | GPT-4o-family models accept `image_url`. |
| LM Studio | openai-compatible | `http://127.0.0.1:1234/v1` | Local; key often optional. |
| Ollama | openai-compatible | `http://127.0.0.1:11434/v1` | Needs a vision model (llava, llama3.2-vision, …). |
| Anthropic | anthropic | `https://api.anthropic.com` | Native Messages API; base64 image blocks; `x-api-key`. |
| Gemini | gemini | `https://generativelanguage.googleapis.com` | Native generateContent; `inline_data`; key in query string. |

Custom endpoints work with any OpenAI-compatible server.

## Model capability states
- `unknown` — never tested (or last known state from a provider catalogue).
- `supported` — **vision test passed**: we actually sent an image and the model produced a visual answer.
- `unsupported` — a test proved the model rejects/ignores images (e.g. answered NO_IMAGE, or chat failed with an image-specific error).
Meta text like "vision in the name" is never used as proof; successful text calls are never presented as vision support.

## Test vision
Three independent checks: credentials/endpoint (auth + tiny completion), text generation, image comprehension. The image test sends a generated PNG and requires a visual description; `NO_IMAGE` replies, empty completions, and HTTP errors all fail the vision check with the provider's real error surfaced.

## Adding a new adapter
1. Create `src/server/providers/<name>.ts` implementing `ProviderAdapter` (`base.ts`): build the provider's real request format, auth scheme, response parsing, and error mapping (`ProviderError` with status + provider message).
2. Register it in `src/server/adapters.ts` (`getAdapter`, `PROVIDER_PRESETS`).
3. Add mock-server integration tests in `tests/integration/` verifying the exact wire format (see `mockProvider.ts`).
