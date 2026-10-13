# VisionBridge — Plan & Status

## Goal
One local-first tool that (1) captures or accepts screenshots, (2) reviews them with any configured vision model, (3) compares models, (4) exposes the same capabilities to OpenCode over MCP, and (5) monitors every workflow live on a localhost dashboard.

## Architecture decisions (from Phase 0 research)
- **Runtime:** Node.js 22 LTS (installed), TypeScript strict, ES modules.
- **Backend:** Cross-platform Express server bound to `127.0.0.1` only, with Host/Origin validation and a per-session CSRF token.
- **Frontend:** Vite + vanilla TypeScript SPA (hash routing; no framework needed, keeps the bundle at ~32 KB gzipped ~10 KB).
- **Providers:** adapter interface (`chat`, optional `listModels`) with OpenAI-compatible, Anthropic, and Gemini adapters; presets are convenience defaults only.
- **Credentials:** AES-256-GCM vault keyed by a scrypt random key stored with 0600 perms in the data dir, or key material from `VISIONBRIDGE_VAULT_KEY`. Never in `config.json`, logs, or exports.
- **Images:** `sharp` (prebuilt binaries for Linux/Windows), validation + dimension cap.
- **Capture:** Playwright Chromium (`npm run browsers:install`), SSRF-guarded.
- **MCP:** official `@modelcontextprotocol/sdk`, stdio transport, separate entry point `dist/mcp/index.js`; event reporting to the dashboard over loopback IPC with shared secret; works standalone when dashboard is down.
- **Events:** in-process event bus + JSONL per-run spool + SSE to the SPA; bounded retention.
- **OpenCode config:** installed version 0.0.55 uses `opencode.jsonc` with `mcp.servers.<name> = { type: 'local', command: [...] }`; the installer preserves all other keys and makes timestamped backups.

## Milestone status
| Phase | Status |
|---|---|
| 0 Inspect & plan | Done |
| 1 Foundation (config, credentials, security, shell, tests) | Done |
| 2 Provider adapters + vision verification | Done (mock-verified) |
| 3 Vision Lab | Done (e2e-verified) |
| 4 Capture + model comparison | Done (capture verified; comparison logic unit+route tested) |
| 5 MCP integration | Done (stdio handshake + tool list + error-path call verified; installer round-trip verified on isolated config) |
| 6 Cross-platform hardening | Linux done; Windows scripts written (not executable-tested on Windows) |
| 7 Production QA | Done: 40 unit/integration + 2 e2e green |

## Known limitations
- Real-provider tests: NVIDIA NIM vision verified end-to-end. Moonshot/GLM/OpenRouter/Anthropic/Gemini presets are documented compatibilities, not verified.
- OS-native keyring (Windows Credential Manager / Secret Service) is NOT used; the encrypted vault is the built-in store.
- Windows launcher script is provided but untested on Windows.
- Live Flow renders a linear stage list (compare runs show a shared "models" stage + compare.summary event rather than graphical parallel lanes).
- Cost estimation is intentionally omitted (no trustworthy live pricing source).
