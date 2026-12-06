/** Browser half of dsh-format-gate: the format_gate tool card and the plugin settings pages. @module dsh-format-gate/client */

import { createElement, type ChangeEvent, type ComponentType, type ReactElement } from 'react'
import type { Context } from '@deepseek-ai/cordis'
// Type-only: brings the client ctx.slots service and the slot declarations into the program.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { RULE_CATALOG, SETTINGS_GROUPS } from './catalog.ts'
import { DICTIONARIES, RULE_LABELS, type FormatGateLocaleKey } from './locales.ts'
import { FormatGateTurnSummary, formatGateTurnDefinition } from './client-turn.ts'

export const NS = 'formatGate' as const

/** Plugin name of the browser half. */
export const name = 'format-gate-client'

/** Services the browser half requires. */
export const inject = ['slots', 'locale']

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
  /** Whether the tool call itself failed. */
  readonly failed: boolean
  /** File rows from the persisted result metadata. */
  readonly files: readonly CardFile[]
  /** Requested paths read from the call arguments while no result exists yet. */
  readonly pendingPaths: readonly string[]
  /** Plain result text used when the metadata is missing or malformed. */
  readonly fallbackText: string | null
}

interface RecordLike {
  readonly phase?: string
  readonly isError?: boolean
  readonly error?: { readonly code?: string; readonly message?: string }
  readonly argsRaw?: string
  readonly call?: { readonly argsRaw?: string } | null
  readonly meta?: unknown
  readonly content?: readonly { readonly type?: string; readonly text?: string }[]
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

/** Alias kept for the settings readers. */
const asObject = asRecord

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
  const parts = (content ?? [])
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text ?? '')
  return parts.length > 0 ? parts.join(String.fromCharCode(10)) : null
}

/**
 * Derive the card view from one tool call record.
 * @param record - the phase record the slot passes as block.
 * @returns the card view; missing or malformed metadata falls back to result text.
 */
export function cardView(record: RecordLike): CardView {
  const meta = asRecord(record.meta)
  const files = Array.isArray(meta?.files)
    ? meta.files.filter((entry): entry is CardFile => asRecord(entry) !== undefined)
    : []
  const failed = record.isError === true || record.error !== undefined
  const ok = failed ? false : typeof meta?.ok === 'boolean' ? meta.ok : null
  const pendingPaths =
    files.length > 0 ? [] : pathsOf(record.phase === 'result' ? record.call?.argsRaw : record.argsRaw)
  const fallbackText = files.length > 0 ? null : (failed ? record.error?.message ?? textOf(record.content) : textOf(record.content))
  return { ok, failed, files, pendingPaths, fallbackText }
}

const STATUS_COLORS: Record<string, string> = {
  ok: 'var(--dsw-alias-state-success-primary, #2e7d32)',
  missing: 'var(--dsw-alias-state-error-primary, #c62828)',
  unreadable: 'var(--dsw-alias-state-error-primary, #c62828)',
  'too-large': 'var(--dsw-alias-state-warn-primary, #ed6c02)',
  'unsupported-format': 'var(--dsw-alias-state-warn-primary, #ed6c02)',
}

const MUTED = 'var(--dsw-alias-label-secondary, #6e7781)'
const DANGER = 'var(--dsw-alias-state-error-primary, #c62828)'
const WARNING = 'var(--dsw-alias-state-warn-primary, #ed6c02)'
const SUCCESS = 'var(--dsw-alias-state-success-primary, #2e7d32)'

/**
 * Colour representing the call outcome.
 * @param ok - pass flag, null while running.
 * @returns the token colour.
 */
function stateColor(ok: boolean | null): string {
  return ok === null ? MUTED : ok ? SUCCESS : DANGER
}

/** Locale translate function the renderer hands a registered entry. */
type Translate = (key: FormatGateLocaleKey) => string

/**
 * Translate one key, falling back to English when the renderer supplied no translator.
 * @param t - the translator, when present.
 * @param key - dictionary key.
 * @param fallback - English text used without a translator.
 * @returns the localized text.
 */
function tr(t: Translate | undefined, key: FormatGateLocaleKey, fallback: string): string {
  return t === undefined ? fallback : t(key)
}

/**
 * Render a pill label.
 * @param label - visible text.
 * @param color - token colour.
 * @param key - React key.
 * @param filled - fill with the colour instead of outlining it.
 * @returns the chip element.
 */
