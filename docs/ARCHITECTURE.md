# Architecture

```
client/ (Vite + vanilla TS SPA, hash-routed)
  └── src/pages/*  · dashboard, providers, lab, compare, capture, flow, runs, history, opencode, settings
src/server/ (Express, loopback only)
  ├── index.ts       bootstrap, host/origin/CSRF middleware, static client serving, port selection
  ├── config.ts      atomic JSON config (providers, models, settings, IPC secret) — NO secrets
  ├── credentials.ts AES-256-GCM + scrypt vault for API keys
  ├── security.ts    host/origin checks, SSRF-safe URL validation, path confinement
  ├── events.ts      run registry + event bus + JSONL spool + SSE fan-out
  ├── images.ts      sharp-based validation/normalization (png/jpeg/webp, max dimension, max bytes)
  ├── providers/     adapter interface + openai-compatible, anthropic, gemini
  ├── review.ts      review engine: mode prompts, JSON-normalization of findings, honest raw fallback
  ├── capture.ts     Playwright capture (viewport presets, wait strategy, console errors)
  ├── history.ts     retained review reports with pruning
  └── routes.ts      REST API
src/mcp/ (standalone stdio process)
  ├── index.ts       McpServer over StdioServerTransport (logs → stderr only)
  └── tools.ts       review_screenshot · compare_screenshots · capture_page · capture_and_review
src/cli/             doctor.ts, opencode-install.ts
tests/               vitest (unit + mock-provider integration) · playwright e2e
```

## Data flow (visual review)
upload/capture → image validation → consent check → provider adapter (image as data-URL/base64) → text response → JSON parse & finding normalization → report persistence (if retention on) → run/stage events to Bus → SSE → Live Flow/Runs pages.

## Provider adapters
`ProviderAdapter.chat(profile, apiKey, request)` maps protocols:
- **openai-compatible**: `POST {base}/chat/completions`, `Authorization: Bearer`, `messages[].content` array with `{type:"image_url", image_url:{url:"data:image/png;base64,..."}}`. Covers NVIDIA NIM, Moonshot/Kimi, Z.ai/GLM, OpenRouter, OpenAI, LM Studio, Ollama /v1, vLLM. Discovery via `GET /models` when offered.
- **anthropic**: `POST /v1/messages`, `x-api-key` header, image blocks `{type:"image", source:{type:"base64"}}`.
- **gemini**: `POST /v1beta/models/{model}:generateContent?key=…`, images as `inline_data`.

Capability states per model: `unknown | supported(vision test passed) | unsupported`. Vision test sends a real generated PNG and requires a non-NO_IMAGE visual answer; text success is never conflated with image capability.

## MCP ↔ dashboard coupling
The MCP stdio server is independent. For observability it POSTs events to `http://127.0.0.1:<port>/api/ipc/mcp-event` with a shared secret from config; if the dashboard is absent the calls silently no-op. Tool correctness never depends on the dashboard.

## Storage layout (`$VISIONBRIDGE_DATA_DIR`, default `~/.config/visionbridge` / `%APPDATA%\VisionBridge`)
```
config.json              non-secret settings, providers, model profiles
config.json.corrupt-*    automatic backup if parsing fails
credentials.vault.json   AES-256-GCM encrypted API keys
vault.key                scrypt master key (0600)
events/<runId>.jsonl     bounded per-run event spool
reports/<reportId>.json  retained findings (optional)
screenshots/             retained captures (optional; off by default)
server.json              running dashboard port/pid for MCP IPC
```
