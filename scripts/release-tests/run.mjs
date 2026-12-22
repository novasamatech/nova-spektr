#!/usr/bin/env node
/**
 * Runs the release system tests end to end:
 *
 * 1. Refuses to start when something already answers on the port, so the tests
 *    never run against another checkout's server,
 * 2. Starts a renderer dev server on that port and waits until it reports the
 *    address it listens on,
 * 3. Runs Playwright with playwright.release.config.ts against it (its global
 *    setup warms the server up, see tests/system/warmup.ts),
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
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { resolve } from 'node:path';

import { DEFAULT_OUTPUT, DEFAULT_PORT, DEFAULT_RELEASE_TAG, readOption, stripAnsi } from './cli.mjs';

const CHAINS_FILE = 'chains_dev';
const TOKENS_FILE = 'tokens_dev';

/** From the start of Vite until it prints the address it listens on. */
const SERVER_START_TIMEOUT_MS = 5 * 60_000;
/**
 * Warm-up limit handed to tests/system/warmup.ts: a cold dependency cache
 * re-bundles for several minutes. `SYSTEM_TESTS_WARMUP_TIMEOUT_MS` overrides
 * it.
 */
const DEFAULT_WARMUP_TIMEOUT_MS = 15 * 60_000;
/** A loopback connection either opens or is refused at once. */
const PORT_PROBE_TIMEOUT_MS = 1_000;
// `localhost` is ::1 or 127.0.0.1 depending on the system and the client.
const LOOPBACK_HOSTS = ['127.0.0.1', '::1'];
// Vite logs these when it re-bundles dependencies it discovered while serving a page.
const REOPTIMIZE_LOG = /optimized dependencies changed|new dependencies optimized|optimizing dependencies/i;
const LISTEN_LOG = /Local:\s+(\S+)/;

const args = process.argv.slice(2);
const passthroughIndex = args.indexOf('--');
const ownArgs = passthroughIndex === -1 ? args : args.slice(0, passthroughIndex);
const playwrightArgs = passthroughIndex === -1 ? [] : args.slice(passthroughIndex + 1);

const port = Number(readOption(ownArgs, 'port', String(DEFAULT_PORT)));
const output = resolve(readOption(ownArgs, 'output', DEFAULT_OUTPUT));
const tag = readOption(ownArgs, 'tag', DEFAULT_RELEASE_TAG);
const baseUrl = `https://localhost:${port}`;
const bin = (name) => resolve('node_modules/.bin', name);
// Kept between runs of one checkout (a warm cache starts in seconds), never shared with another.
const cacheRoot = resolve('.release-tests-cache');
const viteCache = resolve(cacheRoot, 'vite-renderer');
// When the server last re-bundled; the warm-up waits until it has been quiet for a while.
const activityFile = resolve(cacheRoot, `vite-activity-${port}`);

/**
 * Whether something accepts connections on `host:port`. A connection is tried
 * rather than a listen, because on macOS a listen on 127.0.0.1 succeeds while
 * another process holds the same port on 0.0.0.0.
 */
const isAnswering = (host) =>
  new Promise((resolvePromise) => {
    const socket = net.connect({ host, port });
    const finish = (answering) => {
      socket.destroy();
      resolvePromise(answering);
    };
    socket.setTimeout(PORT_PROBE_TIMEOUT_MS, () => finish(true));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });

const run = (command, commandArgs, env) =>
  new Promise((resolvePromise) => {
    const child = spawn(command, commandArgs, { stdio: 'inherit', env: { ...process.env, ...env } });
    child.on('exit', (code) => resolvePromise(code ?? 1));
  });

const busyHosts = [];
for (const host of LOOPBACK_HOSTS) {
  if (await isAnswering(host)) busyHosts.push(host);
}
if (busyHosts.length) {
  console.error(
    `Port ${port} is already in use (${busyHosts.join(', ')}); the tests would run against that server. Stop it or pass --port <free port>.`,
  );
  process.exit(1);
}

