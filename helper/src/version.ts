declare const __LOCALWHO_VERSION__: string | undefined;

/** Injected by the esbuild bundle; source runs (tests) report a dev version. */
export const VERSION: string =
  typeof __LOCALWHO_VERSION__ === 'string' ? __LOCALWHO_VERSION__ : '0.0.0-dev';
