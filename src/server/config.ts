import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dataDir, ensureDir } from './paths.js';
import type { Settings, ProviderProfile, ModelProfile } from '../shared/types.js';
import { DEFAULT_SETTINGS } from '../shared/types.js';

/** Atomic JSON file store for non-secret configuration. */

interface StoreShape {
  version: number;
  settings: Settings;
  providers: ProviderProfile[];
  models: ModelProfile[];
  /** Random secret used to authenticate loopback IPC from the MCP process. */
  ipcSecret: string;
}

const STORE_VERSION = 1;

export class ConfigStore {
  private file: string;
  private data: StoreShape;

  constructor() {
    ensureDir(dataDir());
    this.file = path.join(dataDir(), 'config.json');
    this.data = this.load();
  }

  private load(): StoreShape {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreShape>;
      return {
        version: STORE_VERSION,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}),
          retention: { ...DEFAULT_SETTINGS.retention, ...(parsed.settings?.retention ?? {}) },
          privacy: { providerConsent: { ...(parsed.settings?.privacy?.providerConsent ?? {}) } },
          image: { ...DEFAULT_SETTINGS.image, ...(parsed.settings?.image ?? {}) },
          concurrency: { ...DEFAULT_SETTINGS.concurrency, ...(parsed.settings?.concurrency ?? {}) },
          capture: { ...DEFAULT_SETTINGS.capture, ...(parsed.settings?.capture ?? {}) },
          logging: { ...DEFAULT_SETTINGS.logging, ...(parsed.settings?.logging ?? {}) },
        },
        providers: parsed.providers ?? [],
        models: parsed.models ?? [],
        ipcSecret: parsed.ipcSecret || crypto.randomBytes(32).toString('hex'),
      };
    } catch {
      // Corrupt or missing: back up whatever existed and start fresh.
      try { if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.corrupt-' + Date.now()); } catch {}
      return { version: STORE_VERSION, settings: DEFAULT_SETTINGS, providers: [], models: [], ipcSecret: crypto.randomBytes(32).toString('hex') };
    }
  }

  private save(): void {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  get settings(): Settings { return this.data.settings; }
  get ipcSecret(): string { return this.data.ipcSecret; }

  updateSettings(patch: Partial<Settings>): Settings {
    this.data.settings = { ...this.data.settings, ...patch };
    this.save();
    return this.data.settings;
  }

  setConsent(providerId: string, value: boolean): void {
    this.data.settings.privacy.providerConsent[providerId] = value;
    this.save();
  }

  // Providers
  listProviders(): ProviderProfile[] { return this.data.providers; }
  getProvider(id: string): ProviderProfile | undefined { return this.data.providers.find(p => p.id === id); }
  saveProvider(p: ProviderProfile): ProviderProfile {
    const i = this.data.providers.findIndex(x => x.id === p.id);
    if (i >= 0) this.data.providers[i] = p; else this.data.providers.push(p);
    this.save();
    return p;
  }
  deleteProvider(id: string): boolean {
    const before = this.data.providers.length;
    this.data.providers = this.data.providers.filter(p => p.id !== id);
    this.data.models = this.data.models.filter(m => m.providerId !== id);
    this.save();
    return this.data.providers.length !== before;
  }

  // Models
  listModels(): ModelProfile[] { return this.data.models; }
  getModel(id: string): ModelProfile | undefined { return this.data.models.find(m => m.id === id); }
  saveModel(m: ModelProfile): ModelProfile {
    const i = this.data.models.findIndex(x => x.id === m.id);
    if (i >= 0) this.data.models[i] = m; else this.data.models.push(m);
    this.save();
    return m;
  }
  deleteModel(id: string): boolean {
    const before = this.data.models.length;
    this.data.models = this.data.models.filter(m => m.id !== id);
    this.save();
    return this.data.models.length !== before;
  }
  /** Export only non-secret config. Credentials never live here. */
  exportNonSecret(): StoreShape {
    return { ...this.data, ipcSecret: '' };
  }
}
