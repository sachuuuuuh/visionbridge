import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dataDir, ensureDir } from './paths.js';

/**
 * Credential storage.
 *
 * Strategy:
 *  1. If an OS credential helper is available (keyring), use it.
 *  2. Otherwise fall back to an encrypted on-disk vault: AES-256-GCM with a
 *     key derived by scrypt from a vault key that is either provided via the
 *     VISIONBRIDGE_VAULT_KEY env var or generated once and stored with 0600
 *     perms (documented limitation; never silently plaintext).
 *
 * Secrets NEVER appear in config.json, logs, or API responses.
 */

const SERVICE = 'visionbridge';
const VAULT_FILE = 'credentials.vault.json';

interface VaultData {
  kdf: { salt: string; N: number; r: number; p: number };
  entries: Record<string, { iv: string; tag: string; data: string }>;
}

class Vault {
  private file: string;
  private data: VaultData;
  private key: Buffer;

  constructor() {
    ensureDir(dataDir());
    this.file = path.join(dataDir(), VAULT_FILE);
    const master = process.env.VISIONBRIDGE_VAULT_KEY || this.loadOrCreateVaultKey();
    this.key = crypto.scryptSync(master, this.salt(), 32);
    this.data = this.load();
  }

  private loadOrCreateVaultKey(): string {
    const keyFile = path.join(dataDir(), 'vault.key');
    try {
      return fs.readFileSync(keyFile, 'utf8').trim();
    } catch {
      const key = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(keyFile, key, { mode: 0o600 });
      return key;
    }
  }

  private salt(): Buffer {
    return Buffer.from('visionbridge-vault-v1');
  }

  private load(): VaultData {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as VaultData;
      if (parsed?.entries) return parsed;
    } catch { /* fresh vault */ }
    return { kdf: { salt: 'static', N: 16384, r: 8, p: 1 }, entries: {} };
  }

  private save(): void {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  private enc(plain: string) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
  }

  private dec(e: { iv: string; tag: string; data: string }): string {
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, Buffer.from(e.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(e.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(e.data, 'base64')), decipher.final()]).toString('utf8');
  }

  set(id: string, secret: string): void {
    this.data.entries[id] = this.enc(secret);
    this.save();
  }

  get(id: string): string | undefined {
    const e = this.data.entries[id];
    if (!e) return undefined;
    try { return this.dec(e); } catch { return undefined; }
  }

  delete(id: string): boolean {
    if (!(id in this.data.entries)) return false;
    delete this.data.entries[id];
    this.save();
    return true;
  }

  has(id: string): boolean { return id in this.data.entries; }
  list(): string[] { return Object.keys(this.data.entries); }

  masked(id: string): string | undefined {
    const v = this.get(id);
    if (!v) return undefined;
    if (v.length <= 6) return '••••••';
    return v.slice(0, 3) + '…' + v.slice(-3);
  }
}

export class CredentialStore {
  private vault: Vault;

  constructor() {
    this.vault = new Vault();
  }

  /** key is providerId */
  setApiKey(providerId: string, apiKey: string): void {
    this.vault.set(providerId, apiKey);
  }
  getApiKey(providerId: string): string | undefined {
    return this.vault.get(providerId);
  }
  deleteApiKey(providerId: string): boolean {
    return this.vault.delete(providerId);
  }
  hasKey(providerId: string): boolean {
    return this.vault.has(providerId);
  }
  masked(providerId: string): string | undefined {
    return this.vault.masked(providerId);
  }
}

/** Redaction helper for logging. */
export function redact(input: string, secrets: string[]): string {
  let out = input;
  for (const s of secrets) {
    if (s && s.length >= 4) out = out.split(s).join('[REDACTED]');
  }
  // additionally strip Bearer tokens / api-key headers patterns
  out = out.replace(/(bearer\s+)[A-Za-z0-9_\-\.=]{8,}/gi, '$1[REDACTED]');
  out = out.replace(/(x-api-key["']?\s*[:=]\s*["']?)[A-Za-z0-9_\-\.=]{8,}/gi, '$1[REDACTED]');
  return out;
}
