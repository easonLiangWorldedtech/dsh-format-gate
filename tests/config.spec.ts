import { describe, expect, it } from 'vitest'
import { Config, fieldValue, resolveConfig, snapshotConfig, toAppliedConfig } from '../src/config.ts'

interface SchemaNode {
  meta?: { volatile?: boolean }
  dict?: Record<string, SchemaNode>
}

function field(name: string): SchemaNode {
  const root = Config as unknown as SchemaNode
  return root.dict?.[name] ?? {}
}

describe('config schema', () => {
  it('marks the tuning fields volatile so the Web settings form shows them', () => {
    for (const name of ['maxFileBytes', 'rules', 'formats', 'format', 'gate', 'scopes']) {
      expect(field(name).meta?.volatile).toBe(true)
    }
  })

  it('leaves mount-time fields non-volatile', () => {
    for (const name of ['enabled', 'toolName']) {
      expect(field(name).meta?.volatile).toBeFalsy()
    }
  })
})

describe('fieldValue', () => {
  it('reads a plain value', () => {
    expect(fieldValue(42)).toBe(42)
  })

  it('reads a live reference', () => {
    let value = 1
    const ref = { get: () => value }
    expect(fieldValue(ref)).toBe(1)
    value = 2
    expect(fieldValue(ref)).toBe(2)
  })
})

describe('snapshotConfig', () => {
  it('reads live fields at snapshot time', () => {
    const plain = resolveConfig({ rules: { 'md-crlf': 'error' } })
    const applied = toAppliedConfig(plain)
    expect(snapshotConfig(applied).rules['md-crlf']).toBe('error')
    expect(snapshotConfig(applied).maxFileBytes).toBe(1048576)
  })

  it('accepts a plain config as the applied config', () => {
    const plain = resolveConfig(undefined)
    expect(snapshotConfig(plain).toolName).toBe('format_gate')
  })
})
