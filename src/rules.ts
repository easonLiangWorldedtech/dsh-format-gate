/** Built-in gate rules for Markdown, YAML, hidden characters, and report status. @module dsh-format-gate/rules */

import { isMap, isScalar, isSeq, parseDocument } from 'yaml'
import { formatWithPrettier } from './format.ts'
import type { Finding, GateOptions, Severity } from './types.ts'
import type { RuleSeverity } from './config.ts'

/** Catalog defaults per rule id; deployment config overrides them. */
export const RULE_DEFAULTS: Record<string, Severity> = {
  'yaml-parse': 'error',
  'yaml-duplicate-key': 'error',
  'yaml-tab-indent': 'warn',
  'yaml-trailing-newline': 'error',
  'md-unclosed-fence': 'error',
  'md-heading-jump': 'warn',
  'md-crlf': 'warn',
  'md-trailing-whitespace': 'warn',
  'hidden-bom': 'warn',
  'hidden-zero-width': 'error',
  'hidden-bidi': 'warn',
  'hidden-controls': 'error',
  'hidden-nbsp': 'warn',
  parse: 'error',
  'trailing-newline': 'error',
  'file-missing': 'error',
  'file-unreadable': 'error',
  'file-too-large': 'warn',
  'unsupported-format': 'warn',
  'formatter-unsupported': 'warn',
  'formatting-disabled': 'warn',
  'format-write-failed': 'error',
  'format-failed': 'error',
  'gate-failed': 'error',
}

/**
 * Resolve one rule's severity.
 * @param options - gate options carrying configured severities.
 * @param rule - rule id.
 * @returns the configured severity, the catalog default, or `warn`.
 */
export function severityOf(options: GateOptions, rule: string): Severity | 'off' {
  return options.severities[rule] ?? RULE_DEFAULTS[rule] ?? 'warn'
}

/**
 * Convert findings to the configured severities and drop disabled rules.
 * @param findings - adapter findings.
 * @param severities - configured severities.
 * @returns the visible findings.
 */
export function applySeverities(findings: readonly Finding[], severities: Record<string, RuleSeverity>): Finding[] {
  const visible: Finding[] = []
  for (const finding of findings) {
    const configured = severities[finding.rule]
    if (configured === 'off') continue
    visible.push(configured === undefined ? finding : { ...finding, severity: configured })
  }
  return visible
}

/** Collect findings under the configured severities with a hard cap. */
export class FindingCollector {
  private readonly collected: Finding[] = []
  private dropped = false

  /**
   * @param options - gate options carrying severities and the cap.
   */
  constructor(private readonly options: GateOptions) {}

  /**
   * Record one finding when its rule is enabled.
   * @param rule - rule id.
   * @param message - model-facing explanation.
   * @param position - optional line and column.
   */
  add(rule: string, message: string, position?: { line?: number; column?: number }): void {
    const severity = severityOf(this.options, rule)
    if (severity === 'off') return
    if (this.collected.length >= this.options.maxFindings) {
      this.dropped = true
      return
    }
    this.collected.push({ rule, severity, ...position, message })
  }

  /**
   * @returns the collected findings and whether the cap dropped any.
   */
  result(): { findings: Finding[]; truncated: boolean } {
    return { findings: this.collected, truncated: this.dropped }
  }
}

/**
 * 1-based line of a source offset.
 * @param source - source text.
 * @param offset - 0-based character offset.
 * @returns the 1-based line number.
 */
export function lineOf(source: string, offset: number): number {
  let line = 1
  for (let index = 0; index < offset && index < source.length; index++) if (source[index] === '\n') line++
  return line
}

/**
 * Gate Markdown: fence closure, heading jumps, CRLF, and trailing whitespace.
 * @param source - Markdown source.
 * @param options - gate options.
 * @returns findings in source order.
 */
