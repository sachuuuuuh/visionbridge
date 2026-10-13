/**
 * visionbridge doctor — environment diagnostics. Prints to stdout (CLI, not MCP).
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from '../server/paths.js';

function tryCmd(cmd: string): string | undefined {
  try { return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return undefined; }
}

async function main(): Promise<void> {
  const lines: string[] = [];
  lines.push(`VisionBridge doctor`);
  lines.push(`===================`);
  lines.push(`node: ${process.version} ${process.execPath}`);
  lines.push(`platform: ${process.platform} ${process.arch}`);
  lines.push(`data dir: ${dataDir()} ${fs.existsSync(dataDir()) ? '(exists)' : '(will be created)'}`);
  const opencode = process.platform === 'win32' ? tryCmd('where.exe opencode') : tryCmd('which opencode');
  lines.push(`opencode: ${opencode ?? 'NOT FOUND in PATH'}`);
  if (process.platform === 'win32') {
    lines.push(`powershell: ${tryCmd('powershell -NoProfile -Command "$PSVersionTable.PSVersion.ToString()"') ?? 'unknown'}`);
  }
  try {
    const { chromium } = await import('playwright');
    const p = chromium.executablePath();
    lines.push(`playwright chromium: ${fs.existsSync(p) ? `installed at ${p}` : `NOT INSTALLED (run: npm run browsers:install)`}`);
  } catch {
    lines.push(`playwright: package not installed (run: npm install)`);
  }
  const cfgFile = path.join(dataDir(), 'config.json');
  const vaultFile = path.join(dataDir(), 'credentials.vault.json');
  lines.push(`config.json: ${fs.existsSync(cfgFile) ? 'present' : 'not yet created'}`);
  lines.push(`credentials vault: ${fs.existsSync(vaultFile) ? 'present' : 'not yet created'}`);
  const ocCfg = process.platform === 'win32'
    ? path.join(process.env.APPDATA ?? '', 'opencode', 'opencode.jsonc')
    : path.join(process.env.XDG_CONFIG_HOME ?? path.join(process.env.HOME ?? '', '.config'), 'opencode', 'opencode.jsonc');
  lines.push(`opencode config: ${fs.existsSync(ocCfg) ? ocCfg : 'not found (will be created on install)'}`);
  console.log(lines.join('\n'));
}

main().catch(e => { console.error(e); process.exit(1); });
