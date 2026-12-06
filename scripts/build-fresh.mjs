/**
 * Build freshness gate: `lib/` must be newer than every source file it was built from.
 *
 * The Web shell serves `lib/client.js` from disk, so a stale build silently shows an old UI.
 */

import { readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const outputs = ['lib/client.js', 'lib/index.js']
const newest = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const path = join(directory, entry.name)
  if (entry.isDirectory()) return newest(path)
  return entry.name.endsWith('.ts') ? [statSync(path).mtimeMs] : []
})
const sourceTimes = [join(root, 'src'), join(root, 'scripts', 'build-client.mjs')].flatMap((path) =>
  statSync(path).isDirectory() ? newest(path) : [statSync(path).mtimeMs],
)
const sourceNewest = Math.max(...sourceTimes)
const stale = outputs.filter((output) => {
  try {
    return statSync(join(root, output)).mtimeMs < sourceNewest
  } catch {
    return true
  }
})
if (stale.length > 0) {
  console.error('stale build: ' + stale.join(', ') + '; run npm run build')
  process.exitCode = 1
} else {
  console.log('build freshness: lib/ is newer than src/')
}
