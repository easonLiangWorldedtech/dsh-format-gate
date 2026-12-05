/** Browser half of dsh-format-gate: the dedicated format_gate tool card. @module dsh-format-gate/client */

import { createElement, type ChangeEvent, type ComponentType, type ReactElement } from 'react'
import type { Context } from '@deepseek-ai/cordis'
// Type-only: brings the client ctx.slots service and the slot declarations into the program.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'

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
  // Diagnostic breadcrumbs: the Web console shows whether the client half mounted.
  console.info('[dsh-format-gate] client apply')
  try {
    ctx.slots.inject('tool.call.toolview', () => {
      console.info('[dsh-format-gate] tool.call.toolview declared')
      return ctx.slots.register(
        { name: 'tool.call.toolview', key: 'format_gate' },
        FormatGateCard as unknown as ComponentType<never>,
      )
    })
    // The row the bundle declares gains a configure control on the bundle page.
    ctx.slots.inject('plugins.row.config', () => {
      console.info('[dsh-format-gate] plugins.row.config declared')
      return ctx.slots.register(
        { name: 'plugins.row.config', key: 'dsh-format-gate#format-gate' },
        FormatGateSettingsCard as unknown as ComponentType<never>,
      )
    })
    // The settings panel gets its own page, independent of the plugin-manager row ledger.
    // The settings service may mount after this plugin, so wait for it instead of failing.
    ctx.inject(['configForms'], (inner: Context & { configForms: { get(ns: string): ConfigFormLike | undefined } }) => {
      console.info('[dsh-format-gate] configForms ready')
      const configForm = inner.configForms.get('format-gate')
      if (configForm === undefined) {
        console.warn('[dsh-format-gate] configForms has no format-gate namespace')
        return
      }
      inner.slots.inject('settings.section', () => {
        console.info('[dsh-format-gate] settings.section declared')
        return inner.slots.register({
          name: 'settings.section',
          id: 'format-gate',
          order: 30,
          label: () => 'Format gate',
          inject: () => ({
            mutate: (ops: readonly SettingsOp[], revision?: number) => configForm.mutate(ops, revision),
            hooks: { configForm },
          }),
        }, FormatGateSection as unknown as ComponentType<never>)
      })
    })
  } catch (error) {
    console.error('[dsh-format-gate] client apply failed', error)
  }
}

/** The Host-owned form the Plugins page passes to a row configuration entry. */
interface SettingsFormState {
  readonly status?: string
  readonly value?: unknown
  readonly revision?: number
  readonly writable?: boolean
}

interface SettingsOp { op: 'set'; path: string[]; value: unknown }

interface SettingsForm {
  readonly state: SettingsFormState
  mutate(ops: readonly SettingsOp[], expectedRevision?: number): Promise<boolean>
}

/** Props of the row configuration entry. */
interface SettingsCardProps {
  readonly view?: 'summary' | 'page'
  readonly form?: SettingsForm | undefined
}

function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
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
    'max ' + String(value.maxFileBytes ?? '?') + ' bytes',
    format.enabled === false ? 'formatting disabled' : 'formatting enabled',
  ].join(', ')
}

function fieldRow(label: string, control: ReactElement): ReactElement {
  return createElement('label', { style: { alignItems: 'center', display: 'grid', gap: 6, gridTemplateColumns: '260px 1fr' } },
    createElement('span', { style: { opacity: 0.85 } }, label),
    control,
  )
}

function numberField(label: string, value: unknown, onCommit: (next: number) => void): ReactElement {
  return fieldRow(label, createElement('input', {
    type: 'number',
    defaultValue: typeof value === 'number' ? String(value) : '',
    onBlur: (event: ChangeEvent<HTMLInputElement>) => {
      const next = Number(event.currentTarget.value)
      if (Number.isFinite(next) && next > 0) onCommit(next)
    },
    style: { maxWidth: 200 },
  }))
}

function checkboxField(label: string, checked: boolean, onCommit: (next: boolean) => void): ReactElement {
  return fieldRow(label, createElement('input', {
    type: 'checkbox',
    checked,
    onChange: (event: ChangeEvent<HTMLInputElement>) => { onCommit(event.currentTarget.checked) },
  }))
}

function selectField(label: string, options: readonly string[], value: string, onCommit: (next: string) => void): ReactElement {
  return fieldRow(label, createElement('select', {
    value,
    onChange: (event: ChangeEvent<HTMLSelectElement>) => { onCommit(event.currentTarget.value) },
    style: { maxWidth: 200 },
  }, options.map(option => createElement('option', { key: option, value: option }, option))))
}

function textField(label: string, text: string, onCommit: (next: string) => void): ReactElement {
  return fieldRow(label, createElement('textarea', {
    defaultValue: text,
    rows: 6,
    spellCheck: false,
    onBlur: (event: ChangeEvent<HTMLTextAreaElement>) => { onCommit(event.currentTarget.value) },
    style: { fontFamily: 'ui-monospace, monospace', fontSize: 11, width: '100%' },
  }))
}

/**
 * The format-gate row configuration: the volatile fields the settings service projects.
 * @param props - view mode and the Host-owned form.
 * @returns the settings entry for summary or page view.
 */
