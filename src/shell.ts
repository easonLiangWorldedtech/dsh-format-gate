/** Syntax gates for shell, PowerShell, and batch scripts, shared by files and inline tool payloads. @module dsh-format-gate/shell */

import { FindingCollector } from './rules.ts'
import type { FormatAdapter } from './types.ts'

/** One syntax issue found by a hand-written scanner. */
export interface ShellIssue {
  /** 1-based line of the issue. */
  readonly line?: number
  /** Model-facing explanation. */
  readonly message: string
}

interface Heredoc {
  readonly term: string
  readonly stripTabs: boolean
  readonly line: number
}

/**
 * Scan POSIX shell source for unterminated quotes, heredocs, substitutions, and continuations.
 * @param source - shell source.
 * @returns the issues found.
 */
export function checkShell(source: string): ShellIssue[] {
  const issues: ShellIssue[] = []
  const lines = source.split('\n')
  let quote: 'single' | 'double' | null = null
  let quoteLine = 0
  let heredoc: Heredoc | null = null
  let backticks = 0
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const lineNumber = index + 1
    if (heredoc !== null) {
      const candidate = heredoc.stripTabs ? line.replace(/^\t+/, '') : line
      if (candidate.trim() === heredoc.term) heredoc = null
      continue
    }
    let cursor = 0
    while (cursor < line.length) {
      const char = line[cursor]
      if (quote === 'single') {
        if (char === "'") quote = null
        cursor += 1
        continue
      }
      if (quote === 'double') {
        if (char === '\\') {
          cursor += 2
          continue
        }
        if (char === '"') quote = null
        else if (char === '`') backticks += 1
        cursor += 1
        continue
      }
      if (char === '\\') {
        cursor += 2
        continue
      }
      if (char === '`') {
        backticks += 1
        cursor += 1
        continue
      }
      if (char === '#' && quote === null && (cursor === 0 || /\s/.test(line[cursor - 1]))) break
      if (char === "'") {
        quote = 'single'
        quoteLine = lineNumber
        cursor += 1
        continue
      }
      if (char === '"') {
        if (quote === 'double') quote = null
        else if (quote === null) {
          quote = 'double'
          quoteLine = lineNumber
        }
        cursor += 1
        continue
      }
      if (char === '<' && line[cursor + 1] === '<') {
        const match = /^<<(-?)\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/.exec(line.slice(cursor))
        if (match !== null) {
          heredoc = { term: match[2], stripTabs: match[1] === '-', line: lineNumber }
          break
        }
      }
      cursor += 1
    }
  }
  if (quote === 'single') issues.push({ line: quoteLine, message: 'unterminated single quote' })
  else if (quote === 'double') issues.push({ line: quoteLine, message: 'unterminated double quote' })
  if (heredoc !== null) issues.push({ line: heredoc.line, message: "unterminated heredoc '" + heredoc.term + "'" })
  if (backticks % 2 === 1) issues.push({ message: 'unterminated backtick command substitution' })
  if (source.endsWith('\\') && !source.endsWith('\\\\'))
    issues.push({ line: lines.length, message: 'trailing line continuation at end of file' })
  return issues
}

/**
 * Scan PowerShell source for unterminated strings, here-strings, and unbalanced brackets.
 * @param source - PowerShell source.
 * @returns the issues found.
 */
