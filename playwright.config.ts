import { defineConfig } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-e2e-'));

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90000,
  use: { baseURL: 'http://127.0.0.1:4199', screenshot: 'only-on-failure' },
  webServer: {
    command: 'node dist/server/index.js',
    env: { ...process.env, PORT: '4199', VISIONBRIDGE_DATA_DIR: testDataDir },
    url: 'http://127.0.0.1:4199/api/health',
    reuseExistingServer: false,
    timeout: 60000,
  },
});
