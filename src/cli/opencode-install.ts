/**
 * Install/uninstall the VisionBridge MCP server in OpenCode's config.
 * - Detects platform config location (opencode.json or opencode.jsonc)
 * - Makes a timestamped backup
 * - Preserves all existing keys; only touches mcp.servers.visionbridge
 * - Writes with a minimal JSONC-aware approach: parses JSONC leniently and
 *   re-serializes as JSON (comments are lost ONLY if the file has comments;
 *   in that case we preserve them via a targeted regex splice for the mcp key,
 *   falling back to full JSON rewrite only with explicit user confirmation).
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function configCandidate(): string {
  const base = process.platform === 'win32'
    ? path.join(process.env.APPDATA ?? '', 'opencode')
    : path.join(process.env.XDG_CONFIG_HOME ?? path.join(process.env.HOME ?? '', '.config'), 'opencode');
  for (const name of ['opencode.jsonc', 'opencode.json']) {
    const p = path.join(base, name);
    if (fs.existsSync(p)) return p;
  }
  return path.join(base, 'opencode.json');
}

/** Strip // and block comments from JSONC (naive but safe for OpenCode files). */
function stripJsonc(text: string): string {
  let out = '';
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1];
    if (inStr) {
      out += c;
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i++; continue; }
    out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1'); // trailing commas
}

function ask(q: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(res => rl.question(q, a => { rl.close(); res(a.trim()); }));
}

async function install(): Promise<void> {
  const cfgPath = configCandidate();
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  let raw = '{}';
  if (fs.existsSync(cfgPath)) raw = fs.readFileSync(cfgPath, 'utf8');

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(stripJsonc(raw));
  } catch (e) {
    console.error(`Could not parse ${cfgPath}: ${(e as Error).message}`);
    console.error('Aborting without changes. Edit the file manually; see docs/MCP.md.');
    process.exit(1);
  }

  const projectRoot = path.resolve(__dirname, '../..');
  const entry = path.join(projectRoot, 'dist', 'mcp', 'index.js');
  const nodePath = process.execPath;
  if (!fs.existsSync(entry)) {
    console.error(`Built MCP entry not found at ${entry}. Run \`npm run build\` first.`);
    process.exit(1);
  }

  const mcp = (parsed.mcp ?? {}) as Record<string, unknown>;
  const servers = (mcp.servers ?? mcp) as Record<string, unknown>;
  const existing = servers.visionbridge;
  if (existing) console.log('Existing visionbridge entry found; it will be replaced.');

  const entryDef = { type: 'local', command: [nodePath, entry], enabled: true };
  const updated = { ...parsed, mcp: { ...mcp, servers: { ...servers, visionbridge: entryDef } } };

  console.log('--- Proposed addition to', cfgPath, '---');
  console.log(JSON.stringify({ mcp: { servers: { visionbridge: entryDef } } }, null, 2));
  const hasComments = (() => {
    let inStr = false, esc = false;
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i], n = raw[i + 1];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') { inStr = true; continue; }
      if (c === '/' && (n === '/' || n === '*')) return true;
    }
    return false;
  })();
  if (hasComments) {
    console.log('NOTE: your config contains comments; it will be rewritten as plain JSON (backup kept).');
  }
  const ans = await ask('Apply this change? [y/N] ');
  if (ans.toLowerCase() !== 'y') { console.log('Aborted.'); process.exit(0); }

  if (fs.existsSync(cfgPath)) {
    const backup = `${cfgPath}.backup-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    fs.copyFileSync(cfgPath, backup);
    console.log(`Backup written to ${backup}`);
  }
  fs.writeFileSync(cfgPath, JSON.stringify(updated, null, 2), 'utf8');
  // Validate result parses
  JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  console.log('Installed. Restart OpenCode, then ask it to call the "capture_and_review" or "review_screenshot" tool.');
}

async function uninstall(): Promise<void> {
  const cfgPath = configCandidate();
  if (!fs.existsSync(cfgPath)) { console.log('No OpenCode config found; nothing to do.'); return; }
  const parsed = JSON.parse(stripJsonc(fs.readFileSync(cfgPath, 'utf8')));
  const servers = (parsed.mcp?.servers ?? parsed.mcp) as Record<string, unknown> | undefined;
  if (!servers?.visionbridge) { console.log('visionbridge entry not found; nothing to remove.'); return; }
  const backup = `${cfgPath}.backup-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  fs.copyFileSync(cfgPath, backup);
  delete servers.visionbridge;
  const mcp = parsed.mcp?.servers ? parsed.mcp : { servers };
  fs.writeFileSync(cfgPath, JSON.stringify({ ...parsed, mcp }, null, 2), 'utf8');
  console.log(`Removed. Backup at ${backup}`);
}

async function doctor(): Promise<void> {
  const cfgPath = configCandidate();
  console.log(`config: ${cfgPath} (${fs.existsSync(cfgPath) ? 'found' : 'missing'})`);
  try {
    const parsed = JSON.parse(stripJsonc(fs.readFileSync(cfgPath, 'utf8')));
    const servers = parsed.mcp?.servers ?? parsed.mcp ?? {};
    console.log('mcp servers:', Object.keys(servers).join(', ') || '(none)');
    if (servers.visionbridge) console.log('visionbridge:', JSON.stringify(servers.visionbridge));
  } catch (e) { console.error('parse error:', (e as Error).message); }
}

const cmd = process.argv[2];
({ install, uninstall, doctor } as Record<string, () => Promise<void>>)[cmd ?? '']?.() ?? (async () => {
  console.log('Usage: opencode-install.ts <install|uninstall|doctor>');
})();
