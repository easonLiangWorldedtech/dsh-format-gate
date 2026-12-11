/** Tool-call listeners: the pre-execute gate and the post-write formatter. @module dsh-format-gate/tool-gate */

import { chmod, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { PostToolDecision, PreToolDecision, ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { GateToolMapping, GateToolSpec } from './config.ts'
import { resolveFormatOverrides } from './format.ts'
import { cleanMessage } from './text.ts'
import { hiddenCharFindings } from './hidden-chars.ts'
import { SHELL_SPECS } from './shell.ts'
import { applySeverities, genericGate } from './rules.ts'
import type { Runtime } from './runtime.ts'
import type { Finding, GateOptions } from './types.ts'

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
async function simulatedSource(payload: Payload, resolved: string): Promise<string | undefined> {
  if (payload.kind === 'write') return payload.source
  try {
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
  if (baseMapping === undefined) return next()
  if (baseMapping.kind === 'virtual') {
    // A virtual tool has no file path, so the workspace scope is resolved from the agent root.
    const config = runtime.configFor({ agent: exec.agent, path: runtime.root(exec.agent) })
    if (!config.gate.onToolCalls) return next()
    const mapping = mappingFor(config.gate.tools, exec.name)
    if (mapping === undefined || mapping.kind !== 'virtual') return next()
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
      // A parser failure must not take the tool pipeline down; let the call proceed.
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
  const payload = extractPayload(exec, baseMapping)
  if (payload === undefined) return next()
  const filePath = payload.path
  const config = runtime.configFor({ agent: exec.agent, path: filePath })
  if (!config.gate.onToolCalls) return next()
  const mapping = mappingFor(config.gate.tools, exec.name)
  if (mapping === undefined) return next()
  const adapter = runtime.registry.resolve(filePath)
  if (adapter === undefined) return next()
  const source = await simulatedSource(payload, runtime.resolvePath(filePath, exec.agent))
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
    const reason = describeFindings(filePath, errors)
    return config.gate.on.error === 'ask' ? { kind: 'ask', reason } : { kind: 'deny', reason }
  }
  if (warnings.length > 0 && config.gate.on.warn === 'ask')
    return { kind: 'ask', reason: describeFindings(filePath, warnings) }
  return next()
}

/**
 * Format the committed file after a successful mutation call.
 * @param runtime - plugin runtime.
 * @param exec - the completed call.
 * @param result - the dispatch outcome.
 * @param next - delegation for the unchanged outcome.
 * @returns the decision, carrying our notice alongside any delegated context.
 */
async function formatCommitted(
  runtime: Runtime,
  exec: ToolExecution,
  result: Readonly<ToolExecutionResult>,
  next: () => Promise<PostToolDecision>,
): Promise<PostToolDecision> {
  // Delegate first: other plugins may block this result, and the waterfall must not be cut.
  const delegated = await next()
  if (delegated.kind !== 'accept' || result.isError) return delegated
  const base = runtime.configFor({ agent: exec.agent })
  const baseMapping = mappingFor(base.gate.tools, exec.name)
  if (baseMapping === undefined || baseMapping.kind === 'virtual') return delegated
  const args = exec.arguments
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return delegated
  const record = args as Record<string, unknown>
  // Read-only and insert commands do not leave a rewritten file to format.
  if (exec.name === 'str_replace_editor' && (record.command === 'view' || record.command === 'insert')) return delegated
  const filePath = targetPathOf(record, baseMapping)
  if (filePath === undefined) return delegated
  const config = runtime.configFor({ agent: exec.agent, path: filePath })
  if (!config.gate.formatOnWrite || !config.format.enabled) return delegated
  if (mappingFor(config.gate.tools, exec.name) === undefined) return delegated
  const adapter = runtime.registry.resolve(filePath)
  if (adapter === undefined || adapter.format === undefined) return delegated
  const resolved = runtime.resolvePath(filePath, exec.agent)
  let info: Awaited<ReturnType<typeof stat>>
  try {
    info = await stat(resolved)
  } catch {
    return delegated
  }
  if (!info.isFile() || info.size > config.maxFileBytes) return delegated
  let source: string
  try {
    source = await readFile(resolved, 'utf8')
  } catch {
    return delegated
  }
  let formatted: string
  try {
    const overrides = await resolveFormatOverrides(resolved)
    formatted = await adapter.format(source, {
      printWidth: config.format.printWidth,
      tabWidth: config.format.tabWidth,
      ...(overrides === undefined ? {} : { overrides }),
    })
  } catch {
    return delegated
  }
  if (formatted === source) return delegated
  const notice = (text: string): PostToolDecision => ({
    ...delegated,
    additionalContexts: [
      ...(delegated.additionalContexts ?? []),
      createUserMessage({ content: [{ type: 'text' as const, text }], source: { kind: 'format-gate' as const } }),
    ],
  })
  // A per-call temporary name keeps concurrent format runs from overwriting each other.
  const temporary = resolved + '.' + randomUUID() + '.format-gate.tmp'
  try {
    await writeFile(temporary, formatted, 'utf8')
    await chmod(temporary, info.mode)
    await rename(temporary, resolved)
  } catch {
    await rm(temporary, { force: true })
    return notice(`format-gate could not write formatted ${filePath} back to disk.`)
  }
  return notice(`format-gate normalised ${filePath} with the ${adapter.id} formatter.`)
}
/**
 * Mount the pre-execute gate and the post-write formatter when configured.
 * @param ctx - plugin context.
 * @param runtime - plugin runtime.
 */
export function mountToolGate(ctx: Context, runtime: Runtime): void {
  // The gate flags are volatile, so the listeners mount once and read them per call.
  ctx.on('tools/pre-execute', (exec, next) => gateCall(runtime, exec, next))
  ctx.on('tools/post-execute', (exec, result, next) => formatCommitted(runtime, exec, result, next))
}
