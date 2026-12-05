import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import * as plugin from '../src/index.ts'
import { resolveConfig } from '../src/config.ts'

describe('plugin boot', () => {
  it('registers the tool, the registry service, and unwinds on disposal', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const fiber = ctx.plugin(plugin, resolveConfig(undefined))
    await fiber
    const names = ctx.tools.schemas().map((schema) => schema.name)
    expect(names).toContain('format_gate')
    expect(ctx.formatGate.resolve('a.md')?.id).toBe('markdown')
    expect(ctx.formatGate.resolve('a.yaml')?.id).toBe('yaml')
    expect(ctx.formatGate.resolve('a.txt')).toBeUndefined()
    await fiber.dispose()
    expect(ctx.tools.schemas().map((schema) => schema.name)).not.toContain('format_gate')
  })

  it('honors the toolName config and skips mounting when disabled', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const fiber = ctx.plugin(plugin, resolveConfig({ toolName: 'custom_gate' }))
    await fiber
    expect(ctx.tools.schemas().map((schema) => schema.name)).toContain('custom_gate')
    await fiber.dispose()
    const disabled = new Context()
    await disabled.plugin(SystemPrompt)
    await disabled.plugin(ToolRuntime)
    const off = disabled.plugin(plugin, resolveConfig({ enabled: false }))
    await off
    expect(disabled.tools.schemas()).toEqual([])
    await off.dispose()
    await disabled.fiber.dispose()
  })
})
