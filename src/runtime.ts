/** Per-fiber runtime: adapter registry, mode tracking, and effective config. @module dsh-format-gate/runtime */

import { resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import {
  configAdapter,
  cssAdapter,
  htmlAdapter,
  javascriptAdapter,
  jsonAdapter,
  jsoncAdapter,
  lessAdapter,
  markdownAdapter,
  scssAdapter,
  typescriptAdapter,
  yamlAdapter,
} from './adapters.ts'
import type { AppliedConfig, FormatSpecConfig, RootConfig } from './config.ts'
import { fieldValue, snapshotConfig } from './config.ts'
import { createDraftStore, type DraftStore } from './drafts.ts'
import { createRegistry, type FormatGateRegistry } from './registry.ts'
import { shellAdapter } from './shell.ts'
import { effectiveConfig, workspaceRootOf, type ScopeInputs } from './scopes.ts'

/** Structural view of a live Agent; the plugin avoids depending on the agent package. */
export interface AgentLike {
  readonly session?: { readonly id: unknown }
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    'session/event'(
      session: { readonly id: unknown },
      event: { readonly type: string; readonly data?: { readonly active?: boolean } },
    ): void
    'agent/turn-stopping'(payload: {
      readonly agent?: AgentLike
      readonly turn: number
      readonly signal?: AbortSignal
    }): Promise<void> | void
  }
  interface Context {
    formatGate: FormatGateRegistry
  }
}

/** Services and derived state shared by the tool and the tool-call listeners. */
export interface Runtime {
  readonly registry: FormatGateRegistry
  readonly drafts: DraftStore
  readonly config: RootConfig
  configFor(input: { agent?: AgentLike; path?: string }): RootConfig
  modeOf(agent?: AgentLike): 'plan' | 'execute'
  presetOf(agent?: AgentLike): string | undefined
  root(agent?: AgentLike): string
  resolvePath(raw: string, agent?: AgentLike): string
}

interface WorkingDirectoryLike {
  get(session: unknown): string
}

interface AgentPresetsLike {
  presetForSession?(session: unknown): string | null
}

/**
 * Read an optional service without declaring an injection.
 * @param ctx - plugin context.
 * @param name - service name.
 * @returns the service value, or undefined.
 */
function optionalService<T>(ctx: Context, name: string): T | undefined {
  const store = ctx as Context & { get(service: string): unknown }
  return store.get(name) as T | undefined
}

/**
 * Create the runtime shared by the tool and the tool-call listeners.
 * @param ctx - plugin context.
 * @param config - resolved defaults.
 * @returns the runtime.
 */
export function createRuntime(ctx: Context, config: AppliedConfig): Runtime {
  const base = snapshotConfig(config)
  const registry = createRegistry()
  const drafts = createDraftStore()
  ctx.on('dispose' as never, () => {
    void drafts.dispose()
  })
  registry.registerAdapter(markdownAdapter())
  registry.registerAdapter(yamlAdapter())
  registry.registerAdapter(javascriptAdapter())
  registry.registerAdapter(typescriptAdapter())
  registry.registerAdapter(jsonAdapter())
  registry.registerAdapter(jsoncAdapter())
  registry.registerAdapter(cssAdapter())
  registry.registerAdapter(scssAdapter())
  registry.registerAdapter(lessAdapter())
  registry.registerAdapter(htmlAdapter())
  registry.registerAdapter(shellAdapter('sh'))
  registry.registerAdapter(shellAdapter('ps'))
  registry.registerAdapter(shellAdapter('cmd'))
  let customAdapters: (() => void)[] = []
  let formatsKey = ''
  /**
   * Rebuild the config-declared adapters when the live `formats` field changed.
   * @param formats - the current custom format declarations.
   */
  const syncAdapters = (formats: readonly FormatSpecConfig[]): void => {
    const key = JSON.stringify(formats)
    if (key === formatsKey) return
    formatsKey = key
    for (const dispose of customAdapters) dispose()
    customAdapters = []
    for (const spec of formats) {
      try {
        customAdapters.push(registry.registerAdapter(configAdapter(spec, base.format.plugins)))
      } catch (error) {
        // A duplicate or invalid declaration must not take the gate down; the settings page surfaces the text.
        console.warn(
          '[dsh-format-gate] custom format rejected: ' + (error instanceof Error ? error.message : String(error)),
        )
      }
    }
  }
  syncAdapters(base.formats)
  const modes = new Map<string, 'plan' | 'execute'>()
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'plan/mode') return
    modes.set(String(session.id), event.data?.active === true ? 'plan' : 'execute')
  })
  const root = (agent?: AgentLike): string => {
    const session = agent?.session
    const service = optionalService<WorkingDirectoryLike>(ctx, 'workingDirectory')
    return session === undefined || service === undefined ? process.cwd() : service.get(session)
  }
  const modeOf = (agent?: AgentLike): 'plan' | 'execute' => {
    const session = agent?.session
    return session === undefined ? 'execute' : (modes.get(String(session.id)) ?? 'execute')
  }
  const presetOf = (agent?: AgentLike): string | undefined => {
    const session = agent?.session
    const service = optionalService<AgentPresetsLike>(ctx, 'agentPresets')
    if (session === undefined || service?.presetForSession === undefined) return undefined
    return service.presetForSession(session) ?? undefined
  }
  const resolvePath = (raw: string, agent?: AgentLike): string => resolve(root(agent), raw)
  const configFor = (input: { agent?: AgentLike; path?: string }): RootConfig => {
    syncAdapters(fieldValue(config.formats))
    const inputs: ScopeInputs = { mode: modeOf(input.agent) }
    const preset = presetOf(input.agent)
    if (preset !== undefined) inputs.preset = preset
    if (input.path !== undefined) inputs.workspace = workspaceRootOf(resolvePath(input.path, input.agent))
    return effectiveConfig(snapshotConfig(config), inputs)
  }
  return { registry, drafts, config: base, configFor, modeOf, presetOf, root, resolvePath }
}
