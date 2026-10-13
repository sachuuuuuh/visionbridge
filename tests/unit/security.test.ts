import { describe, it, expect } from 'vitest';
import { validHostHeader, validOrigin, resolveAllowedPath, validateCaptureUrl, validateProviderUrl } from '../../src/server/security.js';
import { redact } from '../../src/server/credentials.js';
import path from 'node:path';

describe('host/origin validation', () => {
  it('accepts loopback host with allowed port', () => {
    expect(validHostHeader('127.0.0.1:4173', [4173])).toBe(true);
    expect(validHostHeader('localhost:4173', [4173])).toBe(true);
  });
  it('rejects wrong port, foreign hosts, and missing host', () => {
    expect(validHostHeader('127.0.0.1:9999', [4173])).toBe(false);
    expect(validHostHeader('evil.example.com', [4173])).toBe(false);
    expect(validHostHeader(undefined, [4173])).toBe(false);
  });
  it('validates origins when present, allows absent origin', () => {
    expect(validOrigin('http://127.0.0.1:4173', [4173])).toBe(true);
    expect(validOrigin('https://attacker.tld', [4173])).toBe(false);
    expect(validOrigin(undefined, [4173])).toBe(true);
  });
});

describe('path confinement', () => {
  it('rejects relative paths', () => {
    expect(resolveAllowedPath('etc/passwd', ['/tmp/opencode']).ok).toBe(false);
  });
  it('rejects paths outside allowed dirs', () => {
    expect(resolveAllowedPath('/etc/passwd', ['/tmp/opencode']).ok).toBe(false);
  });
  it('accepts paths inside allowed dirs', () => {
    const p = path.join('/tmp/opencode', 'shot.png');
    const res = resolveAllowedPath(p, ['/tmp/opencode']);
    expect(res.ok).toBe(true);
  });
  it('blocks traversal with ..', () => {
    const p = '/tmp/opencode/../secret/x.png';
    const res = resolveAllowedPath(p, ['/tmp/opencode']);
    expect(res.ok).toBe(false);
  });
});

describe('capture URL validation (SSRF guard)', () => {
  const trusted = ['localhost', '127.0.0.1', '::1'];
  it('rejects non-http schemes', async () => {
    expect((await validateCaptureUrl('file:///etc/passwd', { trustedHosts: trusted, allowPrivateNetworks: false })).ok).toBe(false);
  });
  it('rejects credentials in URL', async () => {
    expect((await validateCaptureUrl('http://user:pass@example.com', { trustedHosts: trusted, allowPrivateNetworks: false })).ok).toBe(false);
  });
  it('blocks private IPs unless trusted or opted in', async () => {
    expect((await validateCaptureUrl('http://192.168.1.10/', { trustedHosts: trusted, allowPrivateNetworks: false })).ok).toBe(false);
    expect((await validateCaptureUrl('http://192.168.1.10/', { trustedHosts: trusted, allowPrivateNetworks: true })).ok).toBe(true);
    expect((await validateCaptureUrl('http://localhost:3000/', { trustedHosts: trusted, allowPrivateNetworks: false })).ok).toBe(true);
  });
  it('rejects metadata address 169.254.169.254 by default', async () => {
    expect((await validateCaptureUrl('http://169.254.169.254/latest/meta-data', { trustedHosts: trusted, allowPrivateNetworks: false })).ok).toBe(false);
  });
});

describe('provider URL validation', () => {
  it('requires http(s) and no embedded credentials', () => {
    expect(validateProviderUrl('ftp://x').ok).toBe(false);
    expect(validateProviderUrl('http://u:p@x').ok).toBe(false);
    expect(validateProviderUrl('https://integrate.api.nvidia.com/v1').ok).toBe(true);
    expect(validateProviderUrl('http://127.0.0.1:1234/v1').ok).toBe(true);
  });
});

describe('redaction', () => {
  it('redacts known secrets and bearer tokens', () => {
    expect(redact('failed with key sk-secret-12345 in header', ['sk-secret-12345'])).not.toContain('sk-secret-12345');
    expect(redact('Authorization: Bearer abcdef123456789', [])).not.toContain('abcdef123456789');
  });
});
