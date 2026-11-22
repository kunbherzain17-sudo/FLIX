import fs from 'fs';
import { defineConfig, devices } from '@playwright/test';

const candidateShells = [
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell'
];
const localHeadlessShell = candidateShells.find((p) => fs.existsSync(p));

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'on-first-retry',
    headless: true,
    launchOptions: localHeadlessShell
      ? { executablePath: localHeadlessShell }
      : undefined,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:4173',
    env: { PORT: '4173' },
    reuseExistingServer: true,
    timeout: 30000,
  },
});
