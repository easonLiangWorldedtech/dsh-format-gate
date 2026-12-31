/** Tool-call listeners: the pre-execute gate and the post-write formatter. @module dsh-format-gate/tool-gate */

import { chmod, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { PostToolDecision, PreToolDecision, ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { GateToolMapping, GateToolSpec, RootConfig } from './config.ts'
import { summarizeFormatDiff } from './diff.ts'
import { formatTtlLabel } from './drafts.ts'
import { isExcludedPath } from './exclude.ts'
import { resolveFormatOverrides } from './format.ts'
import { cleanMessage } from './text.ts'
import { hiddenCharFindings } from './hidden-chars.ts'
import { SHELL_SPECS } from './shell.ts'
import { applySeverities, genericGate } from './rules.ts'
import type { AgentLike, Runtime } from './runtime.ts'
import type { Finding, FormatAdapter, GateOptions } from './types.ts'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'format-gate': { kind: 'format-gate' }
  }
}

type Payload =
  | { kind: 'write'; path: string; source: string }
  | { kind: 'edit'; path: string; oldString: string; newString: string; replaceAll: boolean }

const PARSER_PREFIX: Record<string, string> = {
  typescript: 'js',
  babel: 'js',
  json: 'json',
  jsonc: 'json',
  css: 'css',
  scss: 'css',
  less: 'css',
  html: 'html',
  markdown: 'md',
  yaml: 'yaml',
}

/**
 * Resolve the mapping a gated tool declares, including the built-ins.
 * @param tools - configured gated tools.
 * @param name - tool name.
 * @returns the mapping, or undefined when the tool is not gated.
 */
function mappingFor(tools: readonly GateToolSpec[], name: string): GateToolMapping | undefined {
  for (const spec of tools) {
    if (typeof spec === 'string') {
      if (spec === name) return { name, kind: name === 'edit' ? 'edit' : 'write' }
      continue
    }
    if (spec.name === name) return spec
  }
  return undefined
}

/**
 * Read the first string argument among the candidate names.
 * @param record - the call arguments.
 * @param keys - candidate argument names in preference order.
 * @returns the value, or undefined.
 */
function firstString(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string') return value
  }
  return undefined
}

/**
 * Read the target path the mapping names, falling back to the common argument names.
 * @param record - the call arguments.
 * @param mapping - the tool mapping.
 * @returns the path, or undefined.
 */
function targetPathOf(record: Record<string, unknown>, mapping: GateToolMapping): string | undefined {
  const declared = mapping.path === undefined ? undefined : record[mapping.path]
  return typeof declared === 'string' ? declared : firstString(record, ['file_path', 'path', 'filePath', 'target_file'])
}

/**
 * Extract the text a gated mutation call would write.
 * @param exec - the pending call.
 * @param mapping - the tool mapping.
 * @returns the payload, or undefined when the call carries none.
 */
function extractPayload(exec: ToolExecution, mapping: GateToolMapping): Payload | undefined {
  const args = exec.arguments
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return undefined
  const record = args as Record<string, unknown>
  const filePath = targetPathOf(record, mapping)
  if (filePath === undefined) return undefined
  if (exec.name === 'str_replace_editor' && (record.command === 'view' || record.command === 'insert')) return undefined
  if (mapping.kind === 'edit' || (exec.name === 'str_replace_editor' && record.command === 'str_replace')) {
    const oldString = mapping.old === undefined ? firstString(record, ['old_string', 'old_str']) : record[mapping.old]
    const newString = mapping.new === undefined ? firstString(record, ['new_string', 'new_str']) : record[mapping.new]
    if (typeof oldString !== 'string' || typeof newString !== 'string') return undefined
    return { kind: 'edit', path: filePath, oldString, newString, replaceAll: record.replace_all === true }
  }
  const content =
    mapping.content === undefined ? firstString(record, ['content', 'file_text', 'text']) : record[mapping.content]
  return typeof content === 'string' ? { kind: 'write', path: filePath, source: content } : undefined
}

/**
 * Produce the source a call would leave on disk.
 * @param payload - extracted payload.
 * @param resolved - absolute target path.
 * @returns the simulated source, or undefined when no simulation is possible.
 */