export function checkPowerShell(source: string): ShellIssue[] {
  const issues: ShellIssue[] = []
  const lines = source.split('\n')
  let hereString: { term: string; line: number } | null = null
  let blockComment = false
  let quote: string | null = null
  let quoteLine = 0
  const stack: { char: string; line: number }[] = []
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const lineNumber = index + 1
    if (hereString !== null) {
      if (line.trim() === hereString.term) hereString = null
      continue
    }
    if (blockComment) {
      if (line.includes('#>')) blockComment = false
      continue
    }
    let cursor = 0
    while (cursor < line.length) {
      const char = line[cursor]
      if (quote !== null) {
        if (char === '`' && quote === '"') {
          cursor += 2
          continue
        }
        if (char === quote) quote = null
        cursor += 1
        continue
      }
      if (char === '`') {
        cursor += 2
        continue
      }
      if (char === '#' && (cursor === 0 || /\s/.test(line[cursor - 1]))) break
      if (char === '<' && line[cursor + 1] === '#') {
        const close = line.indexOf('#>', cursor + 2)
        if (close >= 0) {
          cursor = close + 2
          continue
        }
        blockComment = true
        cursor = line.length
        continue
      }
      if (
        char === '@' &&
        (cursor === 0 || /\s/.test(line[cursor - 1])) &&
        (line[cursor + 1] === '"' || line[cursor + 1] === "'") &&
        /^\s*$/.test(line.slice(cursor + 2))
      ) {
        hereString = { term: line[cursor + 1] + '@', line: lineNumber }
        cursor = line.length
        continue
      }
      if (char === '"' || char === "'") {
        quote = char
        quoteLine = lineNumber
        cursor += 1
        continue
      }
      if (char === '(' || char === '[' || char === '{') stack.push({ char, line: lineNumber })
      else if (char === ')' || char === ']' || char === '}') {
        const open = stack.pop()
        if (open === undefined || open.char !== pairs[char]) {
          issues.push({ line: lineNumber, message: 'unbalanced ' + char })
        }
      }
      cursor += 1
    }
    if (hereString !== null) continue
  }
  // PowerShell strings may span lines, so an unterminated quote is reported once, at EOF.
  if (quote !== null) issues.push({ line: quoteLine, message: 'unterminated string literal' })
  if (hereString !== null) issues.push({ line: hereString.line, message: 'unterminated here-string' })
  for (const open of stack.slice(0, 3)) issues.push({ line: open.line, message: "unclosed '" + open.char + "'" })
  return issues
}
/**
 * Scan batch source for unbalanced parenthesised blocks.
 * @param source - batch source.
 * @returns the issues found.
 */
export function checkBatch(source: string): ShellIssue[] {
  const issues: ShellIssue[] = []
  const lines = source.split('\n')
  let depth = 0
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const lineNumber = index + 1
    if (/^\s*(rem\b|::)/i.test(line)) continue
    if (/^\s*(echo|@echo)\b/i.test(line)) continue
    let quote = false
    let cursor = 0
    while (cursor < line.length) {
      const char = line[cursor]
      if (char === '"') {
        quote = !quote
        cursor += 1
        continue
      }
      if (char === '^') {
        cursor += 2
        continue
      }
      if (quote) {
        cursor += 1
        continue
      }
      if (char === '(') depth += 1
      else if (char === ')') {
        depth -= 1
        if (depth < 0) {
          issues.push({ line: lineNumber, message: 'closing parenthesis without an opening one' })
          depth = 0
        }
      }
      cursor += 1
    }
  }
  if (depth > 0) issues.push({ line: lines.length, message: 'unclosed parenthesis block' })
  return issues
}

/** One shell family the plugin gates. */
export interface ShellSpec {
  /** Adapter id reported as `language`. */
  readonly id: string
  /** Extensions the adapter claims. */
  readonly extensions: readonly string[]
  /** Rule id prefix. */
  readonly prefix: string
  /** Scanner for this family. */
  readonly check: (source: string) => ShellIssue[]
}

/** Shell families and their scanners, keyed by inline parser name. */
export const SHELL_SPECS: Record<string, ShellSpec> = {
  sh: { id: 'shell', extensions: ['sh', 'bash', 'zsh'], prefix: 'sh', check: checkShell },
  ps: { id: 'powershell', extensions: ['ps1', 'psm1', 'psd1'], prefix: 'ps', check: checkPowerShell },
  cmd: { id: 'batch', extensions: ['cmd', 'bat'], prefix: 'cmd', check: checkBatch },
}

/**
 * Build a gate-only adapter for one shell family.
 * @param kind - shell family (`sh`, `ps`, `cmd`).
 * @returns the adapter.
 */
export function shellAdapter(kind: 'sh' | 'ps' | 'cmd'): FormatAdapter {
  const spec = SHELL_SPECS[kind]
  return {
    id: spec.id,
    match: { extensions: spec.extensions },
    gate: (source, options) => {
      const collector = new FindingCollector(options)
      for (const issue of spec.check(source))
        collector.add(
          spec.prefix + '-parse',
          issue.message,
          issue.line === undefined ? undefined : { line: issue.line },
        )
      if (!source.endsWith('\n')) collector.add(spec.prefix + '-trailing-newline', 'file does not end with a newline')
      return collector.result().findings
    },
  }
}
