/** Shared card pieces for the runtime card and the turn summary. @module dsh-format-gate/client-parts */

import { createElement, type ReactElement, type ReactNode } from 'react'
import { localizeFinding, type FormatGateLocaleKey } from './locales.ts'

type Translate = (key: FormatGateLocaleKey) => string

/** One code window as the Host reports it. */
export interface CardExcerpt {
  /** Displayed first line number. */
  readonly start?: number
  /** The finding line. */
  readonly line?: number
  /** Source lines from `start`. */
  readonly lines?: readonly string[]
  /** Ranges reported on this line. */
  readonly ranges?: readonly { readonly column?: number; readonly length?: number; readonly severity?: string }[]
  /** Legacy single range persisted before `ranges` existed. */
  readonly column?: number
  /** Legacy range length. */
  readonly length?: number
}

/** Finding colour by severity. */
export function severityColor(severity: string | undefined): string {
  return severity === 'warn'
    ? 'var(--dsw-alias-state-warn-primary, #ed6c02)'
    : 'var(--dsw-alias-state-error-primary, #c62828)'
}

/**
 * Render a three-line code window with the reported line highlighted.
 * @param excerpt - windows reported for this file.
 * @param line - the finding line.
 * @param keyPrefix - key prefix unique within the parent list.
 * @returns the window rows, or an empty list when no window matches.
 */
export function codeWindowRows(
  excerpt: readonly CardExcerpt[] | undefined,
  line: number | null | undefined,
  severity: string | undefined,
  keyPrefix: string,
): ReactElement[] {
  if (line === undefined || line === null) return []
  const window = (excerpt ?? []).find((entry) => entry.line === line)
  if (window === undefined || window.start === undefined || window.lines === undefined) return []
  const color = severityColor(severity)
  const tint = severity === 'warn'
    ? 'color-mix(in srgb, var(--dsw-static-amber-400, #f7ad31) 32%, transparent)'
    : 'color-mix(in srgb, var(--dsw-static-red-400, #f25a5a) 32%, transparent)'
  return window.lines.map((source, offset) => {
    const lineNumber = window.start! + offset
    const hit = lineNumber === line
    const prefix = String(lineNumber).padStart(3, ' ') + ' │ '
    if (!hit) {
      return createElement(
        'div',
        {
          key: keyPrefix + '-' + String(lineNumber),
          style: {
            borderLeft: '3px solid transparent',
            color: 'var(--dsw-alias-label-secondary, #6e7781)',
            paddingLeft: 6,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          },
        },
        prefix + source,
      )
    }
    const legacy = typeof window.column === 'number'
      ? [{ column: window.column, ...window.length === undefined ? {} : { length: window.length }, severity }]
      : []
    const ranges = (window.ranges?.length ? window.ranges : legacy)
      .filter((range) => typeof range.column === 'number' && range.column >= 1)
      .sort((left, right) => (left.column ?? 1) - (right.column ?? 1))
    if (ranges.length === 0) {
      return createElement(
        'div',
        {
          key: keyPrefix + '-' + String(lineNumber),
          style: {
            borderLeft: '3px solid ' + color,
            color,
            paddingLeft: 6,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          },
        },
        prefix + source,
      )
    }
    const children: ReactNode[] = []
    let cursor = 0
    for (const range of ranges) {
      const from = (range.column ?? 1) - 1
      if (from > cursor) children.push(source.slice(cursor, from))
      const length = range.length ?? 1
      const segment = source.slice(from, from + length)
      const rangeColor = severityColor(range.severity ?? severity)
      const rangeTint = (range.severity ?? severity) === 'warn'
        ? 'var(--dsw-static-amber-400, #f7ad31)'
        : 'var(--dsw-static-red-400, #f25a5a)'
      children.push(
        createElement(
          'span',
          {
            key: 'range-' + String(from),
            style: {
              background: 'color-mix(in srgb, ' + rangeTint + ' 32%, transparent)',
              // The outline keeps the range visible where color-mix is unavailable.
              boxShadow: 'inset 0 0 0 1px ' + rangeColor,
              borderRadius: 2,
              color: rangeColor,
              padding: '0 1px',
              textDecoration: 'underline',
            },
          },
          segment.length === 0 ? '␠' : segment,
        ),
      )
      cursor = from + length
    }
    if (cursor < source.length) children.push(source.slice(cursor))
    const first = children[0]
    if (typeof first === 'string') children[0] = prefix + first
    else children.unshift(prefix)
    return createElement(
      'div',
      {
        key: keyPrefix + '-' + String(lineNumber),
        style: {
          borderLeft: '3px solid ' + color,
          // Only the reported ranges are coloured; the rest of the line stays secondary.
          color: 'var(--dsw-alias-label-secondary, #6e7781)',
          paddingLeft: 6,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        },
      },
      children,
    )
  })
}

/**
 * Render one finding sentence with the localized status message.
 * @param rule - rule id.
 * @param line - reported line.
 * @param message - Host message.
 * @param t - locale translator.
 * @param key - React key.
 * @returns the finding row.
 */
