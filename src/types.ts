/** Shared gate and format vocabulary for the format-gate plugin. @module dsh-format-gate/types */

/** Severity a finding can carry. */
export type Severity = 'warn' | 'error'

/** One gate finding against a source document. */
export interface Finding {
  /** Rule id that produced the finding. */
  rule: string
  /** Resolved severity. */
  severity: Severity
  /** 1-based source line, when the rule knows it. */
  line?: number
  /** 1-based codepoint column within the line, when the rule knows it. */
  column?: number
  /** Codepoint length of the offending range, when the rule knows it. */
  length?: number
  /** Model-facing explanation. */
  message: string
}

/** Per-run gate options. */
export interface GateOptions {
  /** Resolved severity per rule id; unlisted ids use the catalog default. */
  severities: Record<string, Severity | 'off'>
  /** Maximum findings kept per file. */
  maxFindings: number
  /** Cancellation observed by async gates. */
  signal?: AbortSignal
}

/** Per-run formatter options. */
export interface FormatOptions {
  printWidth: number
  tabWidth: number
  /** Options resolved from the nearest prettier config, applied over the width settings. */
  overrides?: Record<string, unknown>
  /** Optional 0-based UTF-16 offset where range formatting starts. */
  rangeStart?: number
  /** Optional 0-based UTF-16 offset where range formatting ends. */
  rangeEnd?: number
}

/** One format adapter: file matching, gate rules, and an optional formatter. */
export interface FormatAdapter {
  /** Stable id reported as `language`. */
  id: string
  /** File matching; extensions are lowercase without the dot. */
  match: {
    readonly extensions: readonly string[]
    readonly globs?: readonly string[]
  }
  /** Gate the source; the consumer layer appends hidden-character findings. */
  gate(source: string, options: GateOptions): Finding[] | Promise<Finding[]>
  /** Optional formatter; absent means gate-only (no format capability). */
  format?(source: string, options: FormatOptions): string | Promise<string>
  /** Optional custom prettier parsers. */
  prettierPlugin?: { readonly parsers: Record<string, unknown> }
}

/** One code window around a finding, for the card display. */
export type Excerpt = {
  /** Displayed first line number. */
  start: number
  /** Source lines from `start`. */
  lines: string[]
  /** Line number of the finding. */
  line: number
  /** Ranges reported on this line. */
  ranges: { column: number; length?: number; severity?: Severity }[]
}

/** Per-file row of the canonical tool output. */
export interface FileReport {
  path: string
  language: string
  status: 'ok' | 'missing' | 'unreadable' | 'too-large' | 'unsupported-format'
  findings: Finding[]
  formatted: boolean
  changed: boolean
  /** Code windows around the reported findings. */
  excerpt?: Excerpt[]
}

/** Canonical `format_gate` output. */
export interface GateReport {
  ok: boolean
  truncated: boolean
  summary: { files: number; errors: number; warnings: number }
  files: FileReport[]
}