function chip(label: string, color: string, key: string, filled = false): ReactElement {
  return createElement(
    'span',
    {
      key,
      style: {
        background: filled ? color : 'transparent',
        border: '1px solid ' + color,
        borderRadius: 999,
        color: filled ? 'var(--dsw-alias-label-on-color, #ffffff)' : color,
        fontSize: 10.5,
        fontWeight: 500,
        lineHeight: '16px',
        padding: '0 8px',
        whiteSpace: 'nowrap',
      },
    },
    label,
  )
}

/**
 * Render the first line of one file row.
 * @param file - the file row.
 * @param t - locale translator.
 * @returns the row header element.
 */
function fileHeading(file: CardFile, t: Translate | undefined): ReactElement {
  const status = file.status ?? 'unknown'
  const color = STATUS_COLORS[status] ?? MUTED
  return createElement(
    'div',
    { style: { alignItems: 'center', display: 'flex', gap: 6, minWidth: 0 } },
    createElement(
      'span',
      {
        style: {
          fontFamily: 'var(--dsw-font-markdown-code-font-family, ui-monospace, monospace)',
          fontSize: 11.5,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        },
      },
      file.path ?? '(unknown)',
    ),
    chip(status, color, 'status'),
    file.formatted === true
      ? chip(
          file.changed === true
            ? tr(t, 'cardFormattedChanged', 'formatted, changed')
            : tr(t, 'cardFormatted', 'formatted'),
          file.changed === true ? SUCCESS : MUTED,
          'formatting',
        )
      : null,
    createElement(
      'span',
      { style: { display: 'flex', gap: 8, marginLeft: 'auto', paddingLeft: 8 } },
      createElement(
        'span',
        { key: 'e', style: { color: (file.errors ?? 0) > 0 ? DANGER : MUTED } },
        String(file.errors ?? 0) + 'E',
      ),
      createElement(
        'span',
        { key: 'w', style: { color: (file.warnings ?? 0) > 0 ? WARNING : MUTED } },
        String(file.warnings ?? 0) + 'W',
      ),
    ),
  )
}

/**
 * Render the findings of one file.
 * @param file - the file row.
 * @param t - locale translator.
 * @returns the finding lines.
 */
function findingLines(file: CardFile, t: Translate | undefined): ReactElement[] {
  const findings = file.findings ?? []
  const lines: ReactElement[] = findings.slice(0, 3).map((finding, index) =>
    createElement(
      'div',
      {
        key: (finding.rule ?? '?') + ':' + String(finding.line ?? '-') + ':' + String(index),
        style: { alignItems: 'baseline', display: 'flex', gap: 6, fontSize: 11.5 },
      },
      createElement(
        'span',
        {
          style: {
            color: finding.severity === 'error' ? DANGER : WARNING,
            fontFamily: 'var(--dsw-font-markdown-code-font-family, ui-monospace, monospace)',
            whiteSpace: 'nowrap',
          },
        },
        (finding.rule ?? '?') + (finding.line == null ? '' : ':' + String(finding.line)),
      ),
      createElement('span', { style: { opacity: 0.85 } }, finding.message ?? ''),
    ),
  )
  if (findings.length > 3) {
    lines.push(
      createElement(
        'div',
        { key: 'more', style: { fontSize: 11, opacity: 0.6 } },
        '+' + String(findings.length - 3) + ' ' + tr(t, 'cardMore', 'more finding(s)'),
      ),
    )
  }
  return lines
}

/**
 * One format_gate call as a card: outcome colour, per-file status, and findings.
 * @param props - the slot owner record for this call.
 * @returns the card element.
 */