export function findingRow(
  rule: string | undefined,
  line: number | null | undefined,
  severity: string | undefined,
  message: string,
  t: Translate | undefined,
  key: string,
): ReactElement {
  const id = rule ?? 'rule'
  return createElement(
    'div',
    {
      key,
      style: {
        color: severityColor(severity),
        fontFamily: 'var(--dsw-font-markdown-code-font-family, ui-monospace, monospace)',
        paddingLeft: 12,
      },
    },
    id + (line === undefined || line === null ? '' : ':' + String(line)) + '  ' + localizeFinding(t, id, message),
  )
}

/**
 * Open button for one file row, shared by both cards.
 * @param path - file path.
 * @param line - reported line to reveal.
 * @param openFile - the chat opener; omitted outside the chat.
 * @param label - localized button text.
 * @param key - React key.
 * @returns the button, or null when no opener exists.
 */
export function openFileButton(
  path: string,
  line: number | undefined,
  openFile: ((file: string, options?: { line?: number }) => void) | undefined,
  label: string,
  key: string,
): ReactElement | null {
  if (openFile === undefined) return null
  return createElement(
    'button',
    {
      key,
      type: 'button',
      title: path,
      onClick: () => { openFile(path, line === undefined ? undefined : { line }) },
      className: 'fg-open',
      style: {
        background: 'transparent',
        border: '1px solid var(--dsw-alias-border-l1, #30363d)',
        borderRadius: 6,
        color: 'var(--dsw-alias-label-secondary, #6e7781)',
        cursor: 'pointer',
        flex: '0 0 auto',
        fontSize: 11,
        lineHeight: '16px',
        padding: '0 6px',
      },
    },
    label,
  )
}

/** Muted label colour. */
export const MUTED = 'var(--dsw-alias-label-secondary, #6e7781)'
/** Error colour. */
export const DANGER = 'var(--dsw-alias-state-error-primary, #c62828)'
/** Warning colour. */
export const WARNING = 'var(--dsw-alias-state-warn-primary, #ed6c02)'
/** Success colour. */
export const SUCCESS = 'var(--dsw-alias-state-success-primary, #2e7d32)'

/** Per-file status colours. */
export const STATUS_COLORS: Record<string, string> = {
  ok: SUCCESS,
  missing: DANGER,
  unreadable: DANGER,
  'too-large': WARNING,
  'unsupported-format': WARNING,
}

/**
 * Render a pill label, shared by both cards.
 * @param label - visible text.
 * @param color - token colour.
 * @param key - React key.
 * @param filled - fill with the colour instead of outlining it.
 * @returns the chip element.
 */
export function chip(label: string, color: string, key: string, filled = false, className?: string): ReactElement {
  return createElement(
    'span',
    {
      key,
      className,
      style: {
        background: filled ? color : 'transparent',
        border: '1px solid ' + color,
        borderRadius: 999,
        color: filled ? 'var(--dsw-alias-label-on-color, #ffffff)' : color,
        fontSize: 11,
        fontWeight: 700,
        lineHeight: '16px',
        padding: '0 8px',
        whiteSpace: 'nowrap',
      },
    },
    label,
  )
}

/** Outcome a row should advertise: the worst finding, or the file status. */
export interface Outcome {
  /** Discriminant: ok, warn, error, or the raw file status. */
  readonly key: string
  /** Token colour. */
  readonly color: string
}

/**
 * Derive the row outcome from the file status and its findings.
 * @param file - status and counts.
 * @returns the outcome key and colour.
 */
export function outcomeOf(file: { status?: string; errors?: number; warnings?: number }): Outcome {
  const status = file.status ?? 'unknown'
  if (status !== 'ok') return { key: status, color: STATUS_COLORS[status] ?? MUTED }
  if ((file.errors ?? 0) > 0) return { key: 'error', color: DANGER }
  if ((file.warnings ?? 0) > 0) return { key: 'warn', color: WARNING }
  return { key: 'ok', color: SUCCESS }
}

/**
 * Localized label for an outcome.
 * @param key - outcome key.
 * @param t - translator.
 * @returns the label shown in the chip.
 */
export function outcomeLabel(
  key: string,
  t: ((key: FormatGateLocaleKey) => string) | undefined,
): string {
  const label = (name: FormatGateLocaleKey, fallback: string): string => (t === undefined ? fallback : t(name))
  if (key === 'error') return label('error', 'error')
  if (key === 'warn') return label('warn', 'warn')
  if (key === 'ok') return label('cardOk', 'ok')
  return key
}

/** Shared card styles for interactive affordances. */
export function cardStyleTag(): ReactElement {
  const css = [
    '.fg-open:hover{background:var(--dsw-alias-interactive-bg-hover, rgba(110,119,129,0.12)) !important;border-color:var(--dsw-alias-border-l2, #8b949e) !important;color:var(--dsw-alias-label-primary, inherit) !important}',

    'details[data-format-gate-row="expandable"] > summary{border-radius:6px;margin:0 -4px;padding:0 4px}',
    'details[data-format-gate-row="expandable"] > summary:hover{background:var(--dsw-alias-interactive-bg-hover, rgba(110,119,129,0.12))}',
    '.fg-caret::before{content:"+";display:inline-block;width:1ch}',
    'details[data-format-gate-row="expandable"][open] > summary .fg-caret::before{content:"−"}',
    '@container (max-width:420px){.fg-row-chip{display:none}}',
  ].join('')
  return createElement('style', { key: 'card-style' }, css)
}
