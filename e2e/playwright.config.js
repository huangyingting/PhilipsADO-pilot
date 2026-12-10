import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: ci,
  // A test that passes on a retry is reported as flaky in the log. Fix or quarantine it
  // rather than raising this number.
  retries: ci ? 2 : 0,
  workers: ci ? 2 : undefined,
  reporter: [
    ['list'],
    // CI reads [TC<id>] from these test names and reports them to Azure Test Plans.
    ['junit', { outputFile: 'test-results.xml' }],
    ['html', { open: 'never' }],
  ],
  use: {
    // The TaskFlow web app under test. Tests that need it are skipped without it.
    baseURL: process.env.E2E_BASE_URL || undefined,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
