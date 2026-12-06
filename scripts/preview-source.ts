/** Standalone preview renderer for README screenshots; no DSH runtime involved. @module dsh-format-gate/preview */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FormatGateCard, FormatGateSettingsCard } from '../src/client.ts'
import { FormatGateTurnSummary } from '../src/client-turn.ts'
import { en, zh } from '../src/locales.ts'
import tokensJson from './dsh-tokens.json' with { type: 'json' }

const snapshot = tokensJson as { tokens: Record<string, { light: string | null; dark: string | null }> }

function resolveToken(name: string, theme: 'dark' | 'light' = 'dark', depth = 0): string | undefined {
  const entry = snapshot.tokens[name]
  if (entry === undefined || depth > 6) return undefined
  const raw = theme === 'dark' ? entry.dark ?? entry.light : entry.light ?? entry.dark
  if (raw === null) return undefined
  let missing = false
  const value = raw.replace(/var\((--[a-z0-9-]+)(?:,\s*([^)]*))?\)/g, (_match, dependency: string, fallback?: string) => {
    const resolved = resolveToken(dependency, theme, depth + 1)
    if (resolved !== undefined) return resolved
    if (fallback !== undefined) return fallback
    missing = true
    return 'initial'
  })
  return missing ? undefined : value
}

/**
 * Build the token block for one theme as a class rule.
 * @param theme - theme name.
 * @returns the CSS rule.
 */
function themeTokens(theme: 'dark' | 'light'): string {
  const lines: string[] = []
  for (const name of Object.keys(snapshot.tokens).sort()) {
    const value = resolveToken(name, theme)
    if (value !== undefined) lines.push(name + ':' + value + ';')
  }
  return '.preview-' + theme + '{color-scheme:' + theme + ';' + lines.join('') + '}'
}
type Key = keyof typeof zh

/**
 * Build a translator over one dictionary.
 * @param dictionary - locale dictionary.
 * @returns the translate function.
 */
function translator(dictionary: Record<string, string>) {
  return (key: Key): string => String(dictionary[key] ?? key)
}

const tEn = translator(en as Record<string, string>)
const tZh = translator(zh as Record<string, string>)

const form = {
  state: {
    status: 'ready',
    writable: true,
    revision: 1,
    value: {
      maxFileBytes: 1048576,
      rules: { 'md-crlf': 'error', 'yaml-tab-indent': 'off' },
      formats: [],
      format: { enabled: true, printWidth: 80, tabWidth: 2 },
      gate: {
        onToolCalls: true,
        formatOnWrite: true,
        tools: ['write', 'edit', { name: 'run_code', kind: 'virtual', arg: 'code', parser: 'typescript' }],
        on: { error: 'deny', warn: 'ignore' },
      },
      scopes: { presets: [], modes: [], workspaces: [] },
    },
  },
  mutate: async () => true,
}

const errorFile = {
  path: 'src/app.ts',
  language: 'typescript',
  status: 'ok',
  errors: 1,
  warnings: 0,
  formatted: true,
  changed: true,
  excerpt: [{ start: 11, line: 12, ranges: [{ column: 8, length: 1, severity: 'error' }], lines: ['export const probe = {', '  a: 1 c: 3,', '}'] }],
  findings: [{ rule: 'js-parse', severity: 'error', line: 12, message: "',' expected" }],
}
const warnFile = {
  path: 'docs/guide.md',
  language: 'markdown',
  status: 'ok',
  errors: 0,
  warnings: 1,
  formatted: false,
  changed: false,
  excerpt: [{ start: 3, line: 4, ranges: [{ column: 26, length: 3, severity: 'warn' }], lines: ['', 'line with trailing spaces   ', ''] }],
  findings: [{ rule: 'md-trailing-whitespace', severity: 'warn', line: 4, message: 'trailing whitespace' }],
}
const cleanFile = { path: 'docs/clean.md', language: 'markdown', status: 'ok', errors: 0, warnings: 0, formatted: false, changed: false, excerpt: [], findings: [] }
const cleanFile2 = { path: 'src/clean.ts', language: 'typescript', status: 'ok', errors: 0, warnings: 0, formatted: false, changed: false, excerpt: [], findings: [] }
const DATASETS = {
  blocked: { ok: false, files: [errorFile, warnFile, cleanFile] },
  warn: { ok: true, files: [warnFile, cleanFile] },
  ok: { ok: true, files: [cleanFile, cleanFile2] },
} as const

