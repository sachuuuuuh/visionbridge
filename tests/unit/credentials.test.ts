import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dir: string;

describe('CredentialStore', () => {
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-creds-'));
    process.env.VISIONBRIDGE_DATA_DIR = dir;
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.VISIONBRIDGE_DATA_DIR;
  });

  it('stores and retrieves secrets, and persists them as ciphertext', async () => {
    const { CredentialStore } = await import('../../src/server/credentials.js');
    const store = new CredentialStore();
    store.setApiKey('prov-1', 'sk-test-abcdef');
    expect(store.getApiKey('prov-1')).toBe('sk-test-abcdef');
    expect(store.hasKey('prov-1')).toBe(true);
    const raw = fs.readFileSync(path.join(dir, 'credentials.vault.json'), 'utf8');
    expect(raw).not.toContain('sk-test-abcdef');
  });

  it('masks and deletes keys', async () => {
    const { CredentialStore } = await import('../../src/server/credentials.js');
    const store = new CredentialStore();
    store.setApiKey('prov-1', 'sk-test-abcdef');
    expect(store.masked('prov-1')).toContain('sk-');
    expect(store.masked('prov-1')).not.toBe('sk-test-abcdef');
    store.deleteApiKey('prov-1');
    expect(store.hasKey('prov-1')).toBe(false);
  });
});
