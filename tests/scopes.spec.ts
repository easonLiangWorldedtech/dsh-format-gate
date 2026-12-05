import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.ts'
import { effectiveConfig, workspaceRootOf } from '../src/scopes.ts'

const created: string[] = []

function tempDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'format-gate-scope-'))
  created.push(directory)
  return directory
}

afterEach(() => {
  while (created.length > 0) {
    const directory = created.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

describe('effectiveConfig', () => {
  it('applies defaults < preset < mode < workspace', () => {
    const root = tempDirectory()
    const base = resolveConfig({
      rules: { 'md-unclosed-fence': 'error' },
      scopes: {
        presets: [{ name: 'creator', config: { rules: { 'md-crlf': 'error' } } }],
        modes: [{ mode: 'plan', config: { rules: { 'md-crlf': 'off' } } }],
        workspaces: [{ root, config: { rules: { 'md-crlf': 'warn' } } }],
      },
    })
    const effective = effectiveConfig(base, { preset: 'creator', mode: 'plan', workspace: join(root, 'src') })
    expect(effective.rules['md-crlf']).toBe('warn')
    expect(effective.rules['md-unclosed-fence']).toBe('error')
  })

  it('picks the longest matching workspace root', () => {
    const outer = tempDirectory()
    const inner = join(outer, 'packages')
    mkdirSync(inner, { recursive: true })
    const base = resolveConfig({
      scopes: {
        workspaces: [
          { root: outer, config: { enabled: true } },
          { root: inner, config: { toolName: 'inner_tool' } },
        ],
      },
    })
    const effective = effectiveConfig(base, { mode: 'execute', workspace: join(inner, 'a.ts') })
    expect(effective.toolName).toBe('inner_tool')
  })

  it('leaves unmatched scopes inert', () => {
    const base = resolveConfig({ scopes: { presets: [{ name: 'other', config: { toolName: 'x' } }] } })
    expect(effectiveConfig(base, { preset: 'creator', mode: 'execute' }).toolName).toBe('format_gate')
  })

  it('merges nested gate and format fields', () => {
    const base = resolveConfig({
      scopes: { modes: [{ mode: 'plan', config: { gate: { formatOnWrite: true } } }] },
    })
    const effective = effectiveConfig(base, { mode: 'plan' })
    expect(effective.gate.formatOnWrite).toBe(true)
    expect(effective.gate.onToolCalls).toBe(false)
    expect(effective.gate.on.error).toBe('deny')
  })
})

describe('workspaceRootOf', () => {
  it('finds the containing git root', () => {
    const root = tempDirectory()
    mkdirSync(join(root, '.git'), { recursive: true })
    mkdirSync(join(root, 'nested', 'deeper'), { recursive: true })
    const file = join(root, 'nested', 'deeper', 'a.md')
    writeFileSync(file, '# a\n')
    expect(workspaceRootOf(file)).toBe(root)
  })

  it('falls back to the file directory without a git root', () => {
    const root = tempDirectory()
    const file = join(root, 'a.md')
    writeFileSync(file, '# a\n')
    expect(workspaceRootOf(file)).toBe(root)
  })
})

