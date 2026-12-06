/**
 * Capture the real format_gate card from a running DSH GUI.
 *
 * Usage: `node scripts/preview-live.mjs --url <gui-url> [--out docs/assets/preview-card-live.png]
 * [--selector "[data-format-gate-card]"] [--scale 2] [--padding 14] [--timeout 30000]`.
 * The URL must be a page that already shows a card; the script fails with a clear message otherwise.
 */

import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { captureElement, findBrowser } from './live-capture.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf('--' + name)
  return index >= 0 && index + 1 < args.length ? args[index + 1] : fallback
}
const url = option('url', process.env.DSH_GUI_URL)
const selector = option('selector', '[data-format-gate-card]')
const scale = Number(option('scale', '2'))
const padding = Number(option('padding', '14'))
const timeout = Number(option('timeout', '30000'))
const out = resolve(root, option('out', 'docs/assets/preview-card-live.png'))

if (url === undefined) {
  console.error('preview:live needs --url <gui-url> (the page that shows a format_gate card), or DSH_GUI_URL.')
  process.exit(1)
}
if (findBrowser() === undefined) {
  console.error('preview:live needs Chrome or Edge installed.')
  process.exit(1)
}

try {
  const captured = await captureElement(url, { out, selector, scale, padding, timeout })
  console.log('captured ' + captured.path + ' (' + captured.width + 'x' + captured.height + ' at ' + scale + 'x)')
} catch (error) {
  console.error('preview:live failed: ' + (error instanceof Error ? error.message : String(error)))
  process.exitCode = 1
}