async function simulatedSource(payload: Payload, resolved: string, maxBytes: number): Promise<string | undefined> {
  if (payload.kind === 'write') return payload.source
  if (payload.oldString.length === 0) return undefined
  try {
    const info = await stat(resolved)
    if (!info.isFile() || info.size > maxBytes) return undefined
    const current = await readFile(resolved, 'utf8')
    if (!current.includes(payload.oldString)) return undefined
    return payload.replaceAll
      ? current.split(payload.oldString).join(payload.newString)
      : current.replace(payload.oldString, () => payload.newString)
  } catch {
    // A missing target skips the simulated edit; the tool call itself reports the failure.
    return undefined
  }
}

/**
 * Render findings as a model-facing denial reason.
 * @param target - the file the call would write.
 * @param findings - visible findings.
 * @returns the reason text.
 */
function describeFindings(target: string, findings: readonly Finding[]): string {
  const lines = findings
    .slice(0, 10)
    .map((finding) => `- ${finding.rule}${finding.line === undefined ? '' : ':' + finding.line}: ${cleanMessage(finding.message)}`)
  return `format-gate rejected ${target}:\n${lines.join('\n')}`
}

/**
 * Gate an inline source the mapping names.
 * @param runtime - plugin runtime.
 * @param exec - the pending call.
 * @param config - the effective configuration.
 * @param mapping - the virtual mapping that carries arg and parser.
 * @param next - delegation for allow.
 * @returns the decision.
 */
async function gateVirtual(
  runtime: Runtime,
  exec: ToolExecution,
  config: RootConfig,
  mapping: GateToolMapping,
  next: () => Promise<PreToolDecision>,
): Promise<PreToolDecision> {
  void runtime
  const args = exec.arguments
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return next()
  const source = (args as Record<string, unknown>)[mapping.arg ?? 'code']
  if (typeof source !== 'string') return next()
  const parser = mapping.parser ?? 'typescript'
  const options: GateOptions = { severities: config.rules, maxFindings: 20, signal: exec.signal }
  const shell = SHELL_SPECS[parser]
  let parsed: Finding[]
  try {
    parsed = shell === undefined
      ? await genericGate(source, options, parser, ['parse'], [], {
          parse: (PARSER_PREFIX[parser] ?? 'js') + '-parse',
          newline: (PARSER_PREFIX[parser] ?? 'js') + '-trailing-newline',
        })
      : shell.check(source).map((issue) => ({
          rule: shell.prefix + '-parse',
          severity: 'error' as const,
          ...(issue.line === undefined ? {} : { line: issue.line }),
          message: issue.message,
        }))
  } catch {
    return next()
  }
  const visible = applySeverities([...parsed, ...hiddenCharFindings(source, options)], config.rules)
  const errors = visible.filter((finding) => finding.severity === 'error')
  const warnings = visible.filter((finding) => finding.severity === 'warn')
  const target = 'inline ' + parser + ' source'
  if (errors.length > 0) {
    const reason = describeFindings(target, errors)
    return config.gate.on.error === 'ask' ? { kind: 'ask', reason } : { kind: 'deny', reason }
  }
  if (warnings.length > 0 && config.gate.on.warn === 'ask')
    return { kind: 'ask', reason: describeFindings(target, warnings) }
  return next()
}
/**
 * Gate the source of a pending call and return the policy decision.
 * @param runtime - plugin runtime.
 * @param exec - the pending call.
 * @param next - delegation for allow.
 * @returns the decision.
 */
