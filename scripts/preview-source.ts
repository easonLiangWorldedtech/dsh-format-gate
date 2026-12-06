/** Standalone preview renderer for README screenshots; no DSH runtime involved. @module dsh-format-gate/preview */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FormatGateCard, FormatGateSettingsCard } from '../src/client.ts'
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

const cardRecord = {
  phase: 'result',
  meta: {
    ok: false,
    files: [
      { path: 'src/app.ts', language: 'typescript', status: 'ok', errors: 1, warnings: 0, formatted: true, changed: true, findings: [{ rule: 'js-parse', severity: 'error', line: 12, message: 'comma expected' }] },
      { path: 'docs/guide.md', language: 'markdown', status: 'ok', errors: 0, warnings: 1, formatted: false, changed: false, findings: [{ rule: 'md-trailing-whitespace', severity: 'warn', line: 4, message: 'trailing whitespace' }] },
    ],
  },
  content: [],
}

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
function grid(title: string, translate: (key: Key) => string): string {
  const body = renderToStaticMarkup(createElement(FormatGateSettingsCard, { view: 'page', form, t: translate }))
  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8"><title>' + title + '</title>',
    '<style>',
    themeTokens('dark'),
    themeTokens('light'),
    'body{margin:0;padding:24px;background:#808080;font:14px/1.5 system-ui,sans-serif}',
    '.grid{display:flex;gap:16px;align-items:flex-start}',
    '.preview-dark,.preview-light{padding:18px;border-radius:12px}',
    '.preview-dark{background:var(--dsw-alias-bg-base,#161b22);color:var(--dsw-alias-label-primary,#e6edf3)}',
    '.preview-light{background:var(--dsw-alias-bg-base,#ffffff);color:var(--dsw-alias-label-primary,#111111)}',
    '.frame{background:var(--dsw-alias-bg-layer-1,#0d1117);border-radius:12px;padding:18px}',
    'h2{margin:0 0 12px;font-size:15px;opacity:.85}',
    '</style></head><body><div class="grid">',
    '<div class="preview-dark" style="width:980px"><div class="frame"><h2>' + title + ' · dark</h2>' + body + '</div></div>',
    '<div class="preview-light" style="width:980px"><div class="frame"><h2>' + title + ' · light</h2>' + body + '</div></div>',
    '</div></body></html>',
  ].join('\n')
}

/**
 * Render the settings page and the tool card as standalone documents.
 * @returns the two HTML documents keyed by output name.
 */
export function renderPreview(): Record<string, string> {
  return {
    'preview-settings': page('Settings · Format gate', renderToStaticMarkup(createElement(FormatGateSettingsCard, { view: 'page', form, t: tEn })), 980, 'dark'),
    'preview-settings.zh': page('设置 · 格式门禁', renderToStaticMarkup(createElement(FormatGateSettingsCard, { view: 'page', form, t: tZh })), 980, 'dark'),
    'preview-settings-light': page('Settings · Format gate (light)', renderToStaticMarkup(createElement(FormatGateSettingsCard, { view: 'page', form, t: tEn })), 980, 'light'),
    'preview-settings.zh-light': page('设置 · 格式门禁（浅色）', renderToStaticMarkup(createElement(FormatGateSettingsCard, { view: 'page', form, t: tZh })), 980, 'light'),
    'preview-themes': grid('Settings · Format gate', tEn),
    'preview-themes.zh': grid('设置 · 格式门禁', tZh),
    'preview-card': page('format_gate result', renderToStaticMarkup(createElement(FormatGateCard, { phase: 'result', block: cardRecord, t: tEn })), 760, 'dark'),
    'preview-card.zh': page('format_gate 结果', renderToStaticMarkup(createElement(FormatGateCard, { phase: 'result', block: cardRecord, t: tZh })), 760, 'dark'),
  }
}
