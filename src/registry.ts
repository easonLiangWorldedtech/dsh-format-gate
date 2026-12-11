/** Adapter registry exposed as `ctx.formatGate`. @module dsh-format-gate/registry */

import type { FormatAdapter } from './types.ts'

/** Registry handle shared by the tool and the tool-call listeners. */
export interface FormatGateRegistry {
  /**
   * Register an adapter; returns a disposer. Duplicate extensions throw.
   * @param adapter - the adapter to register.
   * @returns the disposer.
   */
  registerAdapter(adapter: FormatAdapter): () => void
  /**
   * Resolve the most specific adapter claiming a path.
   * @param path - file path.
   * @returns the adapter, or undefined when no extension matches.
   */
  resolve(path: string): FormatAdapter | undefined
  /**
   * @returns registered adapters in registration order.
   */
  list(): readonly FormatAdapter[]
}

/**
 * Extract a lowercase extension without the dot.
 * @param target - file path.
 * @returns the extension, or the empty string.
 */
function extensionOf(target: string): string {
  const normalized = target.replace(/\\/g, '/')
  const name = normalized.slice(normalized.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
}

/**
 * Create the adapter registry.
 * @returns the registry handle.
 */
/**
 * Normalize one configured extension.
 * @param extension - extension with or without a dot, any case.
 * @returns the lowercase extension without a dot.
 */
function normalizeExtension(extension: string): string {
  return extension.replace(/^\./, '').toLowerCase()
}

export function createRegistry(): FormatGateRegistry {
  const adapters: FormatAdapter[] = []
  const claimed = new Map<string, string>()
  const normalizedAdapters = new Map<FormatAdapter, readonly string[]>()
  return {
    registerAdapter(adapter) {
      const extensions = adapter.match.extensions.map(normalizeExtension)
      for (const extension of extensions) {
        const owner = claimed.get(extension)
        if (owner !== undefined)
          throw new Error(`format-gate: extension ".${extension}" is claimed by both "${owner}" and "${adapter.id}"`)
      }
      for (const extension of extensions) claimed.set(extension, adapter.id)
      adapters.push(adapter)
      normalizedAdapters.set(adapter, extensions)
      let disposed = false
      return () => {
        if (disposed) return
        disposed = true
        const index = adapters.indexOf(adapter)
        if (index !== -1) adapters.splice(index, 1)
        normalizedAdapters.delete(adapter)
        for (const extension of extensions)
          if (claimed.get(extension) === adapter.id) claimed.delete(extension)
      }
    },
    resolve(target) {
      const extension = normalizeExtension(extensionOf(target))
      if (extension === '') return undefined
      let best: FormatAdapter | undefined
      let bestLength = -1
      for (const adapter of adapters) {
        if (!(normalizedAdapters.get(adapter) ?? []).includes(extension)) continue
        if (extension.length <= bestLength) continue
        best = adapter
        bestLength = extension.length
      }
      return best
    },
    list() {
      return [...adapters]
    },
  }
}
