import { type UserConfigFn } from 'vite';

import rendererConfig from '../../vite.config.renderer';

/**
 * The renderer dev config with its dependency cache moved to
 * `RELEASE_TESTS_VITE_CACHE`. In a worktree whose node_modules is a link to
 * another checkout, the default cache (node_modules/.cache/vite-renderer) is
 * shared with every other dev server started through that link; parallel
 * servers would overwrite each other's optimized deps.
 */
const config: UserConfigFn = async (environment) => {
  const base = await rendererConfig(environment);
  const cacheDir = process.env.RELEASE_TESTS_VITE_CACHE;

  return cacheDir ? { ...base, cacheDir } : base;
};

export default config;
