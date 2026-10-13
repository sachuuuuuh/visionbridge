import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

/** Platform-aware data directory. Override with VISIONBRIDGE_DATA_DIR. */
export function dataDir(): string {
  if (process.env.VISIONBRIDGE_DATA_DIR) return process.env.VISIONBRIDGE_DATA_DIR;
  if (process.platform === 'win32') {
    const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(base, 'VisionBridge');
  }
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'visionbridge');
}

export function ensureDir(p: string): void {
  fs.mkdirSync(p, { recursive: true });
}

export function subdir(name: string): string {
  const p = path.join(dataDir(), name);
  ensureDir(p);
  return p;
}