async function gateCall(
  runtime: Runtime,
  exec: ToolExecution,
  next: () => Promise<PreToolDecision>,
): Promise<PreToolDecision> {
  const base = runtime.configFor({ agent: exec.agent })
  const baseMapping = mappingFor(base.gate.tools, exec.name)
  if (baseMapping?.kind === 'virtual') {
    const rootConfig = runtime.configFor({ agent: exec.agent, path: runtime.root(exec.agent) })
    const rootMapping = mappingFor(rootConfig.gate.tools, exec.name)
    const mapping = rootMapping?.kind === 'virtual' ? rootMapping : baseMapping
    return rootConfig.gate.onToolCalls ? gateVirtual(runtime, exec, rootConfig, mapping, next) : next()
  }
  // A workspace may add a virtual tool that the root configuration does not list.
  if (baseMapping === undefined) {
    const rootConfig = runtime.configFor({ agent: exec.agent, path: runtime.root(exec.agent) })
    const rootMapping = mappingFor(rootConfig.gate.tools, exec.name)
    if (rootMapping?.kind === 'virtual')
      return rootConfig.gate.onToolCalls ? gateVirtual(runtime, exec, rootConfig, rootMapping, next) : next()
  }
  const candidate: GateToolMapping = baseMapping ?? {
    name: exec.name,
    kind: exec.name === 'edit' ? 'edit' : 'write',
  }
  // A custom tool may carry edit arguments without being named `edit`.
  let payload = extractPayload(exec, candidate) ?? extractPayload(exec, { ...candidate, kind: 'edit' })
  if (payload === undefined) return next()
  const config = runtime.configFor({ agent: exec.agent, path: payload.path })
  if (!config.gate.onToolCalls) return next()
  const mapping = mappingFor(config.gate.tools, exec.name)
  if (mapping === undefined || mapping.kind === 'virtual') return next()
  if (mapping !== candidate) payload = extractPayload(exec, mapping) ?? payload
  const filePath = payload.path
  const adapter = runtime.registry.resolve(filePath)
  if (adapter === undefined) return next()
  const resolved = runtime.resolvePath(filePath, exec.agent)
  const source = await simulatedSource(payload, resolved, config.maxFileBytes)
  if (source === undefined) return next()
  const options: GateOptions = { severities: config.rules, maxFindings: 20, signal: exec.signal }
  let adapterFindings: Finding[]
  try {
    adapterFindings = await adapter.gate(source, options)
  } catch {
    return next()
  }
  const visible = applySeverities([...adapterFindings, ...hiddenCharFindings(source, options)], config.rules)
  const errors = visible.filter((finding) => finding.severity === 'error')
  const warnings = visible.filter((finding) => finding.severity === 'warn')
  if (errors.length > 0) {
    let reason = describeFindings(filePath, errors)
    if (config.gate.on.error === 'ask') return { kind: 'ask', reason }
    if (payload.kind === 'write' && config.gate.draftBackup.enabled) {
      const saved = await runtime.drafts.save(filePath, resolved, payload.source, config.gate.draftBackup)
      if (saved !== undefined) {
        const ttl = formatTtlLabel(config.gate.draftBackup.ttlMs)
        reason +=
          `\nDraft cached for ${ttl} (draft_id: ${saved.id}). ` +
          `Patch the reported line(s) via ${config.toolName}({ draft_id: "${saved.id}", edits: [{ old_string, new_string }] }) instead of regenerating the full file.`
      }
    }
    return { kind: 'deny', reason }
  }
  if (warnings.length > 0 && config.gate.on.warn === 'ask')
    return { kind: 'ask', reason: describeFindings(filePath, warnings) }
  return next()
}
interface PendingFormat {
  readonly filePath: string
  readonly resolved: string
  readonly agent: AgentLike | undefined
  fullFile: boolean
  newString: string | undefined
  replaceAll: boolean
}

interface FormatDiskResult {
  readonly changed: boolean
  readonly before?: string
  readonly after?: string
  readonly writeFailed?: boolean
}

/**
 * Compute a line-aligned UTF-16 range covering an edit's replacement text.
 * Returns undefined when the replacement is empty or appears ambiguously.
 * @param source - committed file source on disk.
 * @param newString - replacement text from the edit call.
 * @param replaceAll - whether the edit replaced every occurrence.
 * @returns line-aligned range bounds, or undefined to fall back to full-file formatting.
 */
function computeEditRange(
  source: string,
  newString: string | undefined,
  replaceAll: boolean,
): { rangeStart: number; rangeEnd: number } | undefined {
  if (newString === undefined || newString.length === 0) return undefined
  const first = source.indexOf(newString)
  if (first === -1) return undefined
  let end: number
  if (replaceAll) {
    const last = source.lastIndexOf(newString)
    end = last + newString.length
  } else {
    if (source.indexOf(newString, first + 1) !== -1) return undefined
    end = first + newString.length
  }
  const lineStart = first === 0 ? 0 : source.lastIndexOf('\n', first - 1) + 1
  const nextNewline = source.indexOf('\n', end)
  const lineEnd = nextNewline === -1 ? source.length : nextNewline + 1
  return { rangeStart: lineStart, rangeEnd: lineEnd }
}