export function markdownGate(source: string, options: GateOptions): Finding[] {
  const collector = new FindingCollector(options)
  const crlfAt = source.indexOf('\r\n')
  if (crlfAt !== -1) collector.add('md-crlf', 'CRLF line endings', { line: lineOf(source, crlfAt), column: 1 })
  const lines = source.split('\n')
  let fence: { char: string; length: number; line: number } | null = null
  let lastHeading = 0
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].replace(/\r$/, '')
    const lineNumber = index + 1
    if (fence === null) {
      const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line)
      if (opening) {
        fence = { char: opening[1][0], length: opening[1].length, line: lineNumber }
        continue
      }
    } else {
      const closing = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line)
      if (closing && closing[1][0] === fence.char && closing[1].length >= fence.length) fence = null
      continue
    }
    const heading = /^(#{1,6})\s+\S/.exec(line)
    if (heading) {
      const depth = heading[1].length
      if (lastHeading !== 0 && depth > lastHeading + 1) collector.add('md-heading-jump', `heading depth jumps from ${lastHeading} to ${depth}`, { line: lineNumber })
      lastHeading = depth
      continue
    }
    const trailing = /[ \t]+$/.exec(line)
    if (trailing) {
      const previous = line[line.length - trailing[0].length - 1]
      const hardBreak = trailing[0] === '  ' && previous !== undefined && !/\s/.test(previous)
      if (!hardBreak) collector.add('md-trailing-whitespace', 'trailing whitespace', { line: lineNumber, column: line.length - trailing[0].length + 1 })
    }
  }
  if (fence !== null) collector.add('md-unclosed-fence', 'code fence never closes', { line: fence.line })
  return collector.result().findings
}

/**
 * Gate YAML: parse errors, duplicate keys, tab indentation, and the trailing newline.
 * @param source - YAML source.
 * @param options - gate options.
 * @returns findings in source order.
 */
export function yamlGate(source: string, options: GateOptions): Finding[] {
  const collector = new FindingCollector(options)
  if (!source.endsWith('\n')) collector.add('yaml-trailing-newline', 'file does not end with a newline', { line: source.split('\n').length })
  const document = parseDocument(source, { logLevel: 'silent' })
  if (document.errors.length > 0) {
    for (const error of document.errors) {
      const position = error.linePos?.[0]
      const where = position ? { line: position.line, column: position.col } : undefined
      const code = (error as { code?: string }).code
      if (code === 'DUPLICATE_KEY') collector.add('yaml-duplicate-key', error.message, where)
      else collector.add('yaml-parse', error.message, where)
    }
  } else {
    walkDuplicateKeys(document.contents, source, collector)
  }
  scanTabIndents(source, collector)
  return collector.result().findings
}

/**
 * Report duplicate mapping keys by walking parsed mappings.
 * @param node - parsed YAML node.
 * @param source - source text, for line numbers.
 * @param collector - finding sink.
 */
function walkDuplicateKeys(node: unknown, source: string, collector: FindingCollector): void {
  if (isMap(node)) {
    const seen = new Set<string>()
    for (const pair of node.items) {
      const key = pair.key
      if (isScalar(key)) {
        const text = String(key.value)
        const offset = key.range?.[0]
        const line = typeof offset === 'number' ? lineOf(source, offset) : undefined
        if (seen.has(text)) collector.add('yaml-duplicate-key', `duplicate mapping key ${JSON.stringify(text)}`, { line })
        else seen.add(text)
      }
      walkDuplicateKeys(pair.value, source, collector)
    }
    return
  }
  if (isSeq(node)) for (const item of node.items) walkDuplicateKeys(item, source, collector)
}

/**
 * Report tab characters used for indentation outside block scalars.
 * @param source - YAML source.
 * @param collector - finding sink.
 */
function scanTabIndents(source: string, collector: FindingCollector): void {
  const lines = source.split('\n')
  let blockIndent: number | null = null
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].replace(/\r$/, '')
    const indentation = /^[ \t]*/.exec(line)?.[0] ?? ''
    if (blockIndent !== null) {
      if (line.trim().length === 0) continue
      if (indentation.length > blockIndent) continue
      blockIndent = null
    }
    if (indentation.includes('\t')) collector.add('yaml-tab-indent', 'tab used for indentation', { line: index + 1, column: indentation.indexOf('\t') + 1 })
    if (/^[ \t]*[|>][+-]?[0-9]?\s*(#.*)?$/.test(line)) blockIndent = indentation.length
  }
}

/**
 * Gate a config-declared format with prettier parsing and the trailing-newline rule.
 * @param source - source text.
 * @param options - gate options.
 * @param parser - prettier parser name.
 * @param rules - selected generic rule ids.
 * @param plugins - loaded prettier plugins.
 * @returns findings.
 */
export async function genericGate(source: string, options: GateOptions, parser: string, rules: readonly string[], plugins: readonly unknown[]): Promise<Finding[]> {
  const collector = new FindingCollector(options)
  if (rules.includes('parse')) {
    try {
      await formatWithPrettier(source, parser, { printWidth: 80, tabWidth: 2 }, plugins)
    } catch (error) {
      collector.add('parse', error instanceof Error ? error.message : String(error))
    }
  }
  if (rules.includes('trailing-newline') && !source.endsWith('\n')) collector.add('trailing-newline', 'file does not end with a newline')
  return collector.result().findings
}

