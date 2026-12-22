# System Tests

This document provides instructions on how to run system tests for the Nova Spektr project. You can run these tests
either directly on your machine or inside a Docker container.

## Running without docker

Follow these steps to run the system tests without Docker:

1. Install the project dependencies:

```bash
pnpm install
```

2. Install the required browsers:

```bash
pnpm run pretest:system
```

3. Start the application:

```bash
pnpm run start:renderer
```

4. Run the system tests:

```bash
pnpm run test:system
```

The global setup first opens the app once and waits for the onboarding page, so a cold dev server (re-bundling
dependencies after a lockfile change) is warm before any test starts. Set `SYSTEM_TESTS_WARMUP_TIMEOUT_MS` to override
the default limit (`DEFAULT_WARMUP_TIMEOUT_MS` in `tests/system/warmup.ts`).

5. To view the test results, use:

```bash
pnpm exec playwright show-report
```

You can also run the tests in UI mode or test generation mode:

- For UI mode:

```bash
pnpm test:system:ui-mod
```

- For test generation mode:

```bash
pnpm test:system-generator
```

## Release run

Each release has a set of system tests that check the changes it ships, one or more cases per pull request. They run
against a dev server of their own and produce an HTML report with screenshots that goes with the release.

```bash
pnpm test:system:release [--port 3100] [--output release-test-results] [--tag @release-2.13] [-- <playwright args>]
```

- `--port`: the port of the dev server the run starts (default `3100`). The run stops at once if anything already
  answers on that port, so it never tests someone else's server.
- `--output`: where the results and the report go (default `release-test-results`).
- `--tag`: the release tag to run (default `@release-2.13`; the default lives in `scripts/release-tests/cli.mjs`).
- Everything after `--` goes to Playwright as is, e.g. `-- --grep R213-B0` or `-- --list`.

The script starts Vite on the chosen port, waits until that server prints its own address, warms it up in the Playwright
global setup (`tests/system/warmup.ts`: the onboarding screen must render and the server must stop re-optimising
dependencies), runs the cases tagged with the release tag, and builds the report.

Environment variables:

| Variable                         | Meaning                                             |
| -------------------------------- | --------------------------------------------------- |
| `RELEASE_TESTS_WORKERS`          | Playwright workers (default `1`).                   |
| `RELEASE_TESTS_TRACE`            | `on` keeps a Playwright trace for failed cases.     |
| `SYSTEM_TESTS_WARMUP_TIMEOUT_MS` | How long the warm-up may take (default 15 minutes). |

`RELEASE_TESTS_OUTPUT`, `RELEASE_TESTS_TAG` and `SYSTEM_TESTS_BASE_URL` (for Playwright) and `RELEASE_TESTS_VITE_CACHE`
(for Vite, a cache of this checkout under `.release-tests-cache/`) are set by the script; set the first three yourself
only when you run `playwright test -c playwright.release.config.ts` directly against a server you started.

The report lands in `<output>/report/index.html`, with the screenshots in `<output>/report/img/`. Several runs (for
example, one per area) can be combined into one report:

```bash
node scripts/release-tests/report.mjs --input results-names --input results-operations --output release-report
```

### Adding a case

1. Put the test in `tests/system/cases/release-<version>/<area>/` and tag its `describe` with the release tag
   (`{ tag: ['@release-2.13'] }`).
2. Call `describeReleaseCase(testInfo, { id, pr, expected })` from `utils/releaseEvidence` first thing in the test.
   `expected` is what the release promises, in words a reviewer can check against the screenshots. For a case that fails
   because of a known product defect, add `defect` (e.g. `'fixed in #1234'`): the report marks the failure as a known
   defect, and the case still fails until the fix lands.
3. Call `captureEvidence(page, testInfo, caption)` at the moments the report should show.
4. Seed the app with `utils/seedApp` (`seedAndBoot` and its row builders) and use the page objects under `pages/`.

Cases are grouped by release, not by feature, because each set checks what one release changes and is read as one report
for that release. When a check should keep running after the release, move it into the regular suite.

### Network needs

- `names/*` and `operations/notifications-split-vote` need no chain: every RPC websocket is closed.
- `operations/*` (except the split vote) connect to the live Westend Asset Hub and read the funded Westend Asset Hub
  accounts in `utils/operationsLiveChain.ts` (`FUNDED_ACCOUNT_IDS`) read-only; the multi-shard case also needs the two
  Westend Asset Hub stashes in its `STAKER_ACCOUNT_IDS` to keep an active stake. It lets the app reach every dev chain
  during its first, pre-seed load (it does not pass without that) and waits for the shards' stakes before Manage stake
  offers the payee change, so it can time out when the Westend Asset Hub node is slow. Nothing is signed or submitted.
- `staking/*` connect to the live Polkadot relay chain and Polkadot Asset Hub; the reward indexers are mocked.

## Running with docker

If you prefer to run the system tests inside a Docker container, follow these steps:

1. Build and start the Docker container:

```bash
docker-compose up -d --build
```

2. Run the system tests:

```bash
pnpm run test:system
```

Future Improvements

- Implement a feature to store test reports for future reference.
- Save screenshots after each test run for visual verification.
