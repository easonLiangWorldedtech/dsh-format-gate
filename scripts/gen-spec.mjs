// Emit spec/tool.schema.json from the registered tool definition.
// The runtime schema is the source of truth; SPEC.md documents the same fields.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildGateTool } from '../lib/gate-tool.js'
import { createRuntime } from '../lib/runtime.js'
import { resolveConfig } from '../lib/config.js'

const here = dirname(fileURLToPath(import.meta.url))
const stubContext = { on: () => () => undefined, get: () => undefined }
const runtime = createRuntime(stubContext, resolveConfig(undefined))
const tool = buildGateTool(runtime)
const document = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: tool.name,
  description: tool.description,
  parameters: tool.parameters,
  output: tool.output.schema,
}
const target = resolve(here, '..', 'spec', 'tool.schema.json')
mkdirSync(dirname(target), { recursive: true })
writeFileSync(target, JSON.stringify(document, null, 2) + '\n')
console.log(target)