export function FormatGateSettingsCard(props: SettingsCardProps): ReactElement | null {
  const form = props.form
  if (props.view === 'summary') return createElement('span', null, summaryLine(form))
  if (form === undefined) return null
  const state = form.state
  if (state.status === 'loading') return createElement('div', { style: { opacity: 0.7 } }, 'Loading configuration...')
  if (state.status === 'unavailable' || state.writable === false) {
    return createElement('div', { style: { opacity: 0.7 } }, 'This profile does not accept configuration writes.')
  }
  const value = asObject(state.value) ?? {}
  const format = asObject(value.format) ?? {}
  const gate = asObject(value.gate) ?? {}
  const on = asObject(gate.on) ?? {}
  const submit = (path: string[], next: unknown): void => {
    void form.mutate([{ op: 'set', path, value: next }], state.revision)
  }
  const submitJson = (path: string[], text: string): void => {
    try { submit(path, JSON.parse(text)) } catch { /* invalid JSON stays local until the next valid edit */ }
  }
  return createElement('div', { style: { display: 'grid', gap: 8, fontSize: 12 } },
    numberField('Max file bytes', value.maxFileBytes, next => { submit(['maxFileBytes'], next) }),
    checkboxField('Allow auto-format (format.enabled)', format.enabled !== false, next => { submit(['format', 'enabled'], next) }),
    numberField('Print width', format.printWidth, next => { submit(['format', 'printWidth'], next) }),
    numberField('Tab width', format.tabWidth, next => { submit(['format', 'tabWidth'], next) }),
    checkboxField('Gate write/edit payloads (gate.onToolCalls)', gate.onToolCalls === true, next => { submit(['gate', 'onToolCalls'], next) }),
    checkboxField('Format after write/edit (gate.formatOnWrite)', gate.formatOnWrite === true, next => { submit(['gate', 'formatOnWrite'], next) }),
    selectField('Gate errors', ['deny', 'ask'], typeof on.error === 'string' ? on.error : 'deny', next => { submit(['gate', 'on', 'error'], next) }),
    selectField('Gate warnings', ['ignore', 'ask'], typeof on.warn === 'string' ? on.warn : 'ignore', next => { submit(['gate', 'on', 'warn'], next) }),
    textField('Rules (JSON)', JSON.stringify(asObject(value.rules) ?? {}, null, 2), text => { submitJson(['rules'], text) }),
    textField('Scopes (JSON)', JSON.stringify(asObject(value.scopes) ?? { presets: [], modes: [], workspaces: [] }, null, 2), text => { submitJson(['scopes'], text) }),
  )
}


/** Snapshot shape the settings mirror publishes for one namespace. */
interface SettingsSnapshot {
  readonly status?: string
  readonly value?: unknown
  readonly revision?: number
  readonly writable?: boolean
}

interface ConfigFormLike {
  getSnapshot(): SettingsSnapshot
  subscribe(listener: () => void): () => void
  mutate(ops: readonly SettingsOp[], expectedRevision?: number): Promise<boolean>
}

interface SectionProps {
  readonly mutate?: (ops: readonly SettingsOp[], revision?: number) => Promise<boolean> | undefined
  readonly useConfigForm?: (<T>(select: (snapshot: SettingsSnapshot) => T) => T) | undefined
}

/**
 * The settings-panel section: the same fields the row page renders, bound straight to the settings mirror.
 * @param props - the Host form callback and the bound snapshot hook.
 * @returns the section body, or a status line before the mirror answers.
 */
export function FormatGateSection(props: SectionProps): ReactElement | null {
  const mutate = props.mutate
  const useConfigForm = props.useConfigForm
  if (mutate === undefined || useConfigForm === undefined) return null
  const state = useConfigForm(snapshot => snapshot)
  if (state.status === 'loading') return createElement('div', { style: { opacity: 0.7 } }, 'Loading configuration...')
  if (state.status === 'unavailable' || state.writable === false) {
    return createElement('div', { style: { opacity: 0.7 } }, 'This profile does not accept configuration writes.')
  }
  const value = asObject(state.value) ?? {}
  const format = asObject(value.format) ?? {}
  const gate = asObject(value.gate) ?? {}
  const on = asObject(gate.on) ?? {}
  const submit = (path: string[], next: unknown): void => {
    void mutate([{ op: 'set', path, value: next }], state.revision)
  }
  const submitJson = (path: string[], text: string): void => {
    try { submit(path, JSON.parse(text)) } catch { /* invalid JSON stays local until the next valid edit */ }
  }
  return createElement('div', { style: { display: 'grid', gap: 8, fontSize: 12 } },
    numberField('Max file bytes', value.maxFileBytes, next => { submit(['maxFileBytes'], next) }),
    checkboxField('Allow auto-format (format.enabled)', format.enabled !== false, next => { submit(['format', 'enabled'], next) }),
    numberField('Print width', format.printWidth, next => { submit(['format', 'printWidth'], next) }),
    numberField('Tab width', format.tabWidth, next => { submit(['format', 'tabWidth'], next) }),
    checkboxField('Gate write/edit payloads (gate.onToolCalls)', gate.onToolCalls === true, next => { submit(['gate', 'onToolCalls'], next) }),
    checkboxField('Format after write/edit (gate.formatOnWrite)', gate.formatOnWrite === true, next => { submit(['gate', 'formatOnWrite'], next) }),
    selectField('Gate errors', ['deny', 'ask'], typeof on.error === 'string' ? on.error : 'deny', next => { submit(['gate', 'on', 'error'], next) }),
    selectField('Gate warnings', ['ignore', 'ask'], typeof on.warn === 'string' ? on.warn : 'ignore', next => { submit(['gate', 'on', 'warn'], next) }),
    textField('Rules (JSON)', JSON.stringify(asObject(value.rules) ?? {}, null, 2), text => { submitJson(['rules'], text) }),
    textField('Scopes (JSON)', JSON.stringify(asObject(value.scopes) ?? { presets: [], modes: [], workspaces: [] }, null, 2), text => { submitJson(['scopes'], text) }),
  )
}