export function FormatGateCard(props: {
  phase?: string
  block?: RecordLike
  t?: Translate | undefined
}): ReactElement | null {
  const block = props.block
  const t = props.t
  if (block === undefined) return null
  const view = cardView({ ...block, phase: block.phase ?? props.phase })
  const errors = view.files.reduce((total, file) => total + (file.errors ?? 0), 0)
  const warnings = view.files.reduce((total, file) => total + (file.warnings ?? 0), 0)
  const state = stateColor(view.ok)
  const badge =
    view.failed
      ? tr(t, 'cardError', 'error')
      : view.ok === null
      ? tr(t, 'cardRunning', 'running')
      : view.ok
        ? tr(t, 'cardOk', 'ok')
        : tr(t, 'cardBlocked', 'blocked')
  const header = createElement(
    'div',
    { style: { alignItems: 'center', display: 'flex', gap: 8 } },
    createElement(
      'strong',
      { key: 'title', style: { fontSize: 12.5, letterSpacing: 0.2 } },
      tr(t, 'cardTitle', 'format gate'),
    ),
    chip(badge, state, 'badge', true),
    createElement(
      'span',
      { key: 'counts', style: { display: 'flex', gap: 10, marginLeft: 'auto' } },
      createElement(
        'span',
        { style: { opacity: 0.75 } },
        String(view.files.length) + ' ' + tr(t, 'cardFiles', 'file(s)'),
      ),
      createElement(
        'span',
        { key: 'errors', style: { color: errors > 0 ? DANGER : MUTED } },
        String(errors) + ' ' + tr(t, 'cardErrors', 'error(s)'),
      ),
      createElement(
        'span',
        { key: 'warnings', style: { color: warnings > 0 ? WARNING : MUTED } },
        String(warnings) + ' ' + tr(t, 'cardWarnings', 'warning(s)'),
      ),
    ),
  )
  const rows = view.files.map((file) =>
    createElement(
      'div',
      { key: file.path ?? file.language, style: { display: 'grid', gap: 3, paddingTop: 8 } },
      fileHeading(file, t),
      ...findingLines(file, t),
    ),
  )
  const pending =
    view.pendingPaths.length > 0
      ? createElement(
          'div',
          {
            style: {
              fontFamily: 'var(--dsw-font-markdown-code-font-family, ui-monospace, monospace)',
              fontSize: 11.5,
              opacity: 0.75,
              paddingTop: 6,
            },
          },
          view.pendingPaths.join(', '),
        )
      : null
  const fallback =
    view.fallbackText !== null
      ? createElement(
          'pre',
          { style: { color: view.failed ? DANGER : undefined, fontSize: 11.5, margin: '6px 0 0', whiteSpace: 'pre-wrap' } },
          view.fallbackText,
        )
      : null
  return createElement(
    'div',
    {
      'data-format-gate-card': 'card',
      'data-format-gate-state': view.failed ? 'error' : view.ok === null ? 'running' : view.ok ? 'ok' : 'blocked',
      style: {
        background: 'var(--dsw-alias-card-fill, transparent)',
        border: '1px solid ' + state,
        borderLeft: '3px solid ' + state,
        borderRadius: 'var(--dsw-radius-md, 12px)',
        boxSizing: 'border-box',
        color: 'var(--dsw-alias-label-primary, inherit)',
        display: 'grid',
        fontSize: 12,
        maxWidth: 640,
        padding: '10px 14px',
        width: '100%',
      },
    },
    header,
    view.files.length > 0
      ? createElement('div', { style: { borderTop: '1px solid var(--dsw-alias-border-l1, #30363d)', marginTop: 8 } })
      : null,
    pending,
    ...rows,
    fallback,
  )
}
/** Snapshot shape the settings mirror publishes for one namespace. */
interface SettingsSnapshot {
  readonly status?: string
  readonly value?: unknown
  readonly revision?: number
  readonly writable?: boolean
}

/** One path-addressed write. */
type SettingsOp = { op: 'set'; path: string[]; value: unknown } | { op: 'unset'; path: string[] }

interface SettingsForm {
  readonly state: SettingsSnapshot
  mutate(ops: readonly SettingsOp[], expectedRevision?: number): Promise<boolean>
}

interface ConfigFormLike {
  getSnapshot(): SettingsSnapshot
  subscribe(listener: () => void): () => void
  mutate(ops: readonly SettingsOp[], expectedRevision?: number): Promise<boolean>
}

interface SectionProps {
  readonly mutate?: (ops: readonly SettingsOp[], revision?: number) => Promise<boolean> | undefined
  readonly useConfigForm?: (<T>(select: (snapshot: SettingsSnapshot) => T) => T) | undefined
  readonly t?: Translate | undefined
}

function summaryLine(form: SettingsForm | undefined): string {
  const value = asObject(form?.state.value)
  if (value === undefined) return 'format-gate configuration'
  const format = asObject(value.format) ?? {}
  const gate = asObject(value.gate) ?? {}
  const rules = asObject(value.rules) ?? {}
  return [
    'gate ' + (gate.onToolCalls === true ? 'on' : 'off'),
    'format on write ' + (gate.formatOnWrite === true ? 'on' : 'off'),
    String(Object.keys(rules).length) + ' rule override(s)',
    format.enabled === false ? 'formatting disabled' : 'formatting enabled',
  ].join(', ')
}

function heading(text: string): ReactElement {
  return createElement(
    'h5',
    { style: { fontSize: 12, letterSpacing: 0.4, margin: '10px 0 0', opacity: 0.75, textTransform: 'uppercase' } },
    text,
  )
}