/**
 * Read, format, and atomically write one file back to disk.
 * @param adapter - resolved format adapter with a formatter.
 * @param resolved - absolute file path.
 * @param config - effective config for this file.
 * @param range - optional range bounds for partial edit formatting.
 * @returns outcome indicating whether the file changed or failed to write.
 */
async function formatFileOnDisk(
  adapter: FormatAdapter,
  resolved: string,
  config: RootConfig,
  range: { rangeStart: number; rangeEnd: number } | undefined,
): Promise<FormatDiskResult> {
  if (adapter.format === undefined) return { changed: false }
  let info: Awaited<ReturnType<typeof stat>>
  try {
    info = await stat(resolved)
  } catch {
    return { changed: false }
  }
  if (!info.isFile() || info.size > config.maxFileBytes) return { changed: false }
  let source: string
  try {
    source = await readFile(resolved, 'utf8')
  } catch {
    return { changed: false }
  }
  const overrides = await resolveFormatOverrides(resolved)
  const baseOptions = {
    printWidth: config.format.printWidth,
    tabWidth: config.format.tabWidth,
    ...(overrides === undefined ? {} : { overrides }),
  }
  let formatted: string
  try {
    formatted = await adapter.format(source, range === undefined ? baseOptions : { ...baseOptions, ...range })
  } catch {
    if (range === undefined) return { changed: false }
    try {
      formatted = await adapter.format(source, baseOptions)
    } catch {
      return { changed: false }
    }
  }
  if (formatted === source) return { changed: false }
  // A per-call temporary name keeps concurrent format runs from overwriting each other.
  const temporary = resolved + '.' + randomUUID() + '.format-gate.tmp'
  try {
    await writeFile(temporary, formatted, 'utf8')
    await chmod(temporary, info.mode)
    await rename(temporary, resolved)
  } catch {
    await rm(temporary, { force: true })
    return { changed: false, writeFailed: true }
  }
  return { changed: true, before: source, after: formatted }
}

/**
 * Resolve the session key used to batch `on-turn-end` formatting.
 * @param agent - optional live agent handle.
 * @returns stable session key.
 */
function sessionKeyOf(agent: AgentLike | undefined): string {
  const id = agent?.session?.id
  return id === undefined ? 'default' : String(id)
}

/**
 * Format the committed file after a successful mutation call.
 * @param runtime - plugin runtime.
 * @param exec - the completed call.
 * @param result - the dispatch outcome.
 * @param next - delegation for the unchanged outcome.
 * @param pendingBySession - deferred formatting queue for `on-turn-end` mode.
 * @returns the decision, carrying our notice alongside any delegated context.
 */
