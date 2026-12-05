import { describe, expect, it } from 'vitest'
import { createRegistry } from '../src/registry.ts'
import type { FormatAdapter } from '../src/types.ts'

function adapter(id: string, extensions: string[]): FormatAdapter {
  return { id, match: { extensions }, gate: () => [] }
}

describe('createRegistry', () => {
  it('resolves the most specific extension', () => {
    const registry = createRegistry()
    registry.registerAdapter(adapter('short', ['md']))
    registry.registerAdapter(adapter('long', ['markdown']))
    expect(registry.resolve('a.md')?.id).toBe('short')
    expect(registry.resolve('a.markdown')?.id).toBe('long')
    expect(registry.resolve('a.txt')).toBeUndefined()
    expect(registry.resolve('no-extension')).toBeUndefined()
  })

  it('rejects a duplicate extension claim', () => {
    const registry = createRegistry()
    registry.registerAdapter(adapter('one', ['md']))
    expect(() => registry.registerAdapter(adapter('two', ['md']))).toThrow('claimed by both')
  })

  it('unregisters through the returned disposer', () => {
    const registry = createRegistry()
    const dispose = registry.registerAdapter(adapter('one', ['md']))
    dispose()
    dispose()
    expect(registry.list()).toEqual([])
    expect(registry.resolve('a.md')).toBeUndefined()
    registry.registerAdapter(adapter('two', ['md']))
    expect(registry.resolve('a.md')?.id).toBe('two')
  })

  it('keeps registration order', () => {
    const registry = createRegistry()
    registry.registerAdapter(adapter('one', ['md']))
    registry.registerAdapter(adapter('two', ['yaml']))
    expect(registry.list().map((entry) => entry.id)).toEqual(['one', 'two'])
  })
})