/** Token-driven chrome shared by the form controls the card renders. */
const CONTROL_STYLE = {
  background: 'var(--dsw-alias-bg-base, #161b22)',
  border: '1px solid var(--dsw-alias-border-l2, #30363d)',
  borderRadius: 'var(--dsw-radius-sm, 8px)',
  color: 'var(--dsw-alias-label-primary, inherit)',
  font: 'inherit',
  padding: '4px 8px',
}

/** Token-driven chrome for the buttons the card renders. */
const BUTTON_STYLE = {
  background: 'var(--dsw-alias-button-tool-bar-fill, #21262d)',
  border: '1px solid var(--dsw-alias-border-l1, #30363d)',
  borderRadius: 'var(--dsw-radius-sm, 8px)',
  color: 'var(--dsw-alias-label-primary, inherit)',
  cursor: 'pointer',
  font: 'inherit',
  padding: '4px 10px',
}

function fieldRow(label: string, control: ReactElement): ReactElement {
  return createElement(
    'label',
    { style: { alignItems: 'center', display: 'grid', gap: 8, gridTemplateColumns: '300px 1fr' } },
    createElement('span', null, label),
    control,
  )
}

function numberField(label: string, value: unknown, onCommit: (next: number) => void): ReactElement {
  return fieldRow(
    label,
    createElement('input', {
      type: 'number',
      defaultValue: typeof value === 'number' ? String(value) : '',
      onBlur: (event: ChangeEvent<HTMLInputElement>) => {
        const next = Number(event.currentTarget.value)
        if (Number.isFinite(next) && next > 0) onCommit(next)
      },
      style: { ...CONTROL_STYLE, maxWidth: 180 },
    }),
  )
}

function checkboxField(label: string, checked: boolean, onCommit: (next: boolean) => void): ReactElement {
  return fieldRow(
    label,
    createElement('input', {
      type: 'checkbox',
      checked,
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        onCommit(event.currentTarget.checked)
      },
      style: {
        appearance: 'none',
        background: checked
          ? 'var(--dsw-alias-state-success-primary, #2e7d32)'
          : 'var(--dsw-alias-bg-layer-1, #161b22)',
        border: '1px solid var(--dsw-alias-border-l2, #30363d)',
        borderRadius: 3,
        height: 14,
        width: 14,
      },
    }),
  )
}

function selectField(
  label: string,
  options: readonly { value: string; label: string }[],
  value: string,
  onCommit: (next: string) => void,
): ReactElement {
  return fieldRow(
    label,
    createElement(
      'select',
      {
        value,
        onChange: (event: ChangeEvent<HTMLSelectElement>) => {
          onCommit(event.currentTarget.value)
        },
        style: { ...CONTROL_STYLE, maxWidth: 220 },
      },
      options.map((option) => createElement('option', { key: option.value, value: option.value }, option.label)),
    ),
  )
}

function textareaField(label: string, text: string, onCommit: (next: string) => void): ReactElement {
  return fieldRow(
    label,
    createElement('textarea', {
      defaultValue: text,
      rows: 6,
      spellCheck: false,
      onBlur: (event: ChangeEvent<HTMLTextAreaElement>) => {
        onCommit(event.currentTarget.value)
      },
      style: {
        ...CONTROL_STYLE,
        fontFamily: 'var(--dsw-font-markdown-code-font-family, ui-monospace, monospace)',
        fontSize: 11,
        width: '100%',
      },
    }),
  )
}

/**
 * One settings card: bordered block with an accent bar and an uppercase title.
 * @param title - card title.
 * @param children - card rows.
 * @returns the card element.
 */
function cardSection(title: string, children: ReactElement[]): ReactElement {
  return createElement(
    'section',
    {
      style: {
        background: 'var(--dsw-alias-card-fill, transparent)',
        border: '1px solid var(--dsw-alias-border-l1, #30363d)',
        borderRadius: 'var(--dsw-radius-md, 12px)',
        display: 'grid',
        gap: 10,
        padding: '14px 16px',
      },
    },
    createElement(
      'h4',
      {
        style: {
          alignItems: 'center',
          display: 'flex',
          fontSize: 12,
          gap: 8,
          letterSpacing: 0.6,
          margin: 0,
          textTransform: 'uppercase',
        },
      },
      createElement('span', {
        key: 'accent',
        style: { background: 'var(--dsw-alias-state-success-primary, #2e7d32)', borderRadius: 2, height: 14, width: 3 },
      }),
      title,
    ),
    ...children,
  )
}

