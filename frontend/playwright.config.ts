import { defineConfig } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const frontend = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(frontend);
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  use: {
    baseURL: process.env.LUMOS_QA_URL || 'http://127.0.0.1:8765',
    browserName: 'chromium',
    channel: 'msedge',
    headless: true,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `"${path.join(root, '.venv', 'Scripts', 'python.exe')}" -m lumos.launcher --no-browser`,
    cwd: root,
    url: (process.env.LUMOS_QA_URL || 'http://127.0.0.1:8765') + '/api/v1/health',
    reuseExistingServer: true,
    env: { LUMOS_DATA_DIR: path.join(root, '.local', 'qa', 'browser-data') },
    timeout: 30000,
  },
  reporter: [['list']],
});
