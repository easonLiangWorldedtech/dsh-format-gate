import { describe, expect, it } from 'vitest'
import { genericGate, markdownGate, yamlGate } from '../src/rules.ts'
import type { GateOptions } from '../src/types.ts'

function options(severities: Record<string, 'warn' | 'error' | 'off'> = {}): GateOptions {
  return { severities, maxFindings: 100 }
}

describe('markdownGate', () => {
  it('reports an unclosed fence', () => {
    const findings = markdownGate('# Title\n\n```ts\nconst a = 1\n', options())
    expect(findings.map((finding) => finding.rule)).toContain('md-unclosed-fence')
    expect(findings[0].severity).toBe('error')
  })

  it('accepts a closed fence and flags heading jumps', () => {
    const source = '# Title\n\n```\nbody\n```\n\n### Deep\n'
    const findings = markdownGate(source, options())
    expect(findings.map((finding) => finding.rule)).toEqual(['md-heading-jump'])
  })

  it('flags trailing whitespace but keeps two-space hard breaks', () => {
    const findings = markdownGate('one   \ntwo  \nthree\n', options())
    expect(findings.map((finding) => finding.rule)).toEqual(['md-trailing-whitespace'])
    expect(findings[0].line).toBe(1)
  })

  it('flags CRLF line endings', () => {
    const findings = markdownGate('# a\r\n# b\r\n', options())
    expect(findings.map((finding) => finding.rule)).toContain('md-crlf')
  })

  it('drops a disabled rule', () => {
    const findings = markdownGate('# a\r\n', options({ 'md-crlf': 'off' }))
    expect(findings).toEqual([])
  })
})

describe('yamlGate', () => {
  it('reports parse errors', () => {
    const findings = yamlGate('a: [1, 2\n', options())
    expect(findings.some((finding) => finding.rule === 'yaml-parse' && finding.severity === 'error')).toBe(true)
  })

  it('reports duplicate mapping keys at their line', () => {
    const findings = yamlGate('a: 1\nb: 2\na: 3\n', options())
    const duplicate = findings.find((finding) => finding.rule === 'yaml-duplicate-key')
    expect(duplicate?.line).toBe(3)
  })

  it('reports tab indentation and a missing trailing newline', () => {
    const findings = yamlGate('a:\n\tb: 1', options())
    const rules = findings.map((finding) => finding.rule)
    expect(rules).toContain('yaml-trailing-newline')
    expect(rules).toContain('yaml-tab-indent')
    expect(rules).toContain('yaml-parse')
  })

  it('ignores tabs inside block scalar content', () => {
    const findings = yamlGate('a: |\n  b\tc\n', options())
    expect(findings).toEqual([])
  })
})

describe('genericGate', () => {
  it('reports a parse failure through prettier', async () => {
    const findings = await genericGate('{"a": 1', options(), 'json', ['parse', 'trailing-newline'], [])
    expect(findings.map((finding) => finding.rule)).toContain('parse')
  })

  it('accepts valid input', async () => {
    const findings = await genericGate('{"a": 1}\n', options(), 'json', ['parse', 'trailing-newline'], [])
    expect(findings).toEqual([])
  })
})
