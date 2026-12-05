/** DSH bundle plugin: gate and auto-format Markdown, YAML, and extensible formats. @module dsh-format-gate */

import type { Context } from '@deepseek-ai/cordis'
import { Config, resolveConfig, type PartialConfig, type RootConfig } from './config.ts'
import { buildGateTool } from './gate-tool.ts'
import { createRuntime } from './runtime.ts'
import { mountToolGate } from './tool-gate.ts'

export { Config }
export type { PartialConfig, RootConfig }
export type { FormatAdapter } from './types.ts'
export type { FormatGateRegistry } from './registry.ts'

/** Plugin name used by the bundle row. */
export const name = 'format-gate'

/** Services the plugin requires before mounting. */
export const inject = ['tools']

/**
 * Register the `format_gate` tool, the adapter registry service, and the tool-call listeners.
 * @param ctx - plugin context carrying the tool registry.
 * @param config - deployment config, already validated by {@link Config}.
 */
export function apply(ctx: Context, config: RootConfig): void {
  const resolved = resolveConfig(config)
  if (!resolved.enabled) return
  const runtime = createRuntime(ctx, resolved)
  ctx.provide('formatGate', runtime.registry)
  ctx.tools.register(buildGateTool(runtime))
  mountToolGate(ctx, runtime)
}

