import { describe, expect, it } from 'vitest'
import { hiddenCharFindings } from '../src/hidden-chars.ts'
import type { GateOptions } from '../src/types.ts'

function options(severities: Record<string, 'warn' | 'error' | 'off'> = {}): GateOptions {
  return { severities, maxFindings: 100 }
}

describe('hiddenCharFindings', () => {
  it('flags a leading BOM', () => {
    const findings = hiddenCharFindings('\uFEFF# title\n', options())
    expect(findings).toEqual([
      { rule: 'hidden-bom', severity: 'warn', line: 1, column: 1, message: 'U+FEFF byte-order mark' },
    ])
  })

  it('flags zero-width characters and soft hyphens', () => {
    const findings = hiddenCharFindings('a\u200Bb\u00ADc\n', options())
    expect(findings.map((finding) => finding.rule)).toEqual(['hidden-zero-width', 'hidden-zero-width'])
    expect(findings[0].message).toContain('U+200B')
    expect(findings[0].severity).toBe('error')
  })

  it('flags bidi controls and non-breaking spaces', () => {
    const findings = hiddenCharFindings('a\u202Eb\u00A0c\n', options())
    expect(findings.map((finding) => finding.rule)).toEqual(['hidden-bidi', 'hidden-nbsp'])
  })

  it('flags control characters but not tab, CR, or LF', () => {
    const findings = hiddenCharFindings('a\u0001b\tc\r\nd\n', options())
    expect(findings.map((finding) => finding.rule)).toEqual(['hidden-controls'])
    expect(findings[0].line).toBe(1)
    expect(findings[0].column).toBe(2)
  })

  it('honors configured severities and disabled rules', () => {
    const error = hiddenCharFindings('a\u200Bb\n', options({ 'hidden-zero-width': 'error' }))
    expect(error[0].severity).toBe('error')
    const off = hiddenCharFindings('a\u200Bb\n', options({ 'hidden-zero-width': 'off' }))
    expect(off).toEqual([])
  })
})
