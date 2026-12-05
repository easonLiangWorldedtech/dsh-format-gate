import { describe, expect, it } from 'vitest'
import { javascriptAdapter, typescriptAdapter } from '../src/adapters.ts'
import { createRegistry } from '../src/registry.ts'

const options = { severities: {}, maxFindings: 20 }

describe('script adapters', () => {
  it('reports a parse error with the js-parse rule', async () => {
    const findings = await javascriptAdapter().gate('const x = ;\n', options)
    expect(findings.map(finding => finding.rule)).toContain('js-parse')
  })

  it('reports a missing final newline', async () => {
    const findings = await javascriptAdapter().gate('const x = 1', options)
    expect(findings.map(finding => finding.rule)).toContain('js-trailing-newline')
  })

  it('formats with the babel parser', async () => {
    const output = await javascriptAdapter().format?.('const x={a:1}\n', { printWidth: 80, tabWidth: 2 })
    expect(output).toContain('const x = { a: 1 };')
  })

  it('resolves script extensions to their adapters', () => {
    const registry = createRegistry()
    registry.registerAdapter(javascriptAdapter())
    registry.registerAdapter(typescriptAdapter())
    expect(registry.resolve('a.ts')?.id).toBe('typescript')
    expect(registry.resolve('a.tsx')?.id).toBe('typescript')
    expect(registry.resolve('a.jsx')?.id).toBe('javascript')
  })
})
