/** Zero-dependency glob exclusion matcher for post-write formatting. @module dsh-format-gate/exclude */

import { relative } from 'node:path'

/**
 * Convert a POSIX glob (`**`, `*`, `?`) into a RegExp.
 * @param pattern - glob pattern.
 * @param ignoreCase - whether matching is case-insensitive.
 * @returns compiled RegExp.
 */
function globToRegExp(pattern: string, ignoreCase: boolean): RegExp {
  const normalized = pattern.replace(/\\/g, '/').replace(/^\.\//, '')
  let regex = '^'
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]!
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') {
          regex += '(?:.*/)?'
          i += 2
        } else {
          regex += '.*'
          i += 1
        }
      } else {
        regex += '[^/]*'
      }
    } else if (ch === '?') {
      regex += '[^/]'
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      regex += '\\' + ch
    } else {
      regex += ch
    }
  }
  regex += '$'
  return new RegExp(regex, ignoreCase ? 'i' : '')
}

/**
 * Check whether a target path matches any configured `format.exclude` glob pattern.
 * @param filePath - raw tool argument path.
 * @param resolvedPath - absolute path on disk.
 * @param workspaceRoot - active workspace root.
 * @param patterns - configured glob patterns.
 * @returns true when auto-formatting should be skipped for this file.
 */
export function isExcludedPath(
  filePath: string,
  resolvedPath: string,
  workspaceRoot: string,
  patterns: readonly string[],
): boolean {
  if (patterns.length === 0) return false
  const ignoreCase = process.platform === 'win32'
  const candidates = new Set<string>()
  const rawPosix = filePath.replace(/\\/g, '/').replace(/^\.\//, '')
  candidates.add(rawPosix)

  const resolvedPosix = resolvedPath.replace(/\\/g, '/')
  candidates.add(resolvedPosix)

  const rel = relative(workspaceRoot, resolvedPath).replace(/\\/g, '/')
  if (rel.length > 0 && !rel.startsWith('..') && !rel.includes(':')) {
    candidates.add(rel)
  }

  const slash = resolvedPosix.lastIndexOf('/')
  const basename = slash === -1 ? resolvedPosix : resolvedPosix.slice(slash + 1)

  for (const rawPattern of patterns) {
    const trimmed = rawPattern.trim()
    if (trimmed.length === 0) continue
    const matcher = globToRegExp(trimmed, ignoreCase)
    const hasSlash = trimmed.includes('/') || trimmed.includes('\\')
    if (!hasSlash && matcher.test(basename)) return true
    for (const candidate of candidates) {
      if (matcher.test(candidate)) return true
    }
  }
  return false
}