rmSync(output, { recursive: true, force: true });

// The browser build has to match the installed Playwright version; a no-op when it is there.
const installCode = await run(bin('playwright'), ['install', 'chromium'], {});
if (installCode !== 0) {
  console.error('Could not install the Playwright browser');
  process.exit(installCode);
}

mkdirSync(cacheRoot, { recursive: true });
const markActivity = () => writeFileSync(activityFile, String(Date.now()));
markActivity();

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
      CHAINS_FILE,
      TOKENS_FILE,
      LOGGER: 'false',
      RELEASE_TESTS_VITE_CACHE: viteCache,
    },
    detached: true,
  },
);

let serverExited = false;
server.on('exit', (code) => {
  serverExited = true;
  if (code) {
    console.error(`Dev server exited with code ${code}`);
  }
});

let serverOutput = '';
const trackServerOutput = (chunk) => {
  const text = stripAnsi(chunk);
  serverOutput = (serverOutput + text).slice(-4096);
  if (REOPTIMIZE_LOG.test(text)) markActivity();
};
server.stdout.on('data', trackServerOutput);
server.stderr.on('data', trackServerOutput);
server.stdout.on('data', (chunk) => process.stdout.write(`[vite] ${chunk}`));
server.stderr.on('data', (chunk) => process.stderr.write(`[vite] ${chunk}`));

/**
 * Resolves once this process's own Vite reports that it listens on `port`; an
 * answer on the port alone could come from another server.
 */
const waitForOwnServer = () =>
  new Promise((resolvePromise, rejectPromise) => {
    const cleanUp = () => {
      clearTimeout(timer);
      server.stdout.off('data', onOutput);
      server.off('exit', onExit);
    };
    const onOutput = () => {
      const address = LISTEN_LOG.exec(serverOutput)?.[1];
      if (address && new URL(address).port === String(port)) {
        cleanUp();
        resolvePromise();
      }
    };
    const onExit = (code) => {
      cleanUp();
      rejectPromise(new Error(`Dev server exited with code ${code} before it listened on port ${port}`));
    };
    const timer = setTimeout(() => {
      cleanUp();
      rejectPromise(new Error(`Dev server did not start listening on port ${port} in time`));
    }, SERVER_START_TIMEOUT_MS);

    server.stdout.on('data', onOutput);
    server.once('exit', onExit);
    onOutput();
  });

/** Runs Playwright, stopping it at once if the dev server dies under it. */
const runPlaywright = () =>
  new Promise((resolvePromise) => {
    const child = spawn(bin('playwright'), ['test', '-c', 'playwright.release.config.ts', ...playwrightArgs], {
      stdio: 'inherit',
      env: {
        ...process.env,
        SYSTEM_TESTS_BASE_URL: baseUrl,
        SYSTEM_TESTS_DEV_SERVER_ACTIVITY_FILE: activityFile,
        SYSTEM_TESTS_WARMUP_TIMEOUT_MS: process.env.SYSTEM_TESTS_WARMUP_TIMEOUT_MS ?? String(DEFAULT_WARMUP_TIMEOUT_MS),
        RELEASE_TESTS_OUTPUT: output,
        RELEASE_TESTS_TAG: tag,
        CHAINS_FILE,
      },
    });
    const onServerExit = () => {
      console.error('Dev server exited during the run; stopping Playwright.');
      child.kill('SIGTERM');
    };
    server.once('exit', onServerExit);
    child.on('exit', (code) => {
      server.off('exit', onServerExit);
      resolvePromise(code ?? 1);
    });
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

let exitCode = 1;
try {
  await waitForOwnServer();
  exitCode = await runPlaywright();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
} finally {
  stopServer();
}

await run(process.execPath, [resolve('scripts/release-tests/report.mjs'), '--input', output], {});

console.log(`\nReport: ${resolve(output, 'report', 'index.html')}`);
process.exit(exitCode);
