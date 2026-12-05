/** Browser half of dsh-format-gate: the dedicated format_gate tool card. @module dsh-format-gate/client */

import { createElement, type ComponentType, type ReactElement } from 'react'
import type { Context } from '@deepseek-ai/cordis'
// Type-only: brings the client ctx.slots service and the tool.call.toolview slot declaration into the program.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'

/** Plugin name of the browser half. */
export const name = 'format-gate-client'

/** Services the browser half requires. */
export const inject = ['slots']

/** One finding as the Host projector persisted it. */
export interface CardFinding {
  readonly rule?: string
  readonly severity?: string
  readonly line?: number | null
  readonly message?: string
}

/** One file row as the Host projector persisted it. */
export interface CardFile {
  readonly path?: string
  readonly language?: string
  readonly status?: string
  readonly errors?: number
  readonly warnings?: number
  readonly formatted?: boolean
  readonly changed?: boolean
  readonly findings?: readonly CardFinding[]
}

/** Card data derived from one tool call record. */
export interface CardView {
  /** Whether every file passed; null while the call is still running. */
  readonly ok: boolean | null
  /** File rows from the persisted result metadata. */
  readonly files: readonly CardFile[]
  /** Requested paths read from the call arguments while no result exists yet. */
  readonly pendingPaths: readonly string[]
  /** Plain result text used when the metadata is missing or malformed. */
  readonly fallbackText: string | null
}

