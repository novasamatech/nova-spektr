import { resolve } from 'node:path';

import { defineConfig, devices } from '@playwright/test';

import { renderer } from './config/index.js';
import { DEFAULT_OUTPUT, DEFAULT_RELEASE_TAG } from './scripts/release-tests/cli.mjs';

/**
 * Release check run: the system tests tagged with the release tag, a screenshot
 * after every test plus the ones a test takes itself (`captureEvidence`), and a
 * JSON result file that `scripts/release-tests/report.mjs` turns into an HTML
 * report.
 *
 * Normally started through `scripts/release-tests/run.mjs`, which brings up its
 * own dev server and passes its address in `SYSTEM_TESTS_BASE_URL`. The global
 * setup warms that server up before the first test (`tests/system/warmup.ts`).
 */
const outputRoot = resolve(process.env.RELEASE_TESTS_OUTPUT ?? DEFAULT_OUTPUT);
const releaseTag = process.env.RELEASE_TESTS_TAG ?? DEFAULT_RELEASE_TAG;

export default defineConfig({
  testDir: './tests/system',
  grep: new RegExp(releaseTag),
  fullyParallel: false,
  workers: Number(process.env.RELEASE_TESTS_WORKERS ?? 1),
  retries: 0,
  forbidOnly: true,
  outputDir: resolve(outputRoot, 'artifacts'),
  reporter: [
    ['list'],
    ['json', { outputFile: resolve(outputRoot, 'results.json') }],
    ['html', { outputFolder: resolve(outputRoot, 'playwright-html'), open: 'never' }],
  ],
  use: {
    baseURL: process.env.SYSTEM_TESTS_BASE_URL ?? renderer.server.origin,
    ignoreHTTPSErrors: true,
    // Column-based tables hide columns below desktop widths.
    viewport: { width: 1600, height: 900 },
    screenshot: 'on',
    // A trace of these pages can outgrow what the reporter can serialise; enable on demand.
    trace: process.env.RELEASE_TESTS_TRACE === 'on' ? 'retain-on-failure' : 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1600, height: 900 },
        launchOptions: {
          args: [
            '--ignore-certificate-errors',
            '--ignore-certificate-errors-spki-list',
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
          ],
        },
      },
    },
  ],
  timeout: 180_000,
  globalSetup: './tests/system/warmup.ts',
});