/**
 * One inline text input that commits on blur.
 * @param label - field label.
 * @param value - current text.
 * @param onCommit - write callback.
 * @returns the labeled input.
 */
function labeledInput(label: string, value: string, onCommit: (next: string) => void): ReactElement {
  return createElement(
    'label',
    { style: { display: 'grid', gap: 4, fontSize: 11, opacity: 0.9 } },
    createElement('span', { style: { opacity: 0.75 } }, label),
    createElement('input', {
      type: 'text',
      defaultValue: value,
      onBlur: (event: ChangeEvent<HTMLInputElement>) => {
        onCommit(event.currentTarget.value)
      },
      style: { ...CONTROL_STYLE, width: '100%' },
    }),
  )
}

/**
 * Render one declared custom format.
 * @param item - the declared format.
 * @param index - its position in the list.
 * @param write - callback replacing the list.
 * @returns the row element.
 */
function formatRow(
  item: Record<string, unknown>,
  index: number,
  write: (next: unknown[]) => void,
  items: readonly Record<string, unknown>[],
  t: Translate | undefined,
): ReactElement {
  const extensions = Array.isArray(item.extensions)
    ? item.extensions.filter((entry): entry is string => typeof entry === 'string')
    : []
  const gateRules = Array.isArray(item.gateRules)
    ? item.gateRules.filter((entry): entry is string => typeof entry === 'string')
    : []
  const patch = (fields: Record<string, unknown>): void => {
    write(items.map((entry, position) => (position === index ? { ...entry, ...fields } : entry)))
  }
  const toggleRule = (rule: string, on: boolean): void => {
    patch({ gateRules: on ? [...gateRules, rule] : gateRules.filter((entry) => entry !== rule) })
  }
  return createElement(
    'div',
    {
      key: 'format-' + String(index),
      style: {
        border: '1px solid var(--dsw-alias-border-l1, #30363d)',
        borderRadius: 8,
        display: 'grid',
        gap: 10,
        padding: '10px 12px',
      },
    },
    createElement(
      'div',
      { style: { display: 'grid', gap: 10, gridTemplateColumns: '1fr 1fr 1fr' } },
      labeledInput(tr(t, 'formatId', 'Format id'), typeof item.id === 'string' ? item.id : '', (next) => {
        patch({ id: next })
      }),
      labeledInput(tr(t, 'formatExtensions', 'File extensions'), extensions.join(', '), (next) => {
        patch({
          extensions: next
            .split(',')
            .map((part) => part.trim())
            .filter((part) => part.length > 0),
        })
      }),
      labeledInput(tr(t, 'formatParser', 'Parser'), typeof item.parser === 'string' ? item.parser : '', (next) => {
        patch({ parser: next })
      }),
    ),
    createElement(
      'div',
      { style: { alignItems: 'center', display: 'flex', gap: 16 } },
      createElement('span', { key: 'label', style: { opacity: 0.75 } }, tr(t, 'formatGateRules', 'Checks')),
      createElement(
        'label',
        { key: 'parse', style: { alignItems: 'center', display: 'flex', gap: 6 } },
        createElement('input', {
          type: 'checkbox',
          checked: gateRules.includes('parse'),
          onChange: (event: ChangeEvent<HTMLInputElement>) => {
            toggleRule('parse', event.currentTarget.checked)
          },
        }),
        tr(t, 'parseRule', 'Parse error'),
      ),
      createElement(
        'label',
        { key: 'newline', style: { alignItems: 'center', display: 'flex', gap: 6 } },
        createElement('input', {
          type: 'checkbox',
          checked: gateRules.includes('trailing-newline'),
          onChange: (event: ChangeEvent<HTMLInputElement>) => {
            toggleRule('trailing-newline', event.currentTarget.checked)
          },
        }),
        tr(t, 'trailingNewlineRule', 'Final newline'),
      ),
      createElement(
        'button',
        {
          key: 'remove',
          type: 'button',
          onClick: () => {
            write(items.filter((_entry, position) => position !== index))
          },
          style: { ...BUTTON_STYLE, marginLeft: 'auto' },
        },
        tr(t, 'remove', 'Remove'),
      ),
    ),
  )
}

/** Inline gating presets the settings page toggles. */
const INLINE_PRESETS: readonly { name: string; arg: string; parser: string; labelKey: FormatGateLocaleKey }[] = [
  { name: 'run_code', arg: 'code', parser: 'typescript', labelKey: 'gateRunCode' },
  { name: 'pwsh', arg: 'command', parser: 'ps', labelKey: 'gatePwsh' },
  { name: 'bash', arg: 'command', parser: 'sh', labelKey: 'gateBash' },
]

