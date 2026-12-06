import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildCardMeta } from '../src/gate-tool.ts'
import { FormatGateTurnSummary, formatGateTurnDefinition, openLineOf } from '../src/client-turn.ts'

const startEvent = { type: 'turn/start', seq: 1, data: { turn: 7 } }

function resultEvent(turn: number, files: unknown[]) {
  return { type: 'tool/result', seq: 2, data: { turn, meta: { gate: 'format-gate', ok: false, files } } }
}

function file(path: string, overrides: Record<string, unknown> = {}) {
  return { path, language: 'typescript', status: 'ok', errors: 0, warnings: 0, formatted: false, changed: false, excerpt: [], findings: [], ...overrides }
}

function context(state: unknown) {
  return { key: 'formatGate', kind: 'formatGate', id: '7', matches: [], start: undefined, state, current: new Map() } as unknown as Record<string, unknown>
}

describe('formatGateTurnDefinition', () => {
  it('starts a turn and folds format_gate results', () => {
    expect(formatGateTurnDefinition.match(startEvent as never)).toEqual({ id: '7', role: 'start' })
    expect(formatGateTurnDefinition.match(resultEvent(7, [file('a.ts')]) as never)).toEqual({ id: '7', role: 'update' })
    expect(formatGateTurnDefinition.match({ type: 'tool/result', data: { meta: {} } } as never)).toBeNull()
  })

  it('keeps the excerpt range through the fold', () => {
    const call = { type: 'tool/call', seq: 3, data: { turn: 7, step: 1, callId: 'call-1', name: 'run_code', arguments: '{}' } }
    formatGateTurnDefinition.match(call as never)
    const dispatch = { type: 'tool/ptc-dispatch', seq: 4, data: { rootCallId: 'call-1', parentCallId: 'call-1', subCallId: 's', name: 'format_gate', isError: false, content: '', meta: { gate: 'format-gate', ok: false, files: [{ path: 'a.ts', language: 'typescript', status: 'ok', errors: 1, warnings: 0, formatted: false, changed: false, findings: [{ rule: 'js-parse', severity: 'error', line: 2, message: 'x' }], excerpt: [{ start: 1, line: 2, ranges: [{ column: 8, length: 1, severity: 'error' }], lines: ['a', 'b', 'c'] }] }] } } }
    const started = (formatGateTurnDefinition.start as never as (c: unknown, m: unknown) => { turn: number; files: Map<string, unknown> })(context(undefined), { event: { type: 'turn/start', data: { turn: 7 } } })
    const updated = (formatGateTurnDefinition.update as never as (c: unknown, m: unknown) => { files: Map<string, { excerpt: { ranges?: { column?: number; length?: number }[] }[] }> })({ ...context(started), state: started }, { event: dispatch })
    expect(updated.files.get('a.ts')?.excerpt[0]?.ranges?.[0]).toMatchObject({ column: 8, length: 1 })
  })

  it('attributes a PTC dispatch result to the turn of its parent call', () => {
    const call = { type: 'tool/call', seq: 3, data: { turn: 7, step: 1, callId: 'call-1', name: 'run_code', arguments: '{}' } }
    expect(formatGateTurnDefinition.match(call as never)).toBeNull()
    const dispatch = { type: 'tool/ptc-dispatch', seq: 4, data: { rootCallId: 'call-1', parentCallId: 'call-1', subCallId: 'sub-1', name: 'format_gate', isError: false, content: '', meta: { gate: 'format-gate', ok: false, files: [file('b.ts')] } } }
    expect(formatGateTurnDefinition.match(dispatch as never)).toEqual({ id: '7', role: 'update' })
    const orphan = { ...dispatch, data: { ...dispatch.data, rootCallId: 'call-2', parentCallId: 'call-2' } }
    expect(formatGateTurnDefinition.match(orphan as never)).toBeNull()
  })

  it('keeps the latest result per path', () => {
    const started = (formatGateTurnDefinition.start as never as (c: unknown, m: unknown, r: unknown) => { turn: number; files: Map<string, unknown> })(context(undefined), { event: startEvent }, {})
    expect(started.turn).toBe(7)
    const update = formatGateTurnDefinition.update as never as (c: unknown, m: unknown) => { turn: number; files: Map<string, unknown> }
    const first = update({ ...context(started), state: started }, { event: resultEvent(7, [file('a.ts', { errors: 1 })]) })
    expect(first.files.get('a.ts')).toMatchObject({ errors: 1 })
    const second = update({ ...context(first), state: first }, { event: resultEvent(7, [file('a.ts', { formatted: true, changed: true })]) })
    expect(second.files.get('a.ts')).toMatchObject({ formatted: true, changed: true, errors: 0 })
  })

  it('publishes turn data only when the turn touched files', () => {
    const build = formatGateTurnDefinition.buildLocationData as never as (c: unknown, scope: string) => { value?: { files: unknown[] } } | null
    const state = { turn: 7, files: new Map([['a.ts', file('a.ts')]]) }
    expect(build(context(state), 'step')).toBeNull()
    expect(build(context(state), 'turn')?.value?.files).toHaveLength(1)
    expect(build(context({ turn: 7, files: new Map() }), 'turn')).toBeNull()
  })
})

