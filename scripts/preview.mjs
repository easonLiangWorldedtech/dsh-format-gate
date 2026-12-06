/**
 * Render the README previews and gate them against the committed copies.
 *
 * `--check` (default) renders and fails when a committed document differs; `--update` rewrites
 * the documents and, when a Chromium browser is present, captures each card with even padding.
 */

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { captureElement, findBrowser } from './live-capture.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const assets = join(root, 'docs', 'assets')
const temporary = join(root, 'tmp', 'preview.mjs')
const update = process.argv.includes('--update')

await build({
  entryPoints: [join(root, 'scripts', 'preview-source.ts')],
  outfile: temporary,
  bundle: true,
  format: 'esm',
  platform: 'node',
  logLevel: 'warning',
  packages: 'external',
})

const { renderPreview } = await import(pathToFileURL(temporary).href)
const rendered = renderPreview()
mkdirSync(assets, { recursive: true })

let failed = false
for (const [name, html] of Object.entries(rendered)) {
  const target = join(assets, name + '.html')
  if (update) {
    writeFileSync(target, html)
    console.log('updated ' + target)
    continue
  }
  if (!existsSync(target)) {
    console.error('missing ' + target + '; run npm run preview:update')
    failed = true
    continue
  }
  if (readFileSync(target, 'utf8') !== html) {
    console.error('stale ' + target + '; run npm run preview:update and review the diff')
    failed = true
  }
}

if (update) {
  if (findBrowser() === undefined) {
    console.warn('no Chromium browser found; HTML documents updated without screenshots')
  } else {
    for (const name of Object.keys(rendered)) {
      const png = join(assets, name + '.png')
      const captured = await captureElement(pathToFileURL(join(assets, name + '.html')).href, { out: png, padding: 14, scale: 2, selector: '.frame' })
      console.log('captured ' + captured.path + ' (' + captured.width + 'x' + captured.height + ' at 2x)')
    }
  }
}

for (const name of Object.keys(rendered)) {
  const png = join(assets, name + '.png')
  if (!existsSync(png)) {
    console.error('missing ' + png + '; run npm run preview:update')
    failed = true
  }
}

if (failed) process.exitCode = 1
