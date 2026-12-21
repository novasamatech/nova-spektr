#!/usr/bin/env node
/**
 * Runs the release system tests end to end:
 *
 * 1. Starts a renderer dev server on its own port (strict: fails if the port is
 *    taken),
 * 2. Waits until it answers,
 * 3. Runs Playwright with playwright.release.config.ts against it,
 * 4. Builds the HTML report from the results,
 * 5. Stops the server.
 *
 * Usage: node scripts/release-tests/run.mjs [--port 3100] [--output
 * release-test-results] [--tag @release-2.13] [-- <playwright args>]
 *
 * Playwright binaries and Vite are started from node_modules/.bin directly, so
 * the run does not go through `pnpm` (and its dependency check) in a worktree.
 */
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import https from 'node:https';
import { resolve } from 'node:path';

import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const passthroughIndex = args.indexOf('--');
const ownArgs = passthroughIndex === -1 ? args : args.slice(0, passthroughIndex);
const playwrightArgs = passthroughIndex === -1 ? [] : args.slice(passthroughIndex + 1);

const readOption = (name, fallback) => {
  const index = ownArgs.indexOf(`--${name}`);

  return index === -1 ? fallback : ownArgs[index + 1];
};

const port = Number(readOption('port', '3100'));
const output = resolve(readOption('output', 'release-test-results'));
const tag = readOption('tag', '@release-2.13');
const baseUrl = `https://localhost:${port}`;
const bin = (name) => resolve('node_modules/.bin', name);
// Kept between runs of one checkout (a warm cache starts in seconds), never shared with another.
const viteCache = resolve('.release-tests-cache', 'vite-renderer');

const SERVER_START_TIMEOUT_MS = 5 * 60_000;

const waitForServer = (deadline) =>
  new Promise((resolvePromise, rejectPromise) => {
    const probe = () => {
      if (Date.now() > deadline) {
        rejectPromise(new Error(`Dev server did not answer on ${baseUrl}`));

        return;
      }
      const request = https.get(baseUrl, { rejectUnauthorized: false }, (response) => {
        response.resume();
        resolvePromise();
      });
      request.setTimeout(2000, () => request.destroy());
      request.on('error', () => setTimeout(probe, 500));
    };
    probe();
  });

const run = (command, commandArgs, env) =>
  new Promise((resolvePromise) => {
    const child = spawn(command, commandArgs, { stdio: 'inherit', env: { ...process.env, ...env } });
    child.on('exit', (code) => resolvePromise(code ?? 1));
  });

rmSync(output, { recursive: true, force: true });

// The browser build has to match the installed Playwright version; a no-op when it is there.
const installCode = await run(bin('playwright'), ['install', 'chromium'], {});
if (installCode !== 0) {
  console.error('Could not install the Playwright browser');
  process.exit(installCode);
}

const server = spawn(
  bin('vite'),
  [
    '--mode',
    'development',
    '-c',
    'scripts/release-tests/vite.release.config.ts',
    '--port',
    String(port),
    '--strictPort',
  ],
  {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      CHAINS_FILE: 'chains_dev',
      TOKENS_FILE: 'tokens_dev',
      LOGGER: 'false',
      RELEASE_TESTS_VITE_CACHE: viteCache,
    },
    detached: true,
  },
);
// Vite logs this when it re-bundles dependencies it discovered while serving a page;
// the open page is then reloaded. Tests start only after the server has been quiet.
let lastReoptimizeAt = Date.now();
const trackReoptimize = (chunk) => {
  if (/optimized dependencies changed|new dependencies optimized|optimizing dependencies/i.test(String(chunk))) {
    lastReoptimizeAt = Date.now();
  }
};
server.stdout.on('data', trackReoptimize);
server.stderr.on('data', trackReoptimize);
server.stdout.on('data', (chunk) => process.stdout.write(`[vite] ${chunk}`));
server.stderr.on('data', (chunk) => process.stderr.write(`[vite] ${chunk}`));

let serverExited = false;
server.on('exit', (code) => {
  serverExited = true;
  if (code) {
    console.error(`Dev server exited with code ${code}`);
  }
});

const stopServer = () => {
  if (!serverExited) {
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {
      // already gone
    }
  }
};
process.on('SIGINT', () => {
  stopServer();
  process.exit(130);
});

const QUIET_PERIOD_MS = 30_000;
const ONBOARDING_LABEL = 'Add your wallet';

/**
 * Opens the app until it renders the onboarding page and Vite has stopped
 * re-bundling for QUIET_PERIOD_MS, so the first test does not run into a
 * cold-cache reload.
 */
const prewarm = async (deadline) => {
  const browser = await chromium.launch({ args: ['--ignore-certificate-errors'] });
  try {
    const page = await browser.newPage({ ignoreHTTPSErrors: true });
    for (;;) {
      if (Date.now() > deadline) {
        throw new Error('Dev server did not settle before the warm-up deadline');
      }
      try {
        await page.goto(`${baseUrl}/#/onboarding`, { timeout: 120_000 });
        await page.getByText(ONBOARDING_LABEL).waitFor({ timeout: 180_000 });
      } catch {
        continue;
      }
      const quietFor = Date.now() - lastReoptimizeAt;
      if (quietFor >= QUIET_PERIOD_MS) {
        return;
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, QUIET_PERIOD_MS - quietFor));
    }
  } finally {
    await browser.close();
  }
};

let exitCode = 1;
try {
  await waitForServer(Date.now() + SERVER_START_TIMEOUT_MS);
  if (serverExited) {
    throw new Error(`Dev server on port ${port} exited (port taken?)`);
  }

  console.log('Warming up the dev server…');
  await prewarm(Date.now() + 15 * 60_000);
  console.log('Dev server settled.');

  exitCode = await run(bin('playwright'), ['test', '-c', 'playwright.release.config.ts', ...playwrightArgs], {
    SYSTEM_TESTS_BASE_URL: baseUrl,
    RELEASE_TESTS_OUTPUT: output,
    RELEASE_TESTS_TAG: tag,
    CHAINS_FILE: 'chains_dev',
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
} finally {
  stopServer();
}

await run(process.execPath, [resolve('scripts/release-tests/report.mjs'), '--input', output], {});

console.log(`\nReport: ${resolve(output, 'report', 'index.html')}`);
process.exit(exitCode);
