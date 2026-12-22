import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

import { type UserConfig, type UserConfigFn, searchForWorkspaceRoot } from 'vite';

import rendererConfig from '../../vite.config.renderer';

/**
 * The renderer dev config adjusted for a checkout whose node_modules is a link
 * to another checkout (a git worktree):
 *
 * - The dependency cache moves to `RELEASE_TESTS_VITE_CACHE`, because the default
 *   one (node_modules/.cache/vite-renderer) is shared with every dev server
 *   started through that link and parallel servers would overwrite each other's
 *   optimized deps;
 * - The real node_modules directory is allowed to be served, so files Vite
 *   resolves through the link (e.g. the wasm of the Polkadot Vault QR encoder)
 *   are not refused.
 */
const config: UserConfigFn = async (environment) => {
  const base: UserConfig = await rendererConfig(environment);
  const cacheDir = process.env.RELEASE_TESTS_VITE_CACHE ?? base.cacheDir;
  const nodeModules = realpathSync(resolve('node_modules'));

  return {
    ...base,
    cacheDir,
    server: {
      ...base.server,
      fs: {
        ...base.server?.fs,
        allow: [...(base.server?.fs?.allow ?? [searchForWorkspaceRoot(process.cwd())]), nodeModules],
      },
    },
  };
};

export default config;
