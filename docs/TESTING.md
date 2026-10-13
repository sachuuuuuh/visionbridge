# Testing

## Commands
```bash
npm test            # vitest: unit + mock-provider integration (40 tests)
npm run test:e2e    # Playwright end-to-end against a real built server + mock provider
npm run build       # strict type-check of the server + production frontend build
npm run doctor      # environment diagnostics (node, playwright, config, data dir)
```

## What is covered (actually run, on Linux x64, Node 22.22.1)
- **Unit:** response parsing/normalization (JSON, embedded JSON, unstructured fallback, severity coercion), path confinement/traversal, host/origin validation, SSRF blocking (private IPs, metadata address, URL credentials), provider URL validation, secret redaction, credential vault encrypt-at-rest/masking/deletion, image validation/resizing/rejection.
- **Integration (local mock provider, real HTTP):** OpenAI-compatible request format incl. base64 image data URLs and Authorization header; HTTP error statuses; malformed/empty responses; model discovery; capability test pipeline; full review pipeline run/stage transitions; consent gating (403 without consent); session-token/CSRF protection; Host-header rejection.
- **E2E (Playwright, real browser):** dashboard load; add provider + key via UI; add model profile; mock-backed vision test shows "vision verified"; consent toggle; screenshot upload; review run end-to-end shows findings; settings page.
- **MCP:** stdio initialize + `tools/list` returns all 4 tools; `tools/call` error path verified (missing default model); OpenCode installer verified against an isolated copy of a real `opencode.jsonc` (adds `mcp.servers.visionbridge`, preserves everything, backups, uninstall restores).
- **Build:** `tsc` strict + `vite build` pass.

## Real-provider tests
**Performed with NVIDIA NIM (`nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`):**
- Credentials + endpoint: passed (HTTP 200, real text completion returned `pong`).
- Vision test: passed — the model correctly answered "the dominant color of this image is red" for a generated PNG sent as base64 data URL. (One intermediate attempt returned HTTP 503 "Worker local total request limit reached" — a transient capacity error; surfaced honestly, not treated as "unsupported". Note: transient retries were performed manually rather than by an auto-retry policy.)
- Full review via dashboard API: passed (usage: 601 input / 995 output tokens; summary correctly described a gradient screenshot; model is a reasoning model so output was unstructured text — retained in `rawText` as designed).
- MCP `review_screenshot` against the real provider: passed, and the MCP-triggered run appeared in the dashboard's run list with correct status (loopback IPC correlation).
- `capture-review` (Playwright capture of a local test site → Nemotron visual review): passed end-to-end.
- SSRF guard: `file://` rejected, untrusted private IP (192.168.x) rejected, trusted localhost accepted.
- Cancellation: a hanging provider request cancelled via the dashboard aborted and the run recorded `cancelled/failed` (integration test).
- Consent gating: 403 without per-provider consent; config export contains zero secrets.

## Bug-hunt fixes applied during QA
1. Cancel signal previously replaced the provider timeout (a cancelled call could hang forever) — now `AbortSignal.any([cancel, timeout])` in all three adapters.
2. Cancellation subscriptions accumulated on the event bus — now auto-unsubscribed at terminal status.
3. Per-run event write-streams were never closed — now closed on terminal run status (no FD leak).
4. Runs→Live Flow deep-link (`Open`) previously did nothing — Flow now reads the selected run id.
5. Pages went blank on navigation — every page with an event log kept its SSE EventSource open, and after ~6 navigations the browser's HTTP/1.1 per-origin connection pool was exhausted so subsequent fetches hung. Streams are now closed on every route change (regression e2e test added).
6. Stale session token after server restart 403'd all actions silently — client now re-fetches the token once and retries.


## Platform results
| OS | Result |
|---|---|
| Linux x64 (current machine) | All suites green; `./scripts/start.sh` works |
| Windows | Scripts written; NOT executed on Windows — unverified |
- CI: not configured in this deliverable; both suites run via the two commands above and are designed to be CI-invocable.

## MCP usage test
```
npm run build
{ printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}'; \
  printf '%s\n' '{"jsonrpc":"2.0","method":"notifications/initialized"}'; \
  printf '%s\n' '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'; sleep 1; } | node dist/mcp/index.js
```
