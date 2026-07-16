import { defineConfig } from 'vitest/config';

/**
 * Plain vitest — deliberately NOT wxt/testing.
 *
 * The modules under test (scraper, token, sanitize) are pure: they take a
 * Document / plain objects and touch no chrome.* APIs and no import.meta.env.
 * That keeps the test setup free of extension-runtime scaffolding.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
  },
});
