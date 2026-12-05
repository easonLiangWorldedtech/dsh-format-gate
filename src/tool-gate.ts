/** Tool-call listeners: the pre-execute gate and the post-write formatter. @module dsh-format-gate/tool-gate */

import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { PostToolDecision, PreToolDecision, ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { hiddenCharFindings } from './hidden-chars.ts'
import { applySeverities } from './rules.ts'
import type { Runtime } from './runtime.ts'
import type { Finding, GateOptions } from './types.ts'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'format-gate': { kind: 'format-gate' }
  }
}

type Payload =
  | { kind: 'write'; path: string; source: string }
  | { kind: 'edit'; path: string; oldString: string; newString: string }

/**
 * Read the `file_path` argument of a mutation call.
 * @param exec - the pending call.
 * @returns the path, or undefined.
 */
function filePathOf(exec: ToolExecution): string | undefined {
  const args = exec.arguments
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return undefined
  const value = (args as { [key: string]: unknown }).file_path
  return typeof value === 'string' ? value : undefined
}

/**
 * Extract the md/yaml payload a mutation call would write.
 * @param exec - the pending call.
 * @returns the payload, or undefined when the call carries none.
 */
function extractPayload(exec: ToolExecution): Payload | undefined {
  const args = exec.arguments
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return undefined
  const record = args as { [key: string]: unknown }
  const filePath = record.file_path
  if (typeof filePath !== 'string') return undefined
  if (exec.name === 'write') return typeof record.content === 'string' ? { kind: 'write', path: filePath, source: record.content } : undefined
  if (exec.name === 'edit') {
    const oldString = record.old_string
    const newString = record.new_string
    if (typeof oldString !== 'string' || typeof newString !== 'string') return undefined
    return { kind: 'edit', path: filePath, oldString, newString }
  }
  return undefined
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
    return current.replace(payload.oldString, payload.newString)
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
  const lines = findings.slice(0, 10).map(finding => `- ${finding.rule}${finding.line === undefined ? '' : ':' + finding.line}: ${finding.message}`)
  return `format-gate rejected ${target}:\n${lines.join('\n')}`
}

/**
 * Gate the source of a pending call and return the policy decision.
 * @param runtime - plugin runtime.
 * @param exec - the pending call.
 * @param next - delegation for allow.
 * @returns the decision.
 */
async function gateCall(runtime: Runtime, exec: ToolExecution, next: () => Promise<PreToolDecision>): Promise<PreToolDecision> {
  const filePath = filePathOf(exec)
  if (filePath === undefined) return next()
  const config = runtime.configFor({ agent: exec.agent, path: filePath })
  if (!config.gate.onToolCalls || !config.gate.tools.includes(exec.name)) return next()
  const adapter = runtime.registry.resolve(filePath)
  if (adapter === undefined) return next()
  const payload = extractPayload(exec)
  if (payload === undefined) return next()
  const source = await simulatedSource(payload, runtime.resolvePath(filePath, exec.agent))
  if (source === undefined) return next()
  const options: GateOptions = { severities: config.rules, maxFindings: 20, signal: exec.signal }
  const adapterFindings = await adapter.gate(source, options)
  const visible = applySeverities([...adapterFindings, ...hiddenCharFindings(source, options)], config.rules)
  const errors = visible.filter(finding => finding.severity === 'error')
  const warnings = visible.filter(finding => finding.severity === 'warn')
  if (errors.length > 0) {
    const reason = describeFindings(filePath, errors)
    return config.gate.on.error === 'ask' ? { kind: 'ask', reason } : { kind: 'deny', reason }
  }
  if (warnings.length > 0 && config.gate.on.warn === 'ask') return { kind: 'ask', reason: describeFindings(filePath, warnings) }
  return next()
}

/**
 * Format the committed file after a successful mutation call.
 * @param runtime - plugin runtime.
 * @param exec - the completed call.
 * @param result - the dispatch outcome.
 * @param next - delegation for the unchanged outcome.
 * @returns the decision.
 */
async function formatCommitted(runtime: Runtime, exec: ToolExecution, result: Readonly<ToolExecutionResult>, next: () => Promise<PostToolDecision>): Promise<PostToolDecision> {
  const filePath = filePathOf(exec)
  if (filePath === undefined) return next()
  const config = runtime.configFor({ agent: exec.agent, path: filePath })
  if (!config.gate.formatOnWrite || !config.format.enabled) return next()
  if (!config.gate.tools.includes(exec.name) || result.isError) return next()
  const adapter = runtime.registry.resolve(filePath)
  if (adapter === undefined || adapter.format === undefined) return next()
  const resolved = runtime.resolvePath(filePath, exec.agent)
  let source: string
  try {
    source = await readFile(resolved, 'utf8')
  } catch {
    return next()
  }
  let formatted: string
  try {
    formatted = await adapter.format(source, { printWidth: config.format.printWidth, tabWidth: config.format.tabWidth })
  } catch {
    return next()
  }
  if (formatted === source) return next()
  const notice = (text: string) => ({
    kind: 'accept' as const,
    additionalContexts: [createUserMessage({ content: [{ type: 'text' as const, text }], source: { kind: 'format-gate' as const } })],
  })
  const temporary = `${resolved}.format-gate.tmp`
  try {
    await writeFile(temporary, formatted, 'utf8')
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
  const base = runtime.config
  if (!base.gate.onToolCalls && !base.gate.formatOnWrite) return
  ctx.on('tools/pre-execute', (exec, next) => gateCall(runtime, exec, next))
  ctx.on('tools/post-execute', (exec, result, next) => formatCommitted(runtime, exec, result, next))
}

