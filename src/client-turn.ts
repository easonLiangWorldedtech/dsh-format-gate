/** Turn-tail summary: one card under the closing reply of a turn with format_gate activity. @module dsh-format-gate/client-turn */

import { createElement, type ReactElement } from 'react'
import type { TurnTailOwnerProps } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { localizeFinding, type FormatGateLocaleKey } from './locales.ts'
import { STATUS_COLORS, MUTED, DANGER, WARNING, SUCCESS, cardStyleTag, chip, codeWindowRows, findingRow, openFileButton, outcomeLabel, outcomeOf, type CardExcerpt } from './client-parts.ts'

type Translate = (key: FormatGateLocaleKey) => string

/** One file as the turn summary shows it. */
export interface TurnFile {
  /** Absolute path the tool reported. */
  readonly path: string
  /** Adapter id or `unknown`. */
  readonly language: string
  /** Per-file status. */
  readonly status: string
  /** Error finding count. */
  readonly errors: number
  /** Warning finding count. */
  readonly warnings: number
  /** Whether a formatter rewrote the file. */
  readonly formatted: boolean
  /** Whether the rewritten content differs. */
  readonly changed: boolean
  /** Code windows around the reported findings. */
  readonly excerpt: readonly { start: number; line: number; lines: readonly string[] }[]
  /** First findings, already capped by the Host. */
  readonly findings: readonly { rule?: string; severity?: string; line?: number | null; message?: string }[]
}

/** Turn-scoped data published by the definition below. */
export interface FormatGateTurnData {
  /** Files touched in this turn, keyed by path later. */
  readonly files: readonly TurnFile[]
}

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface ConversationTurnDataMap {
    /** format_gate results accumulated in this turn. */
    formatGate: FormatGateTurnData
  }
}

const turnOfCall = new Map<string, string>()