async function formatCommitted(
  runtime: Runtime,
  exec: ToolExecution,
  result: Readonly<ToolExecutionResult>,
  next: () => Promise<PostToolDecision>,
  pendingBySession: Map<string, Map<string, PendingFormat>>,
): Promise<PostToolDecision> {
  // Delegate first: other plugins may block this result, and the waterfall must not be cut.
  const delegated = await next()
  if (delegated.kind !== 'accept' || result.isError) return delegated
  const base = runtime.configFor({ agent: exec.agent })
  const baseMapping = mappingFor(base.gate.tools, exec.name)
  if (baseMapping?.kind === 'virtual') return delegated
  const candidate: GateToolMapping = baseMapping ?? {
    name: exec.name,
    kind: exec.name === 'edit' ? 'edit' : 'write',
  }
  const args = exec.arguments
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return delegated
  const record = args as Record<string, unknown>
  // A view command never changes the file, so there is nothing to format.
  if (exec.name === 'str_replace_editor' && record.command === 'view') return delegated
  const filePath = targetPathOf(record, candidate)
  if (filePath === undefined) return delegated
  const resolved = runtime.resolvePath(filePath, exec.agent)
  // A successful write/edit supersedes any cached rejected draft for the same target.
  await runtime.drafts.clearForTarget(resolved)
  const config = runtime.configFor({ agent: exec.agent, path: filePath })
  if (!config.gate.formatOnWrite || !config.format.enabled) return delegated
  const mapping = mappingFor(config.gate.tools, exec.name)
  if (mapping === undefined || mapping.kind === 'virtual') return delegated
  const adapter = runtime.registry.resolve(filePath)
  if (adapter === undefined || adapter.format === undefined) return delegated
  if (isExcludedPath(filePath, resolved, runtime.root(exec.agent), config.format.exclude)) return delegated

  const isEdit = mapping.kind === 'edit' || (exec.name === 'str_replace_editor' && record.command === 'str_replace')
  if (isEdit && config.gate.formatOnEdit === 'off') return delegated

  const rawNew = mapping.new === undefined ? firstString(record, ['new_string', 'new_str']) : record[mapping.new]
  const newString = typeof rawNew === 'string' ? rawNew : undefined
  const replaceAll = record.replace_all === true

  if (config.gate.formatTiming === 'on-turn-end') {
    const key = sessionKeyOf(exec.agent)
    let bucket = pendingBySession.get(key)
    if (bucket === undefined) {
      bucket = new Map()
      pendingBySession.set(key, bucket)
    }
    const existing = bucket.get(resolved)
    const wantFull = !isEdit || config.gate.formatOnEdit === 'file'
    if (existing !== undefined) {
      existing.fullFile = true
      existing.newString = undefined
    } else {
      bucket.set(resolved, {
        filePath,
        resolved,
        agent: exec.agent,
        fullFile: wantFull,
        newString: wantFull ? undefined : newString,
        replaceAll,
      })
    }
    return delegated
  }

  let range: { rangeStart: number; rangeEnd: number } | undefined
  if (isEdit && config.gate.formatOnEdit === 'range' && newString !== undefined) {
    try {
      const current = await readFile(resolved, 'utf8')
      range = computeEditRange(current, newString, replaceAll)
    } catch {
      return delegated
    }
  }

  const outcome = await formatFileOnDisk(adapter, resolved, config, range)
  const notice = (text: string): PostToolDecision => ({
    ...delegated,
    additionalContexts: [
      ...(delegated.additionalContexts ?? []),
      createUserMessage({ content: [{ type: 'text' as const, text }], source: { kind: 'format-gate' as const } }),
    ],
  })
  if (outcome.writeFailed) return notice(`format-gate could not write formatted ${filePath} back to disk.`)
  if (!outcome.changed || outcome.before === undefined || outcome.after === undefined) return delegated
  return notice(summarizeFormatDiff(filePath, adapter.id, outcome.before, outcome.after))
}

/**
 * Flush any files queued during `on-turn-end` formatting when the turn completes.
 * @param runtime - plugin runtime.
 * @param pendingBySession - deferred formatting queue.
 * @param agent - agent finishing its turn.
 */
async function flushTurnFormats(
  runtime: Runtime,
  pendingBySession: Map<string, Map<string, PendingFormat>>,
  agent: AgentLike | undefined,
): Promise<void> {
  const key = sessionKeyOf(agent)
  const bucket = pendingBySession.get(key)
  if (bucket === undefined || bucket.size === 0) return
  pendingBySession.delete(key)
  for (const item of bucket.values()) {
    const config = runtime.configFor({ agent: item.agent, path: item.filePath })
    if (!config.gate.formatOnWrite || !config.format.enabled) continue
    if (isExcludedPath(item.filePath, item.resolved, runtime.root(item.agent), config.format.exclude)) continue
    const adapter = runtime.registry.resolve(item.filePath)
    if (adapter === undefined || adapter.format === undefined) continue
    let range: { rangeStart: number; rangeEnd: number } | undefined
    if (!item.fullFile && item.newString !== undefined) {
      try {
        const current = await readFile(item.resolved, 'utf8')
        range = computeEditRange(current, item.newString, item.replaceAll)
      } catch {
        continue
      }
    }
    await formatFileOnDisk(adapter, item.resolved, config, range)
  }
}

/**
 * Mount the pre-execute gate and the post-write formatter when configured.
 * @param ctx - plugin context.
 * @param runtime - plugin runtime.
 */
export function mountToolGate(ctx: Context, runtime: Runtime): void {
  const pendingBySession = new Map<string, Map<string, PendingFormat>>()
  // The gate flags are volatile, so the listeners mount once and read them per call.
  ctx.on('tools/pre-execute', (exec, next) => gateCall(runtime, exec, next))
  ctx.on('tools/post-execute', (exec, result, next) => formatCommitted(runtime, exec, result, next, pendingBySession))
  ctx.on('agent/turn-stopping', (payload) => flushTurnFormats(runtime, pendingBySession, payload.agent))
}
