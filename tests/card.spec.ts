import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { cardView, FormatGateCard } from '../src/client.ts'

const resultRecord = {
  phase: 'result',
  meta: {
    ok: false,
    files: [
      { path: 'a.md', language: 'markdown', status: 'ok', errors: 1, warnings: 0, formatted: false, changed: false, findings: [{ rule: 'md-unclosed-fence', severity: 'error', line: 5, message: 'code fence never closes' }] },
      { path: 'missing.md', language: 'unknown', status: 'missing', errors: 1, warnings: 0, formatted: false, changed: false, findings: [{ rule: 'file-missing', severity: 'error', line: null, message: 'file does not exist' }] },
    ],
  },
  content: [],
}

describe('cardView', () => {
  it('reads file rows and the pass flag from result metadata', () => {
    const view = cardView(resultRecord)
    expect(view.ok).toBe(false)
    expect(view.files.map(file => file.status)).toEqual(['ok', 'missing'])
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
    expect(html).toContain('2 file(s), 2 error(s), 0 warning(s)')
  })

  it('renders nothing without a block', () => {
    expect(FormatGateCard({})).toBeNull()
  })
})
