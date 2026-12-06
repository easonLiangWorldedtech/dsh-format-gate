/** Turn-tail summary: one card under the closing reply of a turn with format_gate activity. @module dsh-format-gate/client-turn */

import { createElement, type ReactElement } from 'react'
import type { TurnTailOwnerProps } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { FormatGateLocaleKey } from './locales.ts'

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
      return record === undefined || typeof record.start !== 'number' || typeof record.line !== 'number' ? [] : [{ start: record.start, line: record.line, lines }]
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
  const changed = files.filter((file) => file.changed).length
  const state = errors > 0 ? 'var(--dsw-alias-state-error-primary, #c62828)' : warnings > 0 ? 'var(--dsw-alias-state-warn-primary, #ed6c02)' : 'var(--dsw-alias-state-success-primary, #2e7d32)'
  const text = (key: FormatGateLocaleKey, fallback: string): string => (t === undefined ? fallback : t(key))
  return createElement(
    'div',
    {
      style: {
        background: 'var(--dsw-alias-card-fill, transparent)',
        border: '1px solid var(--dsw-alias-border-l1, #30363d)',
        borderLeft: '3px solid ' + state,
        borderRadius: 'var(--dsw-radius-md, 12px)',
        color: 'var(--dsw-alias-label-primary, inherit)',
        display: 'grid',
        fontSize: 12,
        gap: 4,
        marginTop: 8,
        padding: '8px 12px',
      },
    },
    createElement(
      'div',
      { style: { alignItems: 'center', display: 'flex', gap: 8 } },
      createElement('strong', null, text('turnSummary', 'format gate · this turn')),
      createElement('span', { style: { marginLeft: 'auto', opacity: 0.8 } },
        String(files.length) + ' ' + text('cardFiles', 'file(s)') + ' · ' +
        String(errors) + ' ' + text('cardErrors', 'error(s)') + ' · ' +
        String(warnings) + ' ' + text('cardWarnings', 'warning(s)') +
        (changed === 0 ? '' : ' · ' + String(changed) + ' ' + text('cardFormattedChanged', 'formatted, changed'))),
    ),
    ...data.files.slice(0, 8).map((file) => {
      const summary = file.findings
        .map((finding) => (finding.rule ?? 'rule') + (finding.line === undefined || finding.line === null ? '' : ':' + String(finding.line)) + ' ' + (finding.message ?? ''))
        .join('\n')
      const counts = String(file.errors) + 'E ' + String(file.warnings) + 'W'
      const label = createElement(
        'span',
        {
          style: {
            cursor: 'pointer',
            fontFamily: 'var(--dsw-font-markdown-code-font-family, ui-monospace, monospace)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          },
          title: file.path,
          onClick: () => { props.openFile(file.path) },
        },
        file.path,
      )
      const count = createElement(
        'span',
        {
          style: {
            color: file.errors > 0 ? 'var(--dsw-alias-state-error-primary, #c62828)' : 'var(--dsw-alias-label-secondary, #6e7781)',
            marginLeft: 'auto',
          },
        },
        counts,
      )
      if (file.findings.length === 0) {
        return createElement('div', { key: file.path, style: { alignItems: 'baseline', display: 'flex', gap: 6, minWidth: 0 } }, label, count)
      }
      return createElement(
        'details',
        { key: file.path, style: { display: 'grid', gap: 2 } },
        createElement('summary', { style: { alignItems: 'baseline', display: 'flex', gap: 6, minWidth: 0 }, title: summary }, label, count),
        ...file.findings.flatMap((finding, index) => {
          const window = finding.line === undefined || finding.line === null ? undefined : (file.excerpt ?? []).find((entry) => entry.line === finding.line)
          const severity = finding.severity === 'error' ? 'var(--dsw-alias-state-error-primary, #c62828)' : 'var(--dsw-alias-state-warn-primary, #ed6c02)'
          const rows = window === undefined ? [] : window.lines.map((text, offset) => {
            const lineNumber = window.start + offset
            const hit = lineNumber === window.line
            return createElement(
              'div',
              {
                key: 'line-' + String(lineNumber),
                style: {
                  borderLeft: '3px solid ' + (hit ? severity : 'transparent'),
                  color: hit ? severity : 'var(--dsw-alias-label-secondary, #6e7781)',
                  paddingLeft: 6,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                },
              },
              String(lineNumber).padStart(3, ' ') + ' │ ' + text,
            )
          })
          return [
            ...rows,
          createElement(
            'div',
            {
              key: String(index),
              style: {
                color: finding.severity === 'error' ? 'var(--dsw-alias-state-error-primary, #c62828)' : 'var(--dsw-alias-state-warn-primary, #ed6c02)',
                fontFamily: 'var(--dsw-font-markdown-code-font-family, ui-monospace, monospace)',
                paddingLeft: 12,
              },
            },
            (finding.rule ?? 'rule') + (finding.line === undefined || finding.line === null ? '' : ':' + String(finding.line)) + '  ' + (finding.message ?? ''),
          ),
          ]
        }),
      )
    }),  )
}
