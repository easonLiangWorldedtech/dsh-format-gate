/**
 * Snapshot the DSH design tokens used to style the plugin previews and checked by the style gate.
 *
 * Reads the token stylesheets from a DSH checkout (`DSH_CHECKOUT`, default `C:/work/deepseek-harness`)
 * and writes `scripts/dsh-tokens.json`: every `--dsw-*` name with its light and dark values.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const checkout = process.env.DSH_CHECKOUT ?? 'C:/work/deepseek-harness'
const styleRoot = join(checkout, 'packages', 'client', 'ui-theme', 'src', 'styles')
const FILES = ['base.css', 'design-platform.css', 'gradient-shadow-text.css']

const light = {}
const dark = {}
for (const file of FILES) {
  const source = readFileSync(join(styleRoot, file), 'utf8')
  let selector = ''
  for (const raw of source.split('\n')) {
    const line = raw.trim()
    if (line.endsWith('{')) {
      selector = line.slice(0, -1).trim()
      continue
    }
    if (line === '}') {
      selector = ''
      continue
    }
    if (selector === '') continue
    if (selector.includes("data-platform='darwin'")) continue
    const match = /^(--dsw-[a-z0-9-]+):\s*(.+);$/.exec(line)
    if (match === null) continue
    const target = selector.includes('data-ds-dark-theme') ? dark : light
    if (target[match[1]] === undefined) target[match[1]] = match[2]
  }
}

const names = [...new Set([...Object.keys(light), ...Object.keys(dark)])].sort()
const tokens = Object.fromEntries(names.map((name) => [name, { light: light[name] ?? null, dark: dark[name] ?? null }]))
writeFileSync(join(root, 'scripts', 'dsh-tokens.json'), JSON.stringify({ source: 'packages/client/ui-theme/src/styles', tokens }, null, 2) + '\n')
console.log('tokens: ' + names.length)
