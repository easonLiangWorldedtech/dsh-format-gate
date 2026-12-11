/** Config scope resolution over workspace, preset, and session mode. @module dsh-format-gate/scopes */

import { existsSync, statSync } from 'node:fs'
import { dirname, join, normalize, resolve } from 'node:path'
import { mergeConfigs } from './config.ts'
import type { PartialConfig, RootConfig } from './config.ts'

/** Scope inputs for one call. */
export interface ScopeInputs {
  /** Agent preset name, when resolvable. */
  preset?: string
  /** Session mode. */
  mode: 'plan' | 'execute'
  /** Workspace root of the target file, when a file is involved. */
  workspace?: string
}

/**
 * Resolve the effective config for one scope.
 * @param base - resolved defaults.
 * @param inputs - scope inputs.
 * @returns the effective config.
 */
export function effectiveConfig(base: RootConfig, inputs: ScopeInputs): RootConfig {
  const overrides: PartialConfig[] = []
  const preset =
    inputs.preset === undefined ? undefined : base.scopes.presets.find((entry) => entry.name === inputs.preset)
  if (preset?.config !== undefined) overrides.push(preset.config)
  const mode = base.scopes.modes.find((entry) => entry.mode === inputs.mode)
  if (mode?.config !== undefined) overrides.push(mode.config)
  if (inputs.workspace !== undefined) {
    const workspace = longestPrefix(base.scopes.workspaces, normalize(inputs.workspace))
    if (workspace?.config !== undefined) overrides.push(workspace.config)
  }
  return mergeConfigs(base, overrides)
}

/**
 * Drop trailing separators, keeping a bare drive root such as `C:` intact.
 * @param value - normalized absolute path.
 * @returns the path without a trailing separator.
 */
function stripTrailingSeparator(value: string): string {
  if (value.length <= 1) return value
  return value.replace(/[\\/]+$/, '') || '/'
}

/**
 * Find the longest configured workspace root containing the target.
 * @param entries - configured workspace entries.
 * @param target - normalized absolute path.
 * @returns the matching entry, or undefined.
 */
function longestPrefix(
  entries: readonly { root: string; config?: PartialConfig }[],
  target: string,
): { root: string; config?: PartialConfig } | undefined {
  let best: { root: string; config?: PartialConfig } | undefined
  let bestLength = -1
  const folded = process.platform === 'win32' ? target.toLowerCase() : target
  for (const entry of entries) {
    const root = stripTrailingSeparator(normalize(resolve(entry.root)))
    const compared = process.platform === 'win32' ? root.toLowerCase() : root
    const base = compared.endsWith('/') ? compared.slice(0, -1) : compared
    const contains =
      folded === base || folded.startsWith(base + '/') || folded.startsWith(base + '\\') || (base === '' && folded.startsWith('/'))
    if (!contains || root.length <= bestLength) continue
    best = { root: entry.root, config: entry.config }
    bestLength = root.length
  }
  return best
}

/**
 * Find the git root containing a file, or the file's directory when none exists.
 * @param target - absolute file or directory path.
 * @returns the containing root.
 */
export function workspaceRootOf(target: string): string {
  const absolute = resolve(target)
  const start = existsSync(absolute) && statSync(absolute).isDirectory() ? absolute : dirname(absolute)
  let current = start
  for (;;) {
    if (existsSync(join(current, '.git'))) return current
    const parent = dirname(current)
    if (parent === current) return start
    current = parent
  }
}