describe('FormatGateTurnSummary', () => {
  const owner = (files: unknown[]) => ({
    turn: { data: { get: (key: string) => (key === 'formatGate' ? { files } : undefined) } },
    seq: 1,
    openFile: () => undefined,
  }) as unknown as Record<string, unknown>

  it('renders the turn summary', () => {
    const html = renderToStaticMarkup(FormatGateTurnSummary({ ...owner([file('src/app.ts', { errors: 1, formatted: true, changed: true, excerpt: [{ start: 11, line: 12, ranges: [{ column: 8, length: 1, severity: 'error' }], lines: ['export const probe = {', '  a: 1 c: 3', '}'] }], findings: [{ rule: 'js-parse', severity: 'error', line: 12, message: "',' expected" }] })]), t: undefined } as never))
    expect(html).toContain('format gate')
    expect(html).toContain('blocked')
    expect(html).toContain('src/app.ts')
    expect(html).toContain('1 file(s)')
    expect(html).toContain('1 error(s)')
    expect(html).toContain('<details')
    expect(html).toContain('js-parse:12')
    expect(html).toContain('expected')
    expect(html).toContain('a: 1')
    expect(html).toContain('12 │')
  })

  it('localizes status findings and keeps parser messages', () => {
    const localized = { ...owner([
      file('missing.md', { findings: [{ rule: 'file-missing', severity: 'error', line: null, message: 'file does not exist' }] }),
      file('bad.ts', { errors: 1, findings: [{ rule: 'js-parse', severity: 'error', line: 3, message: "')' expected" }] }),
    ]), t: (key: string) => (key === 'msgFileMissing' ? '檔案不存在' : key) }
    const html = renderToStaticMarkup(FormatGateTurnSummary(localized as never))
    expect(html).toContain('檔案不存在')
    expect(html).toContain('expected')
  })

  it('opens the file at the first reported line', () => {
    expect(openLineOf(file('a.ts', { findings: [{ rule: 'js-parse', severity: 'error', line: 7, message: 'x' }] }) as never)).toBe(7)
    expect(openLineOf(file('b.ts') as never)).toBeUndefined()
  })

  it('highlights a legacy excerpt that still uses column and length', () => {
    const legacy = { ...owner([
      file('old.ts', { errors: 1, excerpt: [{ start: 1, line: 2, column: 8, length: 1, lines: ['a {', '  b c', '}'] }], findings: [{ rule: 'js-parse', severity: 'error', line: 2, message: 'x' }] }),
    ]), t: undefined }
    const html = renderToStaticMarkup(FormatGateTurnSummary(legacy as never))
    expect(html).toContain('color-mix')
    expect(html).toContain('inset 0 0 0 1px')
  })

  it('renders nothing without a turn result', () => {
    expect(FormatGateTurnSummary({ ...owner([]), t: undefined } as never)).toBeNull()
  })
})

describe('buildCardMeta', () => {
  it('marks the metadata for the client turn summary', () => {
    const meta = buildCardMeta({ ok: true, truncated: false, summary: { files: 0, errors: 0, warnings: 0 }, files: [] } as never)
    expect(meta.gate).toBe('format-gate')
  })
})
