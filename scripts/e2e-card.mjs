/**
 * End-to-end check: run the real gate tool over fixture files, render the real card component with
 * the produced presentation metadata, and capture it in a browser.
 *
 * `node scripts/e2e-card.mjs` writes `tmp/e2e/card-{light,dark}.png` and asserts the rendered card
 * carries the rule id and counts the tool reported.
 */

import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const lib = (name) => import(pathToFileURL(join(root, 'lib', name)).href)

const { createRuntime } = await lib('runtime.js')
const { resolveConfig } = await lib('config.js')
const { buildCardMeta, buildGateTool } = await lib('gate-tool.js')

const workspace = mkdtempSync(join(tmpdir(), 'dsh-format-gate-e2e-'))
const outDir = join(root, 'tmp', 'e2e')
mkdirSync(outDir, { recursive: true })

try {
  writeFileSync(join(workspace, 'broken.ts'), 'export const data = { a: 1 b: 2 }\n')
  writeFileSync(join(workspace, 'notes.md'), '# Notes\n\nsome line with trailing spaces   \n')

  const context = { on: () => () => undefined, get: () => undefined }
  const runtime = createRuntime(context, resolveConfig({}))
  const tool = buildGateTool(runtime)
  const report = await tool.execute(
    { paths: [join(workspace, 'broken.ts'), join(workspace, 'notes.md')], format: false },
    {
      callId: 'e2e-1',
      rootCallId: 'e2e-1',
      name: 'format_gate',
      arguments: {},
      signal: new AbortController().signal,
      token: Symbol('e2e'),
    },
  )

  if (report.ok !== false) throw new Error('the fixture should fail the gate')
  const ruleIds = JSON.stringify(report.files?.flatMap((file) => (file.findings ?? []).map((finding) => finding.rule)) ?? [])
  if (!ruleIds.includes('js-parse')) throw new Error('expected a js-parse finding, saw ' + ruleIds)
  if (!ruleIds.includes('md-trailing-whitespace')) throw new Error('expected an md-trailing-whitespace finding, saw ' + ruleIds)

  // Load the shipped browser bundle through the client-module hook it expects.
  const require = createRequire(import.meta.url)
  let factory
  globalThis.window = { __ModuleLoader__: { load: (spec) => { factory = spec.factory } } }
  await lib('client.js')
  if (factory === undefined) throw new Error('the client bundle did not register through __ModuleLoader__')
  const client = factory(require)
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const tokens = JSON.parse(readFileSync(join(root, 'scripts', 'dsh-tokens.json'), 'utf8')).tokens
  const resolveToken = (name, depth = 0) => {
    const entry = tokens[name]
    if (entry === undefined || depth > 6) return undefined
    const raw = entry.dark ?? entry.light
    if (raw === null) return undefined
    return raw.replace(/var\((--[a-z0-9-]+)(?:,\s*([^)]*))?\)/g, (_match, dependency, fallback) => resolveToken(dependency, depth + 1) ?? fallback ?? 'initial')
  }
  const themeCss = (theme) => {
    const selected = theme === 'dark' ? 'dark' : 'light'
    const entries = Object.keys(tokens).sort().flatMap((name) => {
      const entry = tokens[name]
      const raw = selected === 'dark' ? entry.dark ?? entry.light : entry.light ?? entry.dark
      if (raw === null) return []
      const value = resolveToken(name)
      return value === undefined ? [] : [name + ':' + value + ';']
    })
    return '.preview-' + theme + '{' + entries.join('') + '}'
  }

  const BINARIES = [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ]
  const binary = BINARIES.find((candidate) => existsSync(candidate))

  const meta = buildCardMeta(report)

  for (const theme of ['light', 'dark']) {
    const markup = renderToStaticMarkup(React.createElement(client.FormatGateCard, { phase: 'result', block: { phase: 'result', meta } }))
    const html = '<!doctype html><html><head><meta charset="utf-8"><style>' + themeCss(theme) +
      'body{margin:0}.preview-' + theme + '{padding:14px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111)}' +
      '.frame{max-width:640px}</style></head><body><div class="preview-' + theme + '"><div class="frame">' + markup + '</div></div></body></html>'
    if (!markup.includes('js-parse')) throw new Error('the card did not render the rule id')
    if (!markup.includes('1 error(s)') || !markup.includes('1 warning(s)')) throw new Error('the card did not render the aggregate counts')
    const page = join(outDir, 'card-' + theme + '.html')
    writeFileSync(page, html)
    if (binary !== undefined) {
      const png = join(outDir, 'card-' + theme + '.png')
      const shot = spawnSync(binary, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=2', '--window-size=700,180', '--screenshot=' + png, pathToFileURL(page).href], { stdio: 'ignore' })
      if (shot.status !== 0 || !existsSync(png)) throw new Error('browser capture failed for ' + theme)
      console.log('e2e card (' + theme + '): ' + png)
    }
  }
  if (binary === undefined) console.log('e2e card: no browser found, rendered HTML only')
} finally {
  rmSync(workspace, { recursive: true, force: true })
}