function page(title: string, body: string, width: number, theme: 'dark' | 'light'): string {
  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8"><title>' + title + '</title>',
    '<style>',
    themeTokens('dark'),
    themeTokens('light'),
    'body{margin:0;padding:24px;background:#808080;font:14px/1.5 system-ui,sans-serif}',
    '.preview-dark,.preview-light{padding:18px;border-radius:12px}',
    '.preview-dark{background:var(--dsw-alias-bg-base,#161b22);color:var(--dsw-alias-label-primary,#e6edf3)}',
    '.preview-light{background:var(--dsw-alias-bg-base,#ffffff);color:var(--dsw-alias-label-primary,#111111)}',
    '.frame{background:var(--dsw-alias-bg-layer-1,#0d1117);border-radius:12px;padding:18px}',
    '.grid{display:flex;gap:16px;align-items:flex-start}',
    'h2{margin:0 0 12px;font-size:15px;opacity:.85}',
    'label span{opacity:.9}',
    '</style></head><body><div class="preview-' + theme + '" style="width:' + String(width) + 'px"><div class="frame"><h2>' + title + '</h2>' + body + '</div></div></body></html>',
  ].join('\n')
}

/**
 * Render one settings page twice, dark beside light.
 * @param title - document title.
 * @param translate - translator for the language.
 * @returns the HTML document.
 */
/**
 * Render one tool card on its own, in the requested theme.
 * @param theme - theme name.
 * @param translate - translator for the language.
 * @returns the HTML document.
 */
/**
 * Render one card on its own, in the requested theme.
 * @param theme - theme name.
 * @param translate - translator for the language.
 * @param target - which card to render.
 * @returns the HTML document.
 */
function cardPage(
  theme: 'dark' | 'light',
  translate: (key: Key) => string,
  target: 'tool' | 'turn',
  state: 'blocked' | 'warn' | 'ok',
): string {
  const openFile = (): void => undefined
  const dataset = DATASETS[state]
  const record = { phase: 'result', meta: { gate: 'format-gate', ok: dataset.ok, files: dataset.files }, content: [] }
  const toolCard = renderToStaticMarkup(
    createElement(FormatGateCard, { phase: 'result', block: record, t: translate, openFile }),
  )
  const turnData = { files: dataset.files }
  const owner = {
    turn: { data: { get: (key: string) => (key === 'formatGate' ? turnData : undefined) } },
    seq: 1,
    openFile,
  }
  const tailCard = renderToStaticMarkup(createElement(FormatGateTurnSummary, { ...owner, t: translate } as never))
  const body = target === 'tool' ? toolCard : tailCard
  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8">',
    '<style>',
    themeTokens(theme),
    'body{margin:0}',
    '.preview-dark,.preview-light{box-sizing:border-box;min-height:100vh;padding:14px}',
    '.preview-dark{background:var(--dsw-alias-bg-base,#161b22);color:var(--dsw-alias-label-primary,#e6edf3)}',
    '.preview-light{background:var(--dsw-alias-bg-base,#ffffff);color:var(--dsw-alias-label-primary,#111111)}',
    '.frame{display:flex;justify-content:center;width:668px}',
    '</style></head><body><div class="preview-' + theme + '"><div class="frame">' + body + '</div></div></body></html>',
  ].join('\n')
}
/**
 * Render the settings page and the tool card as standalone documents.
 * @returns the two HTML documents keyed by output name.
 */
export function renderPreview(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const state of ['blocked', 'warn', 'ok'] as const) {
    for (const target of ['runtime', 'summary'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        const name = 'preview-' + target + '-' + state + '-' + theme + '-v10'
        const kind = target === 'runtime' ? 'tool' : 'turn'
        out[name] = cardPage(theme, tEn, kind, state)
        out[name + '.zh'] = cardPage(theme, tZh, kind, state)
      }
    }
  }
  return out
}