interface RecordLike {
  readonly phase?: string
  readonly argsRaw?: string
  readonly call?: { readonly argsRaw?: string } | null
  readonly meta?: unknown
  readonly content?: readonly { readonly type?: string; readonly text?: string }[]
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function pathsOf(argsRaw: string | undefined): readonly string[] {
  if (argsRaw === undefined) return []
  try {
    const parsed = asRecord(JSON.parse(argsRaw))
    const paths = parsed?.paths
    return Array.isArray(paths) ? paths.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    // Mid-stream or malformed model JSON: the card shows no pending paths.
    return []
  }
}

function textOf(content: RecordLike['content']): string | null {
  const parts = (content ?? []).filter(block => block.type === 'text' && typeof block.text === 'string').map(block => block.text ?? '')
  return parts.length > 0 ? parts.join(String.fromCharCode(10)) : null
}

/**
 * Derive the card view from one tool call record.
 * @param record - the phase record the slot passes as block.
 * @returns the card view; missing or malformed metadata falls back to result text.
 */
export function cardView(record: RecordLike): CardView {
  const meta = asRecord(record.meta)
  const files = Array.isArray(meta?.files) ? meta.files.filter((entry): entry is CardFile => asRecord(entry) !== undefined) : []
  const ok = typeof meta?.ok === 'boolean' ? meta.ok : null
  const pendingPaths = files.length > 0 ? [] : pathsOf(record.phase === 'result' ? record.call?.argsRaw : record.argsRaw)
  return { ok, files, pendingPaths, fallbackText: files.length > 0 ? null : textOf(record.content) }
}

const STATUS_COLORS: Record<string, string> = {
  ok: 'var(--dsw-color-success, #2e7d32)',
  missing: 'var(--dsw-color-danger, #c62828)',
  unreadable: 'var(--dsw-color-danger, #c62828)',
  'too-large': 'var(--dsw-color-warning, #ed6c02)',
  'unsupported-format': 'var(--dsw-color-warning, #ed6c02)',
}

const MUTED = 'var(--dsw-color-muted, #6e7781)'

function chip(label: string, color: string, key: string): ReactElement {
  return createElement('span', { key, style: { border: '1px solid ' + color, borderRadius: 6, color, fontSize: 11, padding: '0 6px', whiteSpace: 'nowrap' } }, label)
}

function fileHeading(file: CardFile): ReactElement {
  const status = file.status ?? 'unknown'
  const color = STATUS_COLORS[status] ?? MUTED
  const marks = [
    createElement('span', { key: 'path', style: { fontFamily: 'ui-monospace, monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, file.path ?? '(unknown)'),
    chip(status, color, 'status'),
    file.formatted === true ? chip(file.changed === true ? 'formatted, changed' : 'formatted', MUTED, 'formatting') : null,
    createElement('span', { key: 'counts', style: { opacity: 0.7 } }, String(file.errors ?? 0) + 'E ' + String(file.warnings ?? 0) + 'W'),
  ]
  return createElement('div', { style: { alignItems: 'center', display: 'flex', gap: 6, flexWrap: 'wrap' } }, marks)
}

function findingLines(file: CardFile): ReactElement[] {
  const findings = file.findings ?? []
  const shown: ReactElement[] = findings.slice(0, 3).map((finding, index) => createElement('div', {
    key: (finding.rule ?? '?') + ':' + String(finding.line ?? '-') + ':' + String(index),
    style: { color: finding.severity === 'error' ? 'var(--dsw-color-danger, #c62828)' : 'var(--dsw-color-warning, #ed6c02)', paddingLeft: 10 },
  }, (finding.rule ?? '?') + (finding.line == null ? '' : ':' + String(finding.line)) + ' - ' + (finding.message ?? '')))
  if (findings.length > 3) {
    shown.push(createElement('div', { key: 'more', style: { opacity: 0.6, paddingLeft: 10 } }, '+' + String(findings.length - 3) + ' more finding(s)'))
  }
  return shown
}

/**
 * One format_gate call as a card: pass/fail badge, per-file status, and findings.
 * @param props - the slot owner record for this call.
 * @returns the card element.
 */
export function FormatGateCard(props: { phase?: string; block?: RecordLike }): ReactElement | null {
  const block = props.block
  if (block === undefined) return null
  const view = cardView({ ...block, phase: block.phase ?? props.phase })
  const errors = view.files.reduce((total, file) => total + (file.errors ?? 0), 0)
  const warnings = view.files.reduce((total, file) => total + (file.warnings ?? 0), 0)
  const badge = view.ok === null ? 'running' : view.ok ? 'ok' : 'blocked'
  const header = createElement('div', { style: { alignItems: 'baseline', display: 'flex', gap: 8, marginBottom: view.files.length > 0 ? 6 : 0 } },
    createElement('strong', { key: 'title' }, 'format gate'),
    createElement('span', { key: 'badge', style: { color: view.ok === false ? 'var(--dsw-color-danger, #c62828)' : MUTED } }, badge),
    view.files.length > 0
      ? createElement('span', { key: 'counts', style: { opacity: 0.7 } }, String(view.files.length) + ' file(s), ' + String(errors) + ' error(s), ' + String(warnings) + ' warning(s)')
      : null,
  )
  const pending = view.pendingPaths.length > 0
    ? createElement('div', { style: { opacity: 0.75, fontFamily: 'ui-monospace, monospace' } }, view.pendingPaths.join(', '))
    : null
  const rows = view.files.map(file => createElement('div', { key: file.path ?? file.language, style: { marginTop: 6 } }, fileHeading(file), ...findingLines(file)))
  const fallback = view.fallbackText !== null
    ? createElement('pre', { style: { margin: '4px 0 0', whiteSpace: 'pre-wrap' } }, view.fallbackText)
    : null
  return createElement('div', { style: { border: '1px solid var(--dsw-color-border, #d0d7de)', borderRadius: 8, fontSize: 12, padding: '8px 10px' } }, header, pending, ...rows, fallback)
}

/**
 * Register the card into the tool-call view slot for the format_gate wire name.
 * @param ctx - browser plugin context carrying the slot registry.
 */
export function apply(ctx: Context): void {
  ctx.slots.inject('tool.call.toolview', () => ctx.slots.register(
    { name: 'tool.call.toolview', key: 'format_gate' },
    FormatGateCard as unknown as ComponentType<never>,
  ))
}
