import path from 'node:path';
import fs from 'node:fs';
import dns from 'node:dns/promises';
import net from 'node:net';

/** Security helpers: host/origin validation, SSRF guard, path confinement. */

export function isLoopbackHost(host: string): boolean {
  const h = (host || '').split(':')[0].replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === '::1' || h === 'localhost';
}

/** Validate Host header: only loopback hosts with the expected port list. */
export function validHostHeader(host: string | undefined, allowedPorts: number[]): boolean {
  if (!host) return false;
  const m = host.match(/^([^:\[\]]+|\[[0-9a-f:]+\])(?::(\d+))?$/i);
  if (!m) return false;
  const name = m[1].replace(/^\[|\]$/g, '');
  const port = m[2] ? parseInt(m[2], 10) : 80;
  return isLoopbackHost(name) && allowedPorts.includes(port);
}

export function validOrigin(origin: string | undefined, allowedPorts: number[]): boolean {
  // Allow missing Origin (same-origin fetches, curl) but validate when present.
  if (!origin) return true;
  try {
    const u = new URL(origin);
    const port = u.port ? parseInt(u.port, 10) : (u.protocol === 'https:' ? 443 : 80);
    return (u.protocol === 'http:' || u.protocol === 'https:') && isLoopbackHost(u.hostname) && allowedPorts.includes(port);
  } catch { return false; }
}

/** Resolve a user-supplied path and confirm it stays inside allowed directories. */
export function resolveAllowedPath(inputPath: string, allowedDirs: string[]): { ok: true; resolved: string } | { ok: false; reason: string } {
  if (!path.isAbsolute(inputPath)) return { ok: false, reason: 'Path must be absolute.' };
  const resolved = path.resolve(inputPath);
  // resolve symlinks when the file exists
  let real = resolved;
  if (fs.existsSync(resolved)) {
    try { real = fs.realpathSync(resolved); } catch { /* fall back */ }
  }
  for (const dir of allowedDirs) {
    const d = path.resolve(dir);
    if (real === d || real.startsWith(d + path.sep)) return { ok: true, resolved: real };
  }
  return { ok: false, reason: `Path is outside the allowed directories. Add the containing directory in Settings.` };
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    return l === '::1' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80');
  }
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => Number.isNaN(n))) return true;
  return (
    parts[0] === 10 ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168) ||
    parts[0] === 127 ||
    (parts[0] === 169 && parts[1] === 254) || // link-local / cloud metadata
    parts[0] === 0
  );
}

/**
 * Validate a URL intended for browser capture.
 * Blocks non-http(s), credentials in URL, and private/link-local addresses
 * unless the host is on the trusted list or private networks are enabled.
 */
export async function validateCaptureUrl(
  raw: string,
  opts: { trustedHosts: string[]; allowPrivateNetworks: boolean }
): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch { return { ok: false, reason: 'Invalid URL.' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: `Scheme ${url.protocol} is not allowed. Only http/https.` };
  }
  if (url.username || url.password) return { ok: false, reason: 'Credentials in URLs are not allowed.' };
  const host = url.hostname.toLowerCase();
  if (opts.trustedHosts.includes(host)) return { ok: true, url };
  if (net.isIP(host)) {
    if (isPrivateUpUnsafe(host) && !opts.allowPrivateNetworks) {
      return { ok: false, reason: `Private address ${host} blocked. Add it to trusted hosts or enable private networks.` };
    }
    return { ok: true, url };
  }
  try {
    const addrs = await dns.lookup(host, { all: true });
    for (const a of addrs) {
      if (isPrivateIp(a.address) && !opts.allowPrivateNetworks) {
        return { ok: false, reason: `${host} resolves to private address ${a.address}. Trusted hosts or private-network opt-in required.` };
      }
    }
  } catch (e) {
    return { ok: false, reason: `DNS lookup failed for ${host}: ${(e as Error).message}` };
  }
  return { ok: true, url };
}

function isPrivateUpUnsafe(ip: string): boolean {
  return isPrivateIp(ip);
}

/**
 * Validate a provider base URL. Provider URLs only need syntactic validity and
 * http/https; private-network providers (LM Studio/Ollama/vLLM) are explicitly
 * allowed because the user configures them deliberately.
 */
export function validateProviderUrl(raw: string): { ok: true; url: URL } | { ok: false; reason: string } {
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, reason: 'Invalid URL.' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: 'Provider URL must be http or https.' };
  }
  if (url.username || url.password) return { ok: false, reason: 'Do not embed credentials in the provider URL.' };
  return { ok: true, url };
}
