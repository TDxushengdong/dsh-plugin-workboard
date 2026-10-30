import type { UserConfig } from 'tsdown'

const PLUGIN_ID = '@dsh-external/dsh-plugin-workboard'

/**
 * The client output must be a CJS bundle wrapped in ModuleLoader.load.
 * Only react / react/jsx-runtime / react-dom come from the web runtime; everything else is bundled.
 */
const clientBundle: UserConfig = {
  entry: { client: 'src/client/index.tsx' },
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  dts: false,
  sourcemap: true,
  clean: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
  },
  deps: {
    neverBundle: ['react', 'react/jsx-runtime', 'react-dom'],
    alwaysBundle: (id: string) => !['react', 'react/jsx-runtime', 'react-dom'].includes(id),
  },
  outputOptions: {
    entryFileNames: 'client.js',
    banner: 'window.__ModuleLoader__.load({ id: ' + JSON.stringify(PLUGIN_ID) + ', factory: (require) => {',
    footer: 'return module.exports; } });',
    intro: 'var module = { exports: {} }; var exports = module.exports;',
    codeSplitting: false,
  },
}

export default [clientBundle] satisfies UserConfig[]