/**
 * Read the object entry for a tool name.
 * @param tools - the configured gated-tool list.
 * @param name - tool name.
 * @returns the mapping, or undefined.
 */
function mappingOf(tools: unknown, name: string): Record<string, unknown> | undefined {
  if (!Array.isArray(tools)) return undefined
  return tools.find((entry): entry is Record<string, unknown> => asObject(entry)?.name === name)
}

/**
 * Add or remove one inline preset while keeping every other entry.
 * @param tools - the configured gated-tool list.
 * @param preset - preset definition.
 * @param on - whether the preset should be present.
 * @returns the next list.
 */
function withPreset(tools: unknown, preset: { name: string; arg: string; parser: string }, on: boolean): unknown[] {
  const entries = Array.isArray(tools) ? tools : []
  const rest = entries.filter((entry) => asObject(entry)?.name !== preset.name)
  return on ? [...rest, { name: preset.name, kind: 'virtual', arg: preset.arg, parser: preset.parser }] : rest
}
/**
 * Read the plain tool names out of the gated-tool list.
 * @param tools - the configured list.
 * @returns the string entries.
 */
function toolNames(tools: unknown): string[] {
  return Array.isArray(tools) ? tools.filter((entry): entry is string => typeof entry === 'string') : []
}

/**
 * Keep object mappings while replacing the plain tool names.
 * @param text - comma-separated names from the field.
 * @param tools - the configured list.
 * @returns the merged list.
 */
function mergeToolNames(text: string, tools: unknown): unknown[] {
  const names = text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
  const mappings = Array.isArray(tools) ? tools.filter((entry) => typeof entry !== 'string') : []
  return [...names, ...mappings]
}

/**
 * Render the editable fields for one namespace value.
 * @param state - the current snapshot.
 * @param submit - the write callback.
 * @param t - locale translator.
 * @returns the card list.
 */
