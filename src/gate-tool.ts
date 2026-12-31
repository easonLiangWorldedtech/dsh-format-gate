/** The model-facing `format_gate` tool. @module dsh-format-gate/gate-tool */

import { chmod, mkdir, rename, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { isExcludedPath } from './exclude.ts'
import { resolveFormatOverrides } from './format.ts'
import { cleanMessage } from './text.ts'
import { hiddenCharFindings } from './hidden-chars.ts'
import { FindingCollector, applySeverities } from './rules.ts'
import type { Runtime } from './runtime.ts'
import type { Excerpt, FileReport, Finding, FormatAdapter, GateOptions, GateReport } from './types.ts'

/**
 * Gate one source through an adapter and the hidden-character layer.
 * @param adapter - resolved adapter.
 * @param source - source text.
 * @param options - gate options.
 * @returns findings and whether the cap trimmed them.
 */
async function gateSource(
  adapter: FormatAdapter,
  source: string,
  options: GateOptions,
): Promise<{ findings: Finding[]; truncated: boolean }> {
  const adapterFindings = await adapter.gate(source, options)
  const hidden = hiddenCharFindings(source, options)
  const combined = [...adapterFindings, ...hidden]
  if (combined.length <= options.maxFindings) return { findings: combined, truncated: false }
  return { findings: combined.slice(0, options.maxFindings), truncated: true }
}

/**
 * Build one status finding under the configured severity.
 * @param rule - status rule id.
 * @param message - model-facing explanation.
 * @param options - gate options.
 * @returns zero or one finding.
 */
function statusFinding(rule: string, message: string, options: GateOptions): Finding[] {
  const collector = new FindingCollector(options)
  collector.add(rule, message)
  return collector.result().findings
}

/**
 * Reduce a thrown failure to one model-facing line without ANSI escapes or a code frame.
 * @param error - the thrown value.
 * @param fallback - text used when the value carries no message.
 * @returns the cleaned message.
 */
function errorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error)
  const firstLine = raw.split('\n')[0] ?? raw
  return firstLine.replace(/\u001b\[[0-9;]*m/g, '').trim() || fallback
}

/**
 * Render the canonical report as model-facing prose.
 * @param value - canonical report.
 * @returns content blocks.
 */
function renderReport(value: GateReport): ContentBlock[] {
  const lines = [
    `format-gate: ${value.summary.files} file(s), ${value.summary.errors} error(s), ${value.summary.warnings} warning(s), ok=${value.ok}`,
  ]
  for (const file of value.files) {
    const flags = [file.formatted ? 'formatted' : undefined, file.changed ? 'changed' : undefined].filter(
      (flag) => flag !== undefined,
    )
    lines.push(
      `- ${file.path} [${file.language}/${file.status}] ${file.findings.length} finding(s)${flags.length > 0 ? ' (' + flags.join(', ') + ')' : ''}`,
    )
    for (const finding of file.findings) {
      const where =
        finding.line === undefined ? '' : `:${finding.line}${finding.column === undefined ? '' : ':' + finding.column}`
      lines.push(`  ${finding.severity} ${finding.rule}${where}: ${finding.message}`)
    }
  }
  return [{ type: 'text', text: lines.join('\n') }]
}

/**
 * Slice one code window per finding line so a card can show the offending line.
 * @param source - file content.
 * @param findings - reported findings with optional line numbers.
 * @returns up to three windows of one preceding and one following line.
 */
function excerptOf(source: string | undefined, findings: Finding[]): Excerpt[] {
  if (source === undefined) return []
  const rows = source.split('\n')
  const windows: Excerpt[] = []
  const byLine = new Map<number, Excerpt>()
  for (const finding of findings) {
    if (finding.line === undefined || finding.line < 1) continue
    const index = finding.line - 1
    if (index >= rows.length) continue
    const range = { column: finding.column ?? 1, ...finding.length === undefined ? {} : { length: finding.length }, severity: finding.severity }
    const existing = byLine.get(finding.line)
    if (existing !== undefined) {
      existing.ranges.push(range)
      continue
    }
    if (byLine.size >= 3) continue
    const start = Math.max(0, index - 1)
    const end = Math.min(rows.length, index + 2)
    byLine.set(finding.line, {
      start: start + 1,
      line: finding.line,
      ranges: [range],
      lines: rows.slice(start, end).map((row) => (row.length > 160 ? row.slice(0, 157) + '…' : row)),
    })
  }
  windows.push(...[...byLine.values()])
  return windows
}

/**
 * Build the model-facing tool bound to a runtime.
 * @param runtime - plugin runtime.
 * @returns the tool definition.
 */
/**
 * Project one report onto the persisted card metadata.
 * @param report - the tool result.
 * @returns the card metadata.
 */
