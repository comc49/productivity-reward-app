import { defineConfig } from 'vitest/config';

/**
 * Plain vitest — deliberately NOT wxt/testing.
 *
 * Most modules under test (scraper, token, sanitize) are pure: they take a
 * Document / plain objects and touch no chrome.* APIs.
 *
 * `api.ts` is the exception. It imports config.ts, which reads the WXT_* build
 * vars at module load and throws if they're missing — good fail-fast behavior
 * in a real build, but it means the import alone needs values. They're supplied
 * here rather than softening config.ts, which should keep failing loudly when a
 * real build forgets them. Vitest exposes `env` on import.meta.env too.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.spec.ts'],
    env: {
      WXT_API_URL: 'http://localhost:3000',
      WXT_WEB_APP_ORIGINS: 'http://localhost:4200',
    },
  },
});