function settingsBody(
  state: SettingsSnapshot,
  submit: (ops: readonly SettingsOp[]) => void,
  t: Translate | undefined,
): ReactElement {
  const value = asObject(state.value) ?? {}
  const format = asObject(value.format) ?? {}
  const gate = asObject(value.gate) ?? {}
  const on = asObject(gate.on) ?? {}
  const rules = asObject(value.rules) ?? {}
  const declared = Array.isArray(value.formats) ? value.formats.map((entry) => asObject(entry) ?? {}) : []
  const set = (path: string[], next: unknown): void => {
    submit([{ op: 'set', path, value: next }])
  }
  const unset = (path: string[]): void => {
    submit([{ op: 'unset', path }])
  }
  const ruleRows: ReactElement[] = []
  for (const group of SETTINGS_GROUPS) {
    const entries = RULE_CATALOG.filter((entry) => entry.group === group)
    if (entries.length === 0) continue
    const groupKey: Partial<Record<string, FormatGateLocaleKey>> = {
      Markdown: 'markdown',
      YAML: 'yaml',
      'JavaScript / TypeScript': 'javascript',
      JSON: 'json',
      CSS: 'css',
      HTML: 'html',
      Shell: 'shell',
      'Hidden characters': 'hidden',
      'Custom formats': 'customFormats',
    }
    ruleRows.push(heading(tr(t, groupKey[group] ?? 'markdown', group)))
    for (const entry of entries) {
      const configured = rules[entry.id]
      const current = typeof configured === 'string' ? configured : 'default'
      ruleRows.push(
        selectField(
          tr(t, RULE_LABELS[entry.id] ?? 'ruleMdCrlf', entry.label),
          [
            {
              value: 'default',
              label:
                tr(t, 'defaultValue', 'default') +
                ' (' +
                tr(t, entry.default === 'error' ? 'error' : 'warn', entry.default) +
                ')',
            },
            { value: 'off', label: tr(t, 'off', 'off') },
            { value: 'warn', label: tr(t, 'warn', 'warn') },
            { value: 'error', label: tr(t, 'error', 'error') },
          ],
          current,
          (next) => {
            if (next === 'default') unset(['rules', entry.id])
            else set(['rules', entry.id], next)
          },
        ),
      )
    }
  }
  const writeFormats = (next: unknown[]): void => {
    set(['formats'], next)
  }
  const addFormat = (): void => {
    const suffix = String(declared.length + 1)
    writeFormats([
      ...declared,
      {
        id: 'format' + suffix,
        extensions: ['format' + suffix],
        parser: 'format' + suffix,
        gateRules: ['parse', 'trailing-newline'],
      },
    ])
  }
  const formatRows: ReactElement[] = declared.map((item, index) => formatRow(item, index, writeFormats, declared, t))
  formatRows.push(
    createElement(
      'div',
      { key: 'add', style: { display: 'flex' } },
      createElement(
        'button',
        { type: 'button', onClick: addFormat, style: { justifySelf: 'start' } },
        '+ ' + tr(t, 'addFormat', 'Add format'),
      ),
    ),
  )
  return createElement(
    'div',
    { style: { color: 'var(--dsw-alias-label-primary, #e6edf3)', display: 'grid', gap: 14, fontSize: 12 } },
    cardSection(tr(t, 'files', 'Files'), [
      numberField(tr(t, 'largestFile', 'Largest file (bytes)'), value.maxFileBytes, (next) => {
        set(['maxFileBytes'], next)
      }),
    ]),
    cardSection(tr(t, 'formatting', 'Formatting'), [
      checkboxField(
        tr(t, 'allowAutoFormat', 'Allow auto-format when the model asks'),
        format.enabled !== false,
        (next) => {
          set(['format', 'enabled'], next)
        },
      ),
      numberField(tr(t, 'printWidth', 'Print width'), format.printWidth, (next) => {
        set(['format', 'printWidth'], next)
      }),
      numberField(tr(t, 'tabWidth', 'Tab width'), format.tabWidth, (next) => {
        set(['format', 'tabWidth'], next)
      }),
    ]),
    cardSection(tr(t, 'gateGroup', 'Tool-call gate'), [
      checkboxField(
        tr(t, 'checkPayloads', 'Check write and edit payloads before they run'),
        gate.onToolCalls === true,
        (next) => {
          set(['gate', 'onToolCalls'], next)
        },
      ),
      labeledInput(tr(t, 'gatedTools', 'Gated tools'), toolNames(gate.tools).join(', '), (next) => {
        set(['gate', 'tools'], mergeToolNames(next, gate.tools))
      }),
      createElement(
        'p',
        { key: 'toolsHint', style: { margin: 0, opacity: 0.7 } },
        tr(
          t,
          'gatedToolsHint',
          'Comma-separated tool names the listeners inspect; write and edit are understood by default. Tools whose arguments differ use the object form in the profile patch.',
        ),
      ),
      createElement(
        'p',
        { key: 'inlineLabel', style: { margin: 0, opacity: 0.75 } },
        tr(t, 'inlineGating', 'Inline gating (checked before the tool runs)'),
      ),
      ...INLINE_PRESETS.map((preset) =>
        checkboxField(tr(t, preset.labelKey, preset.name), mappingOf(gate.tools, preset.name) !== undefined, (next) => {
          set(['gate', 'tools'], withPreset(gate.tools, preset, next))
        }),
      ),
      checkboxField(
        tr(t, 'formatOnWrite', 'Format the file after a successful write or edit'),
        gate.formatOnWrite === true,
        (next) => {
          set(['gate', 'formatOnWrite'], next)
        },
      ),
      selectField(
        tr(t, 'onError', 'On error findings'),
        [
          { value: 'deny', label: tr(t, 'deny', 'deny the call') },
          { value: 'ask', label: tr(t, 'ask', 'ask the user') },
        ],
        typeof on.error === 'string' ? on.error : 'deny',
        (next) => {
          set(['gate', 'on', 'error'], next)
        },
      ),
      selectField(
        tr(t, 'onWarn', 'On warning findings'),
        [
          { value: 'ignore', label: tr(t, 'ignore', 'ignore') },
          { value: 'ask', label: tr(t, 'ask', 'ask the user') },
        ],
        typeof on.warn === 'string' ? on.warn : 'ignore',
        (next) => {
          set(['gate', 'on', 'warn'], next)
        },
      ),
    ]),
    cardSection(tr(t, 'rules', 'Rules'), ruleRows),
    // Hidden until the editor validates parser availability and duplicate extensions; track ROADMAP.md.
    // Config-level `formats` in the profile patch still works through the runtime adapter sync.
    cardSection(tr(t, 'advanced', 'Advanced: scope overrides (JSON)'), [
      createElement(
        'p',
        { key: 'hint', style: { margin: 0, opacity: 0.7 } },
        tr(
          t,
          'scopesHint',
          'Overrides keyed by agent preset, session mode, or workspace root. Precedence: defaults, then preset, then mode, then workspace.',
        ),
      ),
      textareaField(
        tr(t, 'scopes', 'Scopes'),
        JSON.stringify(asObject(value.scopes) ?? { presets: [], modes: [], workspaces: [] }, null, 2),
        (text) => {
          try {
            set(['scopes'], JSON.parse(text))
          } catch {
            /* invalid JSON stays local until the next valid edit */
          }
        },
      ),
    ]),
  )
}

