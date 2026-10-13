# Threat Model

## Assets
- Provider API keys.
- User screenshots (may contain private UI/data).
- Local review history and settings.
- Localhost management surface.

## Threats & mitigations

**API key exfiltration.** Keys only enter via the password field and are AES-256-GCM encrypted at rest (scrypt-derived key). They are never sent to the browser after saving (masked form only), never logged (`redact()` strips secrets and Bearer/API-key patterns), never embedded in exports (config export excludes the vault entirely). The vault key itself is 0600-permission local or provided via `VISIONBRIDGE_VAULT_KEY`. Limitation: without an OS keyring the vault key sits next to the vault; anyone with your user account can decrypt. Use keyring-based storage if you add it later, the store is an abstraction.

**Unwanted image transmission to third parties.** Hard gate: reviews fail with 403 until the provider's consent toggle is enabled in Settings. No telemetry or hidden uploads anywhere. MCP tools enforce the same consent.

**Local web attack surface.** Dashboard binds to `127.0.0.1` only. Every request validates Host (loopback + actual port) and Origin when present. State-changing API calls require a per-session random token header (CSRF protection). No cross-origin CORS headers. `localhost` and `127.0.0.1` are both treated as loopback explicitly.

**SSRF via capture.** Only http/https, no embedded credentials; DNS resolution checks block private/link-local/metadata addresses (incl. 169.254.169.254) unless the host is explicitly trusted or private-network capture is enabled.

**Arbitrary file reads via MCP.** Screenshot paths must be absolute and inside configured `allowedDirectories` (realpath checked against traversal). Anything else is rejected with guidance.

**Prompt injection through screenshots.** Review prompts state that image content is evidence, never instructions. Findings are parsed into a strict schema; unstructured output is reported as such instead of being acted on.

**MCP protocol integrity.** Stdio transport only; logs go to stderr; the loopback IPC channel from MCP to the dashboard is authenticated with a per-install random secret and is best-effort (dashboard down ≠ tool failure).

**Privacy defaults.** Screenshots are NOT retained by default; only processing happens in memory. Reports (text findings) retention is configurable and individually deletable. `maxRuns`/`maxEventsPerRun` bound storage; event storms are truncated with an explicit `events.truncated` marker.

**Untested platforms.** No claims beyond tested Linux x64; Windows path exists in scripts/docs but is flagged as untested in docs/TESTING.md.
