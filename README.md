# VisionBridge

Cross-platform **AI vision workbench + OpenCode MCP server**: send screenshots to any OpenAI-compatible, Anthropic, or Gemini vision model, get structured UI findings, and let your OpenCode coding agent call the same vision tools over MCP — monitored live in a `http://127.0.0.1:4173` control panel.

## Quick start (Linux)

```bash
npm install
npm run browsers:install   # Playwright Chromium (for web page capture)
npm run build
./scripts/start.sh          # starts backend + opens http://127.0.0.1:4173
```

## Quick start (Windows)

```powershell
npm install
npm run browsers:install
npm run build
.\scripts\start.ps1
```

Requirements: Node.js 20+ (LTS) on PATH (`node`, `npm`). Verified on Node 22.22 / Linux x64.

## Common commands

| Command | Purpose |
|---|---|
| `./scripts/start.sh` / `.\scripts\start.ps1` | Build (if needed), start, open browser, clean shutdown |
| `npm run dev` | Dev mode (backend + Vite hot reload on :5173) |
| `npm run build` | Production frontend + backend build |
| `npm start` | Run built server |
| `npm test` | Vitest unit + integration suite |
| `npm run test:e2e` | Playwright end-to-end tests |
| `npm run browsers:install` | Install Playwright Chromium |
| `npm run doctor` | Environment diagnostics |
| `npm run install:opencode` | Register the MCP server with OpenCode |
| `npm run uninstall:opencode` | Remove the OpenCode registration |

## Configure a provider and vision model

1. Open **Providers & Models** → **Add provider** (presets include NVIDIA NIM, Moonshot/Kimi, Z.ai/GLM, OpenRouter, OpenAI, LM Studio, Ollama-compatible, Anthropic, Gemini).
2. Paste your API key into the provider's password field and **Save key**. Keys go straight into an encrypted vault (`credentials.vault.json`, AES-256-GCM, scrypt-derived key). They are never returned to the browser; only a masked form is shown.
3. **Add model profile** with the exact model ID (e.g. `moonshotai/kimi-k3`, `nvidia/nemotron-…`, `glm-4.6v`, or `mock-vision-1` from local servers).
4. Click **Test vision**. VisionBridge runs three real checks: credentials/endpoint (text completion), then a **true image test** that sends an actual PNG and requires a visual answer. A passed text test never counts as vision capability.
5. In **Settings**, enable *Allow screenshots to be sent to `<provider>`* — explicit consent is required before any image leaves your machine.

## Review a screenshot

**Vision Lab** → drop/paste/select screenshots → pick a review mode and model → **Run review**. Findings come back as structured JSON (title, severity, category, evidence, recommendation) with Markdown/JSON export. **Live Flow** shows the real pipeline steps as they happen.

## Capture a website

**Browser Capture** → URL + viewport preset (desktop/tablet/mobile or custom) → capture. Private-network URLs (`localhost`, `127.0.0.1`, `192.168.*`, cloud metadata IPs) are blocked unless the host is trusted in Settings or private networks are enabled.

## Connect OpenCode (MCP)

```bash
npm run build
npm run install:opencode   # shows the proposed change, makes a timestamped backup
# restart opencode, then:
opencode -p "Use the capture_and_review tool on http://localhost:3000 and summarize the findings"
```

Tools exposed over stdio: `review_screenshot`, `compare_screenshots`, `capture_page`, `capture_and_review`. The MCP process works when the dashboard is closed; when the dashboard is running it also reports events into Live Flow.

## Screenshot privacy

By default nothing is retained: uploaded/captured screenshots are processed in memory and discarded. Enable retention in **Settings** if you want kept copies (stored under `<data dir>/screenshots`, see `npm run doctor` for the path). Review reports (text-only findings) are retained separately and can be deleted individually or in bulk from **Review History**.

## Data locations

- Linux: `~/.config/visionbridge` (`config.json`, `credentials.vault.json`, `events/`, `reports/`, `screenshots/`)
- Windows: `%APPDATA%\VisionBridge`
- Override: `VISIONBRIDGE_DATA_DIR`

## Docs

- `docs/PLAN.md` — scope, milestones, status
- `docs/ARCHITECTURE.md` — components, provider adapters, MCP, storage
- `docs/THREAT-MODEL.md` — security/privacy model and mitigations
- `docs/PROVIDERS.md` — provider protocols, presets, adding adapters
- `docs/TESTING.md` — test commands, coverage, real-provider test policy
