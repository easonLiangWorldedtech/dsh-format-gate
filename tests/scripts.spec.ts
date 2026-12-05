import { describe, expect, it } from 'vitest'
import {
  cssAdapter,
  htmlAdapter,
  javascriptAdapter,
  jsonAdapter,
  jsoncAdapter,
  typescriptAdapter,
} from '../src/adapters.ts'
import { createRegistry } from '../src/registry.ts'

const options = { severities: {}, maxFindings: 20 }

describe('built-in adapters', () => {
  it('reports a js parse error with the js-parse rule', async () => {
    const findings = await javascriptAdapter().gate('const x = ;\n', options)
    expect(findings.map((finding) => finding.rule)).toContain('js-parse')
  })

  it('reports a missing final newline for scripts', async () => {
    const findings = await javascriptAdapter().gate('const x = 1', options)
    expect(findings.map((finding) => finding.rule)).toContain('js-trailing-newline')
  })

  it('formats scripts with babel', async () => {
    const output = await javascriptAdapter().format?.('const x={a:1}\n', { printWidth: 80, tabWidth: 2 })
    expect(output).toContain('const x = { a: 1 };')
  })

  it('parses and formats JSON, CSS, and HTML', async () => {
    const broken = await jsonAdapter().gate('{"a": }\n', options)
    expect(broken.map((finding) => finding.rule)).toContain('json-parse')
    const css = await cssAdapter().format?.('.a{color:red}', { printWidth: 80, tabWidth: 2 })
    expect(css).toContain('color: red;')
    const html = await htmlAdapter().format?.('<div></div>', { printWidth: 80, tabWidth: 2 })
    expect(html).toContain('<div></div>')
  })

  it('resolves every built-in extension', () => {
    const registry = createRegistry()
    for (const adapter of [
      javascriptAdapter(),
      typescriptAdapter(),
      jsonAdapter(),
      jsoncAdapter(),
      cssAdapter(),
      htmlAdapter(),
    ])
      registry.registerAdapter(adapter)
    expect(registry.resolve('a.ts')?.id).toBe('typescript')
    expect(registry.resolve('a.jsx')?.id).toBe('javascript')
    expect(registry.resolve('c.jsonc')?.id).toBe('jsonc')
    expect(registry.resolve('d.css')?.id).toBe('css')
    expect(registry.resolve('e.html')?.id).toBe('html')
  })
})