interface TurnState {
  readonly turn: number
  readonly files: ReadonlyMap<string, TurnFile>
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

/**
 * Read the format_gate metadata of one tool result event.
 * @param event - session event.
 * @returns the files, or undefined when the event is not ours.
 */
function filesOf(event: unknown): TurnFile[] | undefined {
  const data = asRecord(asRecord(event)?.data)
  const meta = asRecord(data?.meta)
  if (meta?.gate !== 'format-gate') return undefined
  const files = Array.isArray(meta.files) ? meta.files : []
  return files.flatMap((entry) => {
    const file = asRecord(entry)
    if (file === undefined || typeof file.path !== 'string') return []
    const findings = Array.isArray(file.findings) ? file.findings.flatMap((finding) => {
      const record = asRecord(finding)
      return record === undefined ? [] : [record]
    }) : []
    const excerpt = Array.isArray(file.excerpt) ? file.excerpt.flatMap((window) => {
      const record = asRecord(window)
      const lines = Array.isArray(record?.lines) ? record.lines.filter((line): line is string => typeof line === 'string') : []
      if (record === undefined || typeof record.start !== 'number' || typeof record.line !== 'number') return []
      const ranges = Array.isArray(record.ranges) ? record.ranges.flatMap((range) => {
        const value = asRecord(range)
        return value === undefined || typeof value.column !== 'number' ? [] : [value]
      }) : []
      const legacy = typeof record.column === 'number'
        ? [{ column: record.column, ...typeof record.length === 'number' ? { length: record.length } : {} }]
        : []
      return [{ start: record.start, line: record.line, lines, ...ranges.length > 0 ? { ranges } : { ranges: legacy } }]
    }) : []
    return [{
      path: file.path,
      language: typeof file.language === 'string' ? file.language : 'unknown',
      status: typeof file.status === 'string' ? file.status : 'unknown',
      errors: typeof file.errors === 'number' ? file.errors : 0,
      warnings: typeof file.warnings === 'number' ? file.warnings : 0,
      formatted: file.formatted === true,
      changed: file.changed === true,
      excerpt: excerpt as TurnFile['excerpt'],
      findings: findings as TurnFile['findings'],
    }]
  })
}

/** Turn state machine: starts at `turn/start`, folds every format_gate result of the turn. */
export const formatGateTurnDefinition: ConversationNodeDefinition<TurnState> = {
  kind: 'formatGate',
  match: (event) => {
    const record = asRecord(event)
    const type = record?.type
    const data = asRecord(record?.data)
    if (type === 'turn/start') return { id: String(data?.turn), role: 'start' }
    if (type === 'tool/call') {
      const callId = data?.callId
      const turn = data?.turn
      if (callId !== undefined && turn !== undefined) turnOfCall.set(String(callId), String(turn))
      return null
    }
    if (type === 'tool/result') {
      const source = asRecord(asRecord(data?.message)?.source)
      const callId = source?.callId
      if (callId !== undefined && data?.turn !== undefined) turnOfCall.set(String(callId), String(data.turn))
      if (filesOf(event) === undefined) return null
      return data?.turn === undefined ? null : { id: String(data.turn), role: 'update' }
    }
    if (type === 'tool/ptc-dispatch') {
      if (filesOf(event) === undefined) return null
      const turn = turnOfCall.get(String(data?.rootCallId)) ?? turnOfCall.get(String(data?.parentCallId))
      return turn === undefined ? null : { id: turn, role: 'update' }
    }
    return null
  },  start: (_context, match) => {
    const event = asRecord((match as { event?: unknown }).event)
    const turn = Number(asRecord(event?.data)?.turn ?? 0)
    return { turn: Number.isFinite(turn) ? turn : 0, files: new Map() }
  },
  update: (context, match) => {
    const files = filesOf(asRecord(match)?.event)
    if (files === undefined) return context.state
    const next = new Map(context.state.files)
    for (const file of files) next.set(file.path, file)
    return { ...context.state, files: next }
  },
  buildLocationData: (context, scope) => {
    if (scope !== 'turn' || context.state === undefined || context.state.files.size === 0) return null
    return {
      kind: 'turn',
      turn: context.state.turn,
      key: 'formatGate',
      value: { files: [...context.state.files.values()] },
    } as never
  },
}

/**
 * First reported line of one file, used to open the file at the problem.
 * @param file - the file row.
 * @returns the 1-based line, or undefined when no finding carries one.
 */
export function openLineOf(file: TurnFile): number | undefined {
  for (const finding of file.findings) if (typeof finding.line === 'number' && finding.line > 0) return finding.line
  return undefined
}

/**
 * Render the turn-tail card; nothing when the closing turn had no format_gate result.
 * @param props - owner props of the closing turn plus the locale translator.
 * @returns the summary card, or null.
 */
export function FormatGateTurnSummary(props: TurnTailOwnerProps & { t?: Translate | undefined }): ReactElement | null {
  const data = props.turn.data.get('formatGate')
  if (data === undefined || data.files.length === 0) return null
  const t = props.t
  const files = data.files
  const errors = files.reduce((total, file) => total + file.errors, 0)
  const warnings = files.reduce((total, file) => total + file.warnings, 0)
  const warningOnly = errors === 0 && warnings > 0
  const state = errors > 0 ? DANGER : warningOnly ? WARNING : SUCCESS
  const text = (key: FormatGateLocaleKey, fallback: string): string => (t === undefined ? fallback : t(key))
  const header = createElement(
    'div',
    { style: { alignItems: 'center', display: 'flex', gap: 8 } },
    createElement(
      'strong',
      { key: 'title', style: { fontSize: 12.5, letterSpacing: 0.2 } },
      text('cardTitle', 'format gate'),
    ),
    chip(errors > 0 ? text('cardBlocked', 'blocked') : warningOnly ? text('warn', 'warn') : text('cardOk', 'ok'), state, 'badge', true),
    createElement(
      'span',
      { key: 'counts', style: { display: 'flex', gap: 10, marginLeft: 'auto' } },
      createElement('span', { style: { opacity: 0.75 } }, String(files.length) + ' ' + text('cardFiles', 'file(s)')),
      createElement(
        'span',
        { key: 'errors', style: { color: errors > 0 ? DANGER : MUTED } },
        String(errors) + ' ' + text('cardErrors', 'error(s)'),
      ),
      createElement(
        'span',
        { key: 'warnings', style: { color: warnings > 0 ? WARNING : MUTED } },
        String(warnings) + ' ' + text('cardWarnings', 'warning(s)'),
      ),
    ),
  )
  const divider = createElement('div', {
    key: 'divider',
    style: { borderTop: '1px solid var(--dsw-alias-border-l1, #30363d)', margin: '6px 0 2px' },
  })
  const rows = files.slice(0, 8).map((file) => {
    const outcome = outcomeOf(file)
    const label = createElement(
      'span',
      {
        style: {
          flex: '1 1 auto',
          fontFamily: 'var(--dsw-font-markdown-code-font-family, ui-monospace, monospace)',
          fontSize: 11.5,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        },
        title: file.path,
      },
      file.path,
    )
    const counts = createElement(
      'span',
      {
        key: 'counts',
        style: { display: 'flex', flex: '0 0 auto', gap: 8, marginLeft: 'auto' },
      },
      createElement('span', { style: { color: file.errors > 0 ? DANGER : MUTED } }, String(file.errors) + 'E'),
      createElement('span', { style: { color: file.warnings > 0 ? WARNING : MUTED } }, String(file.warnings) + 'W'),
    )
    const openButton = openFileButton(
      file.path,
      openLineOf(file),
      props.openFile as ((file: string, options?: { line?: number }) => void) | undefined,
      text('cardOpen', 'open'),
      'open',
    )
    const statusChip = chip(outcomeLabel(outcome.key, t), outcome.color, 'status', false, 'fg-row-chip')
    const formatChip = file.formatted
      ? file.changed
        ? chip(text('cardFormattedChanged', 'formatted, changed'), SUCCESS, 'formatting', false, 'fg-row-chip')
        : chip(text('cardFormatted', 'formatted'), MUTED, 'formatting', false, 'fg-row-chip')
      : null
    if (file.findings.length === 0) {
      const spacer = createElement('span', { style: { flex: '0 0 auto', fontSize: 11, visibility: 'hidden' } }, '+')
      return createElement('div', { key: file.path, style: { alignItems: 'center', display: 'flex', gap: 6, minWidth: 0 } }, spacer, label, statusChip, formatChip, counts, openButton)
    }
    const caret = createElement(
      'span',
      {
        className: 'fg-caret',
        style: { color: MUTED, flex: '0 0 auto', fontSize: 11 },
      },
    )
    const windows = new Set<number>()
    const summaryText = file.findings
      .map((finding) => (finding.rule ?? 'rule') + (finding.line === null || finding.line === undefined ? '' : ':' + String(finding.line)) + ' ' + (finding.message ?? ''))
      .join('\n')
    return createElement(
      'details',
      { key: file.path, 'data-format-gate-row': 'expandable', style: { display: 'grid', gap: 2, minWidth: 0 } },
      createElement('summary', { style: { alignItems: 'center', cursor: 'pointer', display: 'flex', gap: 6, listStyle: 'none', minWidth: 0, overflow: 'hidden' }, title: summaryText }, caret, label, statusChip, formatChip, counts, openButton),
      ...file.findings.flatMap((finding, index) => {
        const line = typeof finding.line === 'number' ? finding.line : undefined
        const first = line !== undefined && !windows.has(line)
        if (line !== undefined && first) windows.add(line)
        return [
          ...first ? codeWindowRows(file.excerpt, line, finding.severity, 'line-' + String(line)) : [],
          findingRow(finding.rule, finding.line, finding.severity, finding.message ?? '', t, 'f-' + String(index)),
        ]
      }),
    )
  })
  return createElement(
    'div',
    {
      'data-format-gate-card': 'turn',
      style: {
        background: 'var(--dsw-alias-card-fill, transparent)',
        border: '1px solid var(--dsw-alias-border-l1, #30363d)',
        borderLeft: '3px solid ' + state,
        borderRadius: 'var(--dsw-radius-md, 12px)',
        boxSizing: 'border-box',
        color: 'var(--dsw-alias-label-primary, inherit)',
        containerType: 'inline-size',
        display: 'grid',
        fontSize: 12,
        gap: 4,
        marginTop: 8,
        padding: '10px 14px',
        width: '100%',
      },
    },
    cardStyleTag(),
    header,
    divider,
    ...rows,
  )
}
