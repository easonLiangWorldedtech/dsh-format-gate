/**
 * Docs gate: every maintained document keeps an English/Chinese pair that stays structurally aligned.
 *
 * Checks the pair set, the language switch line, heading counts, fenced blocks and tables, and that
 * relative Markdown links resolve.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const PAIRS = ['README', 'SPEC', 'ROADMAP', 'AGENTS']
const problems = []

const count = (source, pattern) => (source.match(pattern) ?? []).length

function checkFile(name) {
  const path = join(root, name)
  if (!existsSync(path)) {
    problems.push('missing ' + name)
    return undefined
  }
  const source = readFileSync(path, 'utf8')
  const fences = count(source, /^```/gm)
  if (fences % 2 !== 0) problems.push(name + ': unbalanced code fence')
  for (const match of source.matchAll(/\]\(([^)#][^)]*)\)/g)) {
    const target = match[1]
    if (/^[a-z]+:/i.test(target) || target.startsWith('<')) continue
    const resolved = resolve(dirname(path), target.split('#')[0])
    if (!existsSync(resolved)) problems.push(name + ': broken link ' + target)
  }
  return source
}

for (const stem of PAIRS) {
  const english = checkFile(stem + '.md')
  const chinese = checkFile(stem + '.zh.md')
  if (english === undefined || chinese === undefined) continue
  if (!english.includes('(' + stem + '.zh.md)')) problems.push(stem + '.md: missing link to ' + stem + '.zh.md')
  if (!chinese.includes('(' + stem + '.md)')) problems.push(stem + '.zh.md: missing link to ' + stem + '.md')
  const pairs = [
    ['## ', /^## /gm],
    ['### ', /^### /gm],
    ['code fence', /^```/gm],
    ['table separator', /^\| ---/gm],
  ]
  if (stem === 'README') {
    const images = [...chinese.matchAll(/\]\(([^)]*\.png)\)/g)].map((match) => match[1])
    for (const image of images) {
      if (!image.includes('.zh')) problems.push('README.zh.md: screenshot is not the Chinese build: ' + image)
    }
  }
  for (const [label, pattern] of pairs) {
    const left = count(english, pattern)
    const right = count(chinese, pattern)
    if (left !== right) problems.push(stem + ': ' + label + ' count ' + left + ' (en) vs ' + right + ' (zh)')
  }
}

const releaseDir = join(root, 'docs', 'releases')
for (const name of readdirSync(releaseDir).filter((entry) => /^v\d+\.\d+\.\d+\.md$/.test(entry))) {
  const stem = name.slice(0, -3)
  const chineseName = stem + '.zh.md'
  const chinesePath = join(releaseDir, chineseName)
  if (!existsSync(chinesePath)) {
    problems.push('docs/releases/' + name + ': missing ' + chineseName)
    continue
  }
  const english = readFileSync(join(releaseDir, name), 'utf8')
  const chinese = readFileSync(chinesePath, 'utf8')
  if (!english.includes('(' + chineseName + ')')) problems.push('docs/releases/' + name + ': missing link to ' + chineseName)
  if (!chinese.includes('(' + name + ')')) problems.push('docs/releases/' + chineseName + ': missing link to ' + name)
  for (const [label, pattern] of [['section heading', /^### /gm], ['bullet', /^- /gm]]) {
    const left = count(english, pattern)
    const right = count(chinese, pattern)
    if (left !== right) problems.push('docs/releases/' + name + ': ' + label + ' count ' + left + ' (en) vs ' + right + ' (zh)')
  }
}

if (problems.length > 0) {
  console.error('docs gate failed:')
  for (const problem of problems) console.error('  ' + problem)
  process.exitCode = 1
} else {
  console.log('docs gate: ' + PAIRS.length + ' bilingual pairs aligned')
}
