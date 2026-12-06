/** Standalone preview renderer for README screenshots; no DSH runtime involved. @module dsh-format-gate/preview */

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FormatGateCard, FormatGateSettingsCard } from '../src/client.ts'
import { en, zh } from '../src/locales.ts'
import tokensJson from './dsh-tokens.json' with { type: 'json' }

const snapshot = tokensJson as { tokens: Record<string, { light: string | null; dark: string | null }> }

function resolveToken(name: string, depth = 0): string | undefined {
  const entry = snapshot.tokens[name]
  if (entry === undefined || depth > 6) return undefined
  const raw = entry.dark ?? entry.light
  if (raw === null) return undefined
  let missing = false
  const value = raw.replace(/var\((--[a-z0-9-]+)(?:,\s*([^)]*))?\)/g, (_match, dependency: string, fallback?: string) => {
    const resolved = resolveToken(dependency, depth + 1)
    if (resolved !== undefined) return resolved
    if (fallback !== undefined) return fallback
    missing = true
    return 'initial'
  })
  return missing ? undefined : value
}

function rootTokens(): string {
  const lines: string[] = []
  for (const name of Object.keys(snapshot.tokens).sort()) {
    const value = resolveToken(name)
    if (value !== undefined) lines.push(name + ':' + value + ';')
  }
  return ':root{' + lines.join('') + '}'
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

function page(title: string, body: string, width: number): string {
  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8"><title>' + title + '</title>',
    '<style>',
    rootTokens(),
    'body{margin:0;padding:24px;background:var(--dsw-alias-bg-base,#161b22);color:var(--dsw-alias-label-primary,#e6edf3);font:14px/1.5 var(--dsw-font-family,system-ui,sans-serif)}',
    'label span{opacity:.9}',
    '.frame{width:' + String(width) + 'px;border-radius:12px;padding:18px;background:var(--dsw-alias-bg-layer-1,#0d1117)}',
    'h2{margin:0 0 12px;font-size:15px;opacity:.85}',
    '</style></head><body><div class="frame"><h2>' + title + '</h2>' + body + '</div></body></html>',
  ].join('\n')
}

/**
 * Render the settings page and the tool card as standalone documents.
 * @returns the two HTML documents keyed by output name.
 */
export function renderPreview(): Record<string, string> {
  return {
    'preview-settings': page('Settings · Format gate', renderToStaticMarkup(createElement(FormatGateSettingsCard, { view: 'page', form, t: tEn })), 980),
    'preview-settings.zh': page('设置 · 格式门禁', renderToStaticMarkup(createElement(FormatGateSettingsCard, { view: 'page', form, t: tZh })), 980),
    'preview-card': page('format_gate result', renderToStaticMarkup(createElement(FormatGateCard, { phase: 'result', block: cardRecord, t: tEn })), 760),
    'preview-card.zh': page('format_gate 结果', renderToStaticMarkup(createElement(FormatGateCard, { phase: 'result', block: cardRecord, t: tZh })), 760),
  }
}
