/**
 * Defaults and command-line parsing shared by the release test scripts
 * (`run.mjs`, `report.mjs`) and `playwright.release.config.ts`.
 */

/** Tag of the system tests that make up the current release checklist. */
export const DEFAULT_RELEASE_TAG = '@release-2.13';

/** Folder a run writes its results, artifacts and report to. */
export const DEFAULT_OUTPUT = 'release-test-results';

/** Port of the run's own dev server; the everyday one stays on 3000. */
export const DEFAULT_PORT = 3100;

/** Value after `--<name>`, or `fallback` when the option is absent. */
export const readOption = (args, name, fallback) => {
  const index = args.indexOf(`--${name}`);

  return index === -1 ? fallback : args[index + 1];
};

/** Every value of a repeatable option (`--input a --input b`). */
export const readOptions = (args, name) =>
  args.flatMap((value, index) => (value === `--${name}` && args[index + 1] ? [args[index + 1]] : []));

// Playwright and Vite colour their output when they think they write to a terminal.
// eslint-disable-next-line no-control-regex
const ANSI_COLOUR = /\x1b\[[0-9;]*m/g;

export const stripAnsi = (value) => String(value ?? '').replace(ANSI_COLOUR, '');
