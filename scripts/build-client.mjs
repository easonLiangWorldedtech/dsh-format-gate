// Bundle the browser half into lib/client.js after tsc emits the types.
// Baseline modules (React, Cordis) stay external: the Web shell seeds them in its module table.
import { build } from 'esbuild'

await build({
  entryPoints: ['src/client.ts'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  sourcemap: false,
  external: ['react', 'react/jsx-runtime', 'react-dom', '@deepseek-ai/cordis'],
  logLevel: 'info',
})
