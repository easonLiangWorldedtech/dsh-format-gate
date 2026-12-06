/**
 * End-to-end check: run the real gate tool over fixture files, render the real card component with
 * the produced presentation metadata, and capture it in a browser.
 *
 * `node scripts/e2e-card.mjs` writes `tmp/e2e/card-{light,dark}.png` and asserts the rendered card
 * carries the rule id and counts the tool reported.
 */

import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { captureElement, findBrowser } from './live-capture.mjs'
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
  writeFileSync(join(workspace, 'clean.ts'), 'export const clean = { a: 1, b: 2 }\n')

  const context = { on: () => () => undefined, get: () => undefined }
  const runtime = createRuntime(context, resolveConfig({}))
  const tool = buildGateTool(runtime)
  const report = await tool.execute(
    { paths: [join(workspace, 'broken.ts'), join(workspace, 'notes.md'), join(workspace, 'clean.ts')], format: false },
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
  const resolveToken = (name, theme, depth = 0) => {
    const entry = tokens[name]
    if (entry === undefined || depth > 6) return undefined
    const raw = theme === 'dark' ? entry.dark ?? entry.light : entry.light ?? entry.dark
    if (raw === null) return undefined
    return raw.replace(/var\((--[a-z0-9-]+)(?:,\s*([^)]*))?\)/g, (_match, dependency, fallback) => resolveToken(dependency, theme, depth + 1) ?? fallback ?? 'initial')
  }
  const themeCss = (theme) => {
    const entries = Object.keys(tokens).sort().flatMap((name) => {
      const value = resolveToken(name, theme)
      return value === undefined ? [] : [name + ':' + value + ';']
    })
    return '.preview-' + theme + '{' + entries.join('') + '}'
  }

  const binary = findBrowser()

  // The excerpt range must cover the offending text, not a neighbour.
  const rangeOf = (fileName, rule) => {
    const file = report.files.find((entry) => entry.path.endsWith(fileName))
    if (file === undefined) throw new Error('missing file ' + fileName)
    const finding = (file.findings ?? []).find((entry) => entry.rule === rule)
    if (finding === undefined) throw new Error('missing rule ' + rule)
    const window = (file.excerpt ?? []).find((entry) => entry.line === finding.line)
    if (window === undefined) throw new Error('missing excerpt for ' + rule)
    const source = window.lines[finding.line - window.start]
    const range = (window.ranges ?? [])[0]
    const column = range?.column ?? finding.column
    if (column === undefined) throw new Error('missing column for ' + rule)
    const length = range?.length ?? 1
    return { source, column, length, slice: source.slice(column - 1, column - 1 + length) }
  }
  const parseRange = rangeOf('broken.ts', 'js-parse')
  if (!/\S/.test(parseRange.slice)) throw new Error('parse range highlights whitespace: ' + JSON.stringify(parseRange.slice))
  const spaceRange = rangeOf('notes.md', 'md-trailing-whitespace')
  if (spaceRange.slice !== '   ') throw new Error('trailing range is ' + JSON.stringify(spaceRange.slice))

  const meta = buildCardMeta(report)
  const turnModule = await lib('client-turn.js')

  for (const theme of ['light', 'dark']) {
    const markup = renderToStaticMarkup(React.createElement(client.FormatGateCard, { phase: 'result', block: { phase: 'result', meta } }))
    const html = '<!doctype html><html><head><meta charset="utf-8"><style>' + themeCss(theme) +
      'body{margin:0}.preview-' + theme + '{box-sizing:border-box;min-height:100vh;padding:14px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111)}' +
      '.frame{max-width:640px}</style></head><body><div class="preview-' + theme + '"><div class="frame">' + markup + '</div></div></body></html>'
    if (!markup.includes('js-parse')) throw new Error('the card did not render the rule id')
    if (!markup.includes('1 error(s)') || !markup.includes('1 warning(s)')) throw new Error('the card did not render the aggregate counts')
    const page = join(outDir, 'card-' + theme + '.html')
    writeFileSync(page, html)
    if (binary !== undefined) {
      const png = join(outDir, 'card-' + theme + '.png')
      const captured = await captureElement(pathToFileURL(page).href, { out: png, padding: 14, scale: 2 })
      console.log('e2e card (' + theme + '): ' + captured.path + ' (' + captured.width + 'x' + captured.height + ' at 2x)')
    }
  }
  for (const theme of ['light', 'dark']) {
    const owner = {
      turn: { data: { get: (key) => (key === 'formatGate' ? { files: meta.files } : undefined) } },
      seq: 1,
      openFile: () => undefined,
    }
    const markup = renderToStaticMarkup(React.createElement(turnModule.FormatGateTurnSummary, owner))
    if (!markup.includes('js-parse')) throw new Error('the summary did not render the rule id')
    if (!markup.includes('open')) throw new Error('the summary did not render the open button')
    if (!markup.includes('--dsw-static-amber-400')) throw new Error('the summary did not render the warning range tint')
    if (!markup.includes('color-mix')) throw new Error('the summary did not render a highlighted range')
    if (!markup.includes('>   <')) throw new Error('the summary did not highlight the trailing spaces')
    if (!markup.includes('data-format-gate-row="expandable"')) throw new Error('the summary did not render an expandable row')
    // The open button keeps its outlined look against app-global button styles.
    if (!markup.includes('background:transparent')) throw new Error('the open button lost its transparent surface')
    if (!markup.includes('3 file(s)')) throw new Error('the summary did not render the file count')
    if (!markup.includes('1 error(s)') || !markup.includes('1 warning(s)')) throw new Error('the summary did not render the aggregate counts')
    if (markup.includes('NaN') || markup.includes('undefined')) throw new Error('the summary rendered a missing value')
    const html = '<!doctype html><html><head><meta charset="utf-8"><style>' + themeCss(theme) +
      'body{margin:0}.preview-' + theme + '{box-sizing:border-box;min-height:100vh;padding:14px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#111)}' +
      '.frame{max-width:640px}</style></head><body><div class="preview-' + theme + '"><div class="frame">' + markup + '</div></div></body></html>'
    const page = join(outDir, 'turn-summary-' + theme + '.html')
    writeFileSync(page, html)
    if (binary !== undefined) {
      const png = join(outDir, 'turn-summary-' + theme + '.png')
      const captured = await captureElement(pathToFileURL(page).href, { out: png, padding: 14, scale: 2 })
      console.log('e2e turn summary (' + theme + '): ' + captured.path + ' (' + captured.width + 'x' + captured.height + ' at 2x)')
    }
  }
  // Layout check: the summary fills its container up to 640px, like the runtime card.
  if (binary !== undefined) {
    const owner = {
      turn: { data: { get: (key) => (key === 'formatGate' ? { files: meta.files } : undefined) } },
      seq: 1,
      openFile: () => undefined,
    }
    const markup = renderToStaticMarkup(React.createElement(turnModule.FormatGateTurnSummary, owner))
    const widePage = join(outDir, 'summary-wide.html')
    writeFileSync(widePage, '<!doctype html><html><head><meta charset="utf-8"><style>' + themeCss('dark') +
      'body{margin:0;background:#000}.preview-dark{box-sizing:border-box;padding:14px;background:var(--dsw-alias-bg-base,#161b22);color:var(--dsw-alias-label-primary,#fff)}' +
      '.chat{width:700px}</style></head><body><div class="preview-dark"><div class="chat">' + markup + '</div></div></body></html>')
    const wide = await captureElement(pathToFileURL(widePage).href, { out: join(outDir, 'summary-wide.png'), padding: 0, scale: 1, selector: '[data-format-gate-card="turn"]' })
    if (Math.abs(wide.width - 700) > 1) throw new Error('wide summary width is ' + wide.width + ', expected 700')
    const narrowPage = join(outDir, 'summary-narrow.html')
    writeFileSync(narrowPage, '<!doctype html><html><head><meta charset="utf-8"><style>' + themeCss('dark') +
      'body{margin:0;background:#000}.preview-dark{box-sizing:border-box;padding:14px;background:var(--dsw-alias-bg-base,#161b22);color:var(--dsw-alias-label-primary,#fff)}' +
      '.chat{width:380px}</style></head><body><div class="preview-dark"><div class="chat">' + markup + '</div></div></body></html>')
    const narrow = await captureElement(pathToFileURL(narrowPage).href, { out: join(outDir, 'summary-narrow.png'), padding: 0, scale: 1, selector: '[data-format-gate-card="turn"]' })
    if (Math.abs(narrow.width - 380) > 1) throw new Error('narrow summary width is ' + narrow.width + ', expected 380')
    console.log('e2e summary width: wide=' + wide.width + ' narrow=' + narrow.width)
  }
  if (binary === undefined) console.log('e2e card: no browser found, rendered HTML only')
} finally {
  rmSync(workspace, { recursive: true, force: true })
}