export function buildCardMeta(report: GateReport) {
  return {
    gate: 'format-gate' as const,
    files: report.files.map((file) => ({
      path: file.path,
      language: file.language,
      status: file.status,
      errors: file.findings.filter((finding) => finding.severity === 'error').length,
      warnings: file.findings.filter((finding) => finding.severity === 'warn').length,
      formatted: file.formatted,
      changed: file.changed,
      excerpt: file.excerpt ?? [],
      findings: file.findings.slice(0, 20).map((finding) => ({
        rule: finding.rule,
        severity: finding.severity,
        line: finding.line ?? null,
        message: finding.message,
      })),
    })),
    ok: report.ok,
  }
}

export function buildGateTool(runtime: Runtime) {
  return defineTool({
    name: runtime.config.toolName,
    description:
      'Gate and format files in-process: report rule findings per file and, when format is true, rewrite files with the adapter formatter. ' +
      'Also patches and commits short-TTL rejected-write drafts via draft_id + edits so large writes do not need to be regenerated. ' +
      'Covers Markdown, YAML, hidden characters, and configured formats. Use this instead of running formatters or linters through a shell.',
    parameters: {
      paths: {
        type: 'array',
        items: { type: 'string' },
        description: 'Files to gate; relative paths resolve against the session working directory. Omit when using draft_id.',
      },
      draft_id: {
        type: 'string',
        description: 'Short-TTL draft id returned by a rejected write; patches, re-gates, formats, and writes to the original target path.',
      },
      edits: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            old_string: { type: 'string', required: true, description: 'Exact substring in the cached draft to replace.' },
            new_string: { type: 'string', required: true, description: 'Replacement text.' },
            replace_all: { type: 'boolean', description: 'Replace every occurrence instead of requiring a unique match.' },
          },
        },
        description: 'Incremental replacements applied to the cached draft identified by draft_id.',
      },
      format: { type: 'boolean', description: 'Auto-format every file whose adapter has a formatter.' },
      rules: { type: 'array', items: { type: 'string' }, description: 'Restrict findings to these rule ids.' },
      maxFindingsPerFile: { type: 'number', description: 'Maximum findings reported per file (default 20).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          truncated: { type: 'boolean' },
          summary: {
            type: 'object',
            additionalProperties: false,
            properties: { files: { type: 'number' }, errors: { type: 'number' }, warnings: { type: 'number' } },
          },
          files: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                path: { type: 'string' },
                language: { type: 'string' },
                status: { type: 'string' },
                findings: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      rule: { type: 'string' },
                      severity: { type: 'string' },
                      line: { type: 'number' },
                      column: { type: 'number' },
                      length: { type: 'number' },
                      message: { type: 'string' },
                    },
                  },
                },
                formatted: { type: 'boolean' },
                changed: { type: 'boolean' },
                excerpt: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      start: { type: 'number' },
                      line: { type: 'number' },
                      lines: { type: 'array', items: { type: 'string' } },
                      ranges: {
                        type: 'array',
                        items: {
                          type: 'object',
                          additionalProperties: false,
                          properties: {
                            column: { type: 'number' },
                            length: { type: 'number' },
                            severity: { type: 'string' },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      render: (_args, value) => renderReport(value as GateReport),
      presentationMeta: (_args, value) => buildCardMeta(value as GateReport),
    },
    presentCall: (args) => ({
      card: 'generic',
      title: args.draft_id !== undefined ? `format gate (${args.draft_id})` : 'format gate',
      locations: (args.paths ?? []).map((path) => ({ path })),
    }),
    async execute(args, exec) {
      const wanted = args.rules !== undefined && args.rules.length > 0 ? new Set(args.rules) : undefined
      const maxFindings = Math.max(1, args.maxFindingsPerFile ?? 20)

      if (args.draft_id !== undefined && args.draft_id.trim().length > 0) {
        const draftId = args.draft_id.trim()
        const draft = await runtime.drafts.get(draftId)
        if (draft === undefined) {
          const missing: FileReport = {
            path: draftId,
            language: 'unknown',
            status: 'missing',
            findings: [{ rule: 'draft-expired', severity: 'error', message: `draft ${draftId} not found or expired` }],
            formatted: false,
            changed: false,
          }
          return { ok: false, truncated: false, summary: { files: 1, errors: 1, warnings: 0 }, files: [missing] }
        }

        const config = runtime.configFor({ agent: exec.agent, path: draft.resolvedPath })
        const options: GateOptions = { severities: config.rules, maxFindings, signal: exec.signal }
        const adapter = runtime.registry.resolve(draft.resolvedPath)
        const language = adapter?.id ?? 'unknown'

        let patched = draft.content
        for (const edit of args.edits ?? []) {
          if (edit.old_string.length === 0) {
            const mismatch: FileReport = {
              path: draft.targetPath,
              language,
              status: 'ok',
              findings: [{ rule: 'draft-edit-mismatch', severity: 'error', message: 'old_string must be non-empty' }],
              formatted: false,
              changed: false,
            }
            return { ok: false, truncated: false, summary: { files: 1, errors: 1, warnings: 0 }, files: [mismatch] }
          }
          const first = patched.indexOf(edit.old_string)
          if (first === -1) {
            const mismatch: FileReport = {
              path: draft.targetPath,
              language,
              status: 'ok',
              findings: [
                { rule: 'draft-edit-mismatch', severity: 'error', message: `old_string not found in cached draft ${draftId}` },
              ],
              formatted: false,
              changed: false,
            }
            return { ok: false, truncated: false, summary: { files: 1, errors: 1, warnings: 0 }, files: [mismatch] }
          }
          if (edit.replace_all === true) {
            patched = patched.split(edit.old_string).join(edit.new_string)
          } else {
            if (patched.indexOf(edit.old_string, first + 1) !== -1) {
              const ambiguous: FileReport = {
                path: draft.targetPath,
                language,
                status: 'ok',
                findings: [
                  {
                    rule: 'draft-edit-ambiguous',
                    severity: 'error',
                    message: `old_string matched multiple locations in cached draft ${draftId}; provide more context or set replace_all: true`,
                  },
                ],
                formatted: false,
                changed: false,
              }
              return { ok: false, truncated: false, summary: { files: 1, errors: 1, warnings: 0 }, files: [ambiguous] }
            }
            patched = patched.slice(0, first) + edit.new_string + patched.slice(first + edit.old_string.length)
          }
        }

        const findings: Finding[] = []
        let truncated = false
        if (adapter !== undefined) {
          try {
            const gated = await gateSource(adapter, patched, options)
            truncated = gated.truncated
            findings.push(...gated.findings.map((finding) => ({ ...finding, message: cleanMessage(finding.message) })))
          } catch (error) {
            findings.push(...statusFinding('gate-failed', errorMessage(error, 'adapter gate failed'), options))
          }
        }
        const visible = applySeverities(findings, config.rules).filter(
          (finding) => wanted === undefined || wanted.has(finding.rule),
        )
        const errors = visible.filter((finding) => finding.severity === 'error')
        const warnings = visible.filter((finding) => finding.severity === 'warn')
        if (errors.length > 0) {
          // Persist partial progress and refresh TTL so a follow-up patch can finish cleanly.
          await runtime.drafts.update(draft.id, patched, config.gate.draftBackup.ttlMs)
          const reported = visible.slice(0, maxFindings)
          const fileReport: FileReport = {
            path: draft.targetPath,
            language,
            status: 'ok',
            findings: reported,
            formatted: false,
            changed: false,
            excerpt: excerptOf(patched, reported),
          }
          return {
            ok: false,
            truncated: truncated || visible.length > maxFindings,
            summary: { files: 1, errors: errors.length, warnings: warnings.length },
            files: [fileReport],
          }
        }

        let finalContent = patched
        let formatted = false
        const shouldFormat =
          (args.format === true || (args.format !== false && config.gate.formatOnWrite)) &&
          config.format.enabled &&
          adapter?.format !== undefined &&
          !isExcludedPath(draft.targetPath, draft.resolvedPath, runtime.root(exec.agent), config.format.exclude)
        if (shouldFormat && adapter?.format !== undefined) {
          try {
            const overrides = await resolveFormatOverrides(draft.resolvedPath)
            finalContent = await adapter.format(patched, {
              printWidth: config.format.printWidth,
              tabWidth: config.format.tabWidth,
              ...(overrides === undefined ? {} : { overrides }),
            })
            formatted = true
          } catch {
            // Best-effort format: commit the valid patched draft even if formatting fails.
          }
        }

        let fileMode: number | undefined
        try {
          fileMode = (await stat(draft.resolvedPath)).mode
        } catch {
          fileMode = undefined
        }
        const temporary = `${draft.resolvedPath}.${randomUUID()}.format-gate.tmp`
        try {
          await mkdir(dirname(draft.resolvedPath), { recursive: true })
          await writeFile(temporary, finalContent, 'utf8')
          if (fileMode !== undefined) await chmod(temporary, fileMode)
          await rename(temporary, draft.resolvedPath)
        } catch (error) {
          await rm(temporary, { force: true })
          const writeErr = statusFinding('format-write-failed', errorMessage(error, 'draft write-back failed'), options)
          const fileReport: FileReport = {
            path: draft.targetPath,
            language,
            status: 'unreadable',
            findings: writeErr,
            formatted: false,
            changed: false,
          }
          return { ok: false, truncated: false, summary: { files: 1, errors: 1, warnings: 0 }, files: [fileReport] }
        }

        await runtime.drafts.delete(draft.id)
        const reported = visible.slice(0, maxFindings)
        const fileReport: FileReport = {
          path: draft.targetPath,
          language,
          status: 'ok',
          findings: reported,
          formatted,
          changed: true,
          excerpt: excerptOf(finalContent, reported),
        }
        return {
          ok: true,
          truncated: truncated || visible.length > maxFindings,
          summary: { files: 1, errors: 0, warnings: warnings.length },
          files: [fileReport],
        }
      }

      const files: FileReport[] = []
      let truncated = false
      for (const raw of args.paths ?? []) {
        const path = runtime.resolvePath(raw, exec.agent)
        // Each path resolves its own workspace scope instead of inheriting the first path's config.
        const config = runtime.configFor({ agent: exec.agent, path })
        const maxFindings = Math.max(1, args.maxFindingsPerFile ?? 20)
        const options: GateOptions = { severities: config.rules, maxFindings, signal: exec.signal }
        const findings: Finding[] = []
        let status: FileReport['status'] = 'ok'
        let formatted = false
        let changed = false
        let source: string | undefined
        let fileMode: number | undefined
        try {
          const info = await stat(path)
          fileMode = info.mode
          if (!info.isFile()) throw Object.assign(new Error('not a regular file'), { code: 'EISDIR' })
          if (info.size > config.maxFileBytes) {
            status = 'too-large'
            findings.push(...statusFinding('file-too-large', `file exceeds ${config.maxFileBytes} bytes`, options))
          } else {
            source = await readFile(path, { encoding: 'utf8', signal: exec.signal })
          }
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code
          if (source === undefined && status === 'ok') {
            if (code === 'ENOENT') {
              status = 'missing'
              findings.push(...statusFinding('file-missing', 'file does not exist', options))
            } else {
              status = 'unreadable'
              findings.push(...statusFinding('file-unreadable', errorMessage(error, 'file cannot be read'), options))
            }
          }
        }
        let language = 'unknown'
        if (source !== undefined) {
          const adapter = runtime.registry.resolve(path)
          if (adapter === undefined) {
            status = 'unsupported-format'
            findings.push(...statusFinding('unsupported-format', 'no adapter claims this extension', options))
          } else {
            language = adapter.id
            try {
              const gated = await gateSource(adapter, source, options)
              truncated = truncated || gated.truncated
              findings.push(...gated.findings.map((finding) => ({ ...finding, message: cleanMessage(finding.message) })))
            } catch (error) {
              findings.push(...statusFinding('gate-failed', errorMessage(error, 'adapter gate failed'), options))
            }
            if (args.format === true) {
              if (!config.format.enabled)
                findings.push(...statusFinding('formatting-disabled', 'formatting is disabled by config', options))
              else if (adapter.format === undefined)
                findings.push(
                  ...statusFinding('formatter-unsupported', `adapter ${adapter.id} has no formatter`, options),
                )
              else {
                let formattedSource: string | undefined
                try {
                  const overrides = await resolveFormatOverrides(path)
                  formattedSource = await adapter.format(source, {
                    printWidth: config.format.printWidth,
                    tabWidth: config.format.tabWidth,
                    ...(overrides === undefined ? {} : { overrides }),
                  })
                } catch (error) {
                  findings.push(
                    ...statusFinding('format-failed', errorMessage(error, 'adapter formatter failed'), options),
                  )
                }
                if (formattedSource === undefined) {
                  // The formatter rejected the source; the finding above carries its reason.
                } else if (formattedSource !== source) {
                  formatted = true
                  const temporary = `${path}.${randomUUID()}.format-gate.tmp`
                  try {
                    await writeFile(temporary, formattedSource, 'utf8')
                    if (fileMode !== undefined) await chmod(temporary, fileMode)
                    await rename(temporary, path)
                    changed = true
                  } catch (error) {
                    await rm(temporary, { force: true })
                    findings.push(
                      ...statusFinding('format-write-failed', errorMessage(error, 'format write-back failed'), options),
                    )
                  }
                } else {
                  formatted = true
                }
              }
            }
          }
        }
        const visible = applySeverities(findings, config.rules).filter(
          (finding) => wanted === undefined || wanted.has(finding.rule),
        )
        if (visible.length >= maxFindings) truncated = true
        const reported = visible.slice(0, maxFindings)
        files.push({ path, language, status, findings: reported, formatted, changed, excerpt: excerptOf(source, reported) })
      }
      const errors = files.reduce(
        (total, file) => total + file.findings.filter((finding) => finding.severity === 'error').length,
        0,
      )
      const warnings = files.reduce(
        (total, file) => total + file.findings.filter((finding) => finding.severity === 'warn').length,
        0,
      )
      return { ok: errors === 0, truncated, summary: { files: files.length, errors, warnings }, files }
    },
  })
}
