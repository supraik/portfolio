import { defineConfig, devices } from '@playwright/test';

/**
 * E2E tests run against the real built Worker (`wrangler dev`: static assets,
 * API routes, local D1). Run `npm run build` first (npm run test:all does it).
 */
export const E2E_OPTOUT_TOKEN = 'e2e-optout-token-0123456789'; // matches tests/e2e/e2e.env
export const E2E_DASHBOARD_PASSWORD = 'e2e-dashboard-password'; // matches DASHBOARD_PASSWORD_HASH in tests/e2e/e2e.env

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  workers: 4,
  reporter: 'list',
  timeout: 45_000,
  use: { baseURL: 'http://localhost:4321', channel: 'chrome' },
  webServer: {
    // Fresh, isolated local D1 for every run; test-only env from tests/e2e/e2e.env.
    command: [
      'node scripts/e2e-reset.mjs',
      '&& npx wrangler d1 migrations apply portfolio-analytics --local --persist-to .wrangler/e2e-state',
      '&& npx wrangler dev --port 4321 --log-level warn --persist-to .wrangler/e2e-state --env-file tests/e2e/e2e.env',
    ].join(' '),
    url: 'http://localhost:4321',
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'mobile', use: { ...devices['Pixel 5'], channel: 'chrome' } },
  ],
});
