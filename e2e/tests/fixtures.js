import { test as base, expect } from '@playwright/test';

/**
 * Use this `test` in every test of the TaskFlow app. It skips the test, with the reason in
 * the report, when E2E_BASE_URL isn't set, so a run without an environment says so instead
 * of failing on navigation. It runs before any browser starts.
 */
export const test = base.extend({
  requireApp: [
    async ({ baseURL }, use, testInfo) => {
      testInfo.skip(!baseURL, 'Set E2E_BASE_URL to the TaskFlow web app to run this test.');
      await use();
    },
    { auto: true },
  ],
});

export { expect };
