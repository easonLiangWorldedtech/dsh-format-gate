import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as plugin from '../src/index.ts'
import { resolveConfig } from '../src/config.ts'


/**
 * Whether the registry exposes one tool, across DSH versions.
 * @param ctx - booted context.
 * @param name - tool name.
 * @returns true when the tool is registered.
 */
function hasTool(ctx: Context, name: string): boolean {
  const registry = ctx.tools as unknown as { schemas?: () => { name: string }[] }
  if (typeof registry.schemas === 'function') return registry.schemas().some((schema) => schema.name === name)
  return ctx.tools.get(name) !== undefined
}

type Plugin = Parameters<Context['plugin']>[0]

/**
 * Load one optional plugin module, accepting a default export or a namespace plugin.
 * @param name - package specifier.
 * @returns the plugin, or undefined when the package is absent.
 */
async function optionalPlugin(name: string): Promise<Plugin | undefined> {
  try {
    const loaded = (await import(name)) as { default?: Plugin } & Record<string, unknown>
    return loaded.default ?? (loaded as unknown as Plugin)
  } catch {
    return undefined
  }
}

/**
 * Boot the services a tool registration needs on this DSH version.
 * @param ctx - empty context.
 * @returns the same context after activation.
 */
async function bootServices(ctx: Context): Promise<Context> {
  const [persisted, projections, native] = await Promise.all([
    optionalPlugin('@deepseek-ai/dsh-session-data-persisted'),
    optionalPlugin('@deepseek-ai/dsh-session-projection'),
    optionalPlugin('@deepseek-ai/dsh-tool-registry-native'),
  ])
  if (persisted !== undefined) await ctx.plugin(persisted)
  if (projections !== undefined) await ctx.plugin(projections)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  if (native !== undefined) await ctx.plugin(native)
  return ctx
}
describe('plugin boot', () => {
  it('registers the tool, the registry service, and unwinds on disposal', async () => {
    const ctx = new Context()
    await bootServices(ctx)
    const fiber = ctx.plugin(plugin, resolveConfig(undefined))
    await fiber
    expect(hasTool(ctx, 'format_gate')).toBe(true)
    expect(ctx.formatGate.resolve('a.md')?.id).toBe('markdown')
    expect(ctx.formatGate.resolve('a.yaml')?.id).toBe('yaml')
    expect(ctx.formatGate.resolve('a.txt')).toBeUndefined()
    await fiber.dispose()
    expect(hasTool(ctx, 'format_gate')).toBe(false)
  })

  it('honors the toolName config and skips mounting when disabled', async () => {
    const ctx = new Context()
    await bootServices(ctx)
    const fiber = ctx.plugin(plugin, resolveConfig({ toolName: 'custom_gate' }))
    await fiber
    expect(hasTool(ctx, 'custom_gate')).toBe(true)
    await fiber.dispose()
    const disabled = new Context()
    await bootServices(disabled)
    const off = disabled.plugin(plugin, resolveConfig({ enabled: false }))
    await off
    expect(hasTool(disabled, 'format_gate')).toBe(false)
    await off.dispose()
    await disabled.fiber.dispose()
  })
})
