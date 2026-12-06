/**
 * Render the README previews and gate them against the committed copies.
 *
 * `--check` (default) renders and fails when a committed document differs; `--update` rewrites
 * the documents and, when a Chromium browser is present, their PNG screenshots.
 */

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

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

const BINARIES = [
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
]

function browser() {
  return BINARIES.find((candidate) => existsSync(candidate))
}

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
  const executable = browser()
  if (executable === undefined) {
    console.warn('no Chromium browser found; HTML documents updated without screenshots')
  } else {
    const { spawnSync } = await import('node:child_process')
    for (const name of Object.keys(rendered)) {
      const png = join(assets, name + '.png')
      const result = spawnSync(executable, [
        '--headless=new', '--disable-gpu', '--hide-scrollbars',
        '--window-size=' + (name.startsWith('preview-card') ? '700,158' : '1040,1750'),
        '--force-device-scale-factor=2',
        '--screenshot=' + png,
        pathToFileURL(join(assets, name + '.html')).href,
      ], { stdio: 'inherit' })
      if (result.status !== 0) console.warn('screenshot failed for ' + name)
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
