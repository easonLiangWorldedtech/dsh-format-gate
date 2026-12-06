import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { cardView, FormatGateCard, FormatGateSection, FormatGateSettingsCard } from '../src/client.ts'

const resultRecord = {
  phase: 'result',
  meta: {
    ok: false,
    files: [
      {
        path: 'a.md',
        language: 'markdown',
        status: 'ok',
        errors: 1,
        warnings: 0,
        formatted: false,
        changed: false,
        findings: [{ rule: 'md-unclosed-fence', severity: 'error', line: 5, message: 'code fence never closes' }],
      },
      {
        path: 'missing.md',
        language: 'unknown',
        status: 'missing',
        errors: 1,
        warnings: 0,
        formatted: false,
        changed: false,
        findings: [{ rule: 'file-missing', severity: 'error', line: null, message: 'file does not exist' }],
      },
    ],
  },
  content: [],
}

describe('cardView', () => {
  it('marks a failed call as an error with the tool message', () => {
    const view = cardView({
      phase: 'result',
      isError: true,
      error: { message: 'invalid output: excerpt' },
      content: [{ type: 'text', text: 'invalid output: excerpt' }],
    })
    expect(view.ok).toBe(false)
    expect(view.failed).toBe(true)
    expect(view.fallbackText).toBe('invalid output: excerpt')
  })

  it('reads file rows and the pass flag from result metadata', () => {
    const view = cardView(resultRecord)
    expect(view.ok).toBe(false)
    expect(view.files.map((file) => file.status)).toEqual(['ok', 'missing'])
    expect(view.fallbackText).toBeNull()
  })

  it('falls back to result text when metadata is absent', () => {
    const view = cardView({ phase: 'result', content: [{ type: 'text', text: 'format-gate: 1 file(s)' }] })
    expect(view.files).toEqual([])
    expect(view.fallbackText).toBe('format-gate: 1 file(s)')
  })

  it('reads pending paths from start-phase arguments', () => {
    const view = cardView({ phase: 'start', argsRaw: JSON.stringify({ paths: ['x.md', 'y.yaml'] }) })
    expect(view.pendingPaths).toEqual(['x.md', 'y.yaml'])
    expect(view.ok).toBeNull()
  })

  it('ignores malformed arguments without throwing', () => {
    expect(cardView({ phase: 'start', argsRaw: '{"paths": [' }).pendingPaths).toEqual([])
  })
})

describe('FormatGateCard', () => {
  it('renders file rows, counts, and findings', () => {
    const html = renderToStaticMarkup(FormatGateCard({ phase: 'result', block: resultRecord }))
    expect(html).toContain('format gate')
    expect(html).toContain('blocked')
    expect(html).toContain('a.md')
    expect(html).toContain('missing')
    expect(html).toContain('md-unclosed-fence:5')
    expect(html).toContain('2 file(s)')
    expect(html).toContain('2 error(s)')
    expect(html).toContain('0 warning(s)')
  })

  it('renders nothing without a block', () => {
    expect(FormatGateCard({})).toBeNull()
  })

  it('renders the settings card from the Host form', () => {
    const form = {
      state: {
        status: 'ready',
        writable: true,
        revision: 3,
        value: {
          maxFileBytes: 2048,
          rules: { 'md-crlf': 'error' },
          format: { enabled: true, printWidth: 100, tabWidth: 2 },
          gate: { onToolCalls: true, formatOnWrite: false, on: { error: 'ask', warn: 'ignore' } },
          scopes: { presets: [], modes: [], workspaces: [] },
        },
      },
      mutate: async () => true,
    }
    const html = renderToStaticMarkup(FormatGateSettingsCard({ view: 'page', form }))
    expect(html).toContain('Largest file (bytes)')
    expect(html).toContain('Check write and edit payloads')
    expect(html).toContain('Advanced: scope overrides (JSON)')
    expect(html).not.toContain('Add format')
    expect(html).not.toContain('Add format')
    expect(html).toContain('Shell')
    expect(html).toContain('Inline gating')
    expect(html).toContain('run_code')
    const summary = renderToStaticMarkup(FormatGateSettingsCard({ view: 'summary', form }))
    expect(summary).toContain('gate on')
    expect(summary).toContain('1 rule override')
  })

  it('renders the settings-panel section from the bound mirror hook', () => {
    const snapshot = {
      status: 'ready',
      writable: true,
      revision: 1,
      value: {
        maxFileBytes: 4096,
        rules: {},
        format: { enabled: true, printWidth: 90, tabWidth: 2 },
        gate: { onToolCalls: false, formatOnWrite: true, on: { error: 'deny', warn: 'ignore' } },
        scopes: { presets: [], modes: [], workspaces: [] },
      },
    }
    const useConfigForm = (select: (state: typeof snapshot) => unknown): unknown => select(snapshot)
    const html = renderToStaticMarkup(
      FormatGateSection({ mutate: async () => true, useConfigForm: useConfigForm as never }),
    )
    expect(html).toContain('Largest file (bytes)')
    expect(html).toContain('Format the file after a successful write or edit')
    expect(html).toContain('Hidden characters')
  })
})