/**
 * The row configuration entry the Plugins page can render.
 * @param props - view mode and the Host-owned form.
 * @returns the summary line or the editable page.
 */
export function FormatGateSettingsCard(props: {
  view?: 'summary' | 'page'
  form?: SettingsForm | undefined
  t?: Translate | undefined
}): ReactElement | null {
  const form = props.form
  const t = props.t
  if (props.view === 'summary') return createElement('span', null, summaryLine(form))
  if (form === undefined) return null
  const state = form.state
  if (state.status === 'loading')
    return createElement('div', { style: { opacity: 0.7 } }, tr(t, 'loading', 'Loading configuration...'))
  if (state.status === 'unavailable' || state.writable === false) {
    return createElement(
      'div',
      { style: { opacity: 0.7 } },
      tr(t, 'readOnly', 'This profile does not accept configuration writes.'),
    )
  }
  return settingsBody(
    state,
    (ops) => {
      void form.mutate(ops, state.revision)
    },
    t,
  )
}

/**
 * The settings-panel section, bound straight to the settings mirror.
 * @param props - the Host write callback and the bound snapshot hook.
 * @returns the section body, or nothing before the mirror answers.
 */
export function FormatGateSection(props: SectionProps): ReactElement | null {
  const mutate = props.mutate
  const useConfigForm = props.useConfigForm
  const t = props.t
  if (mutate === undefined || useConfigForm === undefined) return null
  const state = useConfigForm((snapshot) => snapshot)
  if (state.status === 'loading')
    return createElement('div', { style: { opacity: 0.7 } }, tr(t, 'loading', 'Loading configuration...'))
  if (state.status === 'unavailable' || state.writable === false) {
    return createElement(
      'div',
      { style: { opacity: 0.7 } },
      tr(t, 'readOnly', 'This profile does not accept configuration writes.'),
    )
  }
  return settingsBody(
    state,
    (ops) => {
      void mutate(ops, state.revision)
    },
    t,
  )
}

/**
 * Register the tool card, the row configuration, and the settings-panel page.
 * @param ctx - browser plugin context carrying the slot registry.
 */
export function apply(ctx: Context): void {
  const t = ctx.locale.bind(NS) as unknown as Translate
  ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), 'dsh-format-gate: dictionaries')
  try {
    ctx.slots.inject('tool.call.toolview', () => {
      return ctx.slots.register(
        { name: 'tool.call.toolview', key: 'format_gate', locale: NS },
        FormatGateCard as unknown as ComponentType<never>,
      )
    })
    ctx.slots.inject('plugins.row.config', () => {
      return ctx.slots.register(
        { name: 'plugins.row.config', key: 'dsh-format-gate#format-gate', locale: NS },
        FormatGateSettingsCard as unknown as ComponentType<never>,
      )
    })
    // The chat surface is optional: a headless composition keeps the tool card only.
    ctx.inject(['uiConversation'], (inner: Context & { uiConversation: { events: { register(definition: unknown): () => void } } }) => {
      inner.effect(() => inner.uiConversation.events.register(formatGateTurnDefinition))
      inner.slots.inject('conversation.chat.turnTail', () =>
        inner.slots.register(
          { name: 'conversation.chat.turnTail', id: 'dsh-format-gate', locale: NS },
          FormatGateTurnSummary as unknown as ComponentType<never>,
        ),
      )
    })

    // The settings service may mount after this plugin, so wait for it instead of failing.
    ctx.inject(['configForms'], (inner: Context & { configForms: { get(ns: string): ConfigFormLike | undefined } }) => {
      const configForm = inner.configForms.get('format-gate')
      if (configForm === undefined) {
        console.warn('[dsh-format-gate] configForms has no format-gate namespace')
        return
      }
      inner.slots.inject('settings.section', () => {
        return inner.slots.register(
          {
            name: 'settings.section',
            id: 'format-gate',
            order: 30,
            label: () => t('title'),
            locale: NS,
            inject: () => ({
              mutate: (ops: readonly SettingsOp[], revision?: number) => configForm.mutate(ops, revision),
              t,
              hooks: { configForm },
            }),
          },
          FormatGateSection as unknown as ComponentType<never>,
        )
      })
    })
  } catch (error) {
    console.error('[dsh-format-gate] client apply failed', error)
  }
}

