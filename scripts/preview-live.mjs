/**
 * Capture the real format_gate card from a running DSH GUI.
 *
 * Usage: `node scripts/preview-live.mjs --url <gui-url> [--out docs/assets/preview-card-live.png]
 * [--selector "[data-format-gate-card]"] [--scale 2] [--timeout 30000]`.
 * The URL must be a page that already shows a card; the script fails with a clear message otherwise.
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf('--' + name)
  return index >= 0 && index + 1 < args.length ? args[index + 1] : fallback
}
const url = option('url', process.env.DSH_GUI_URL)
const selector = option('selector', '[data-format-gate-card]')
const scale = Number(option('scale', '2'))
const timeoutMs = Number(option('timeout', '30000'))
const out = resolve(root, option('out', 'docs/assets/preview-card-live.png'))

if (url === undefined) {
  console.error('preview:live needs --url <gui-url> (the page that shows a format_gate card), or DSH_GUI_URL.')
  process.exit(1)
}

const BINARIES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
]
const binary = BINARIES.find((candidate) => existsSync(candidate))
if (binary === undefined) {
  console.error('preview:live needs Chrome or Edge installed.')
  process.exit(1)
}

const profile = mkdtempSync(join(tmpdir(), 'dsh-format-gate-live-'))
const child = spawn(binary, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  '--remote-debugging-port=0',
  '--user-data-dir=' + profile,
  '--window-size=1600,1200',
  url,
], { stdio: ['ignore', 'pipe', 'pipe'] })

let stderr = ''
child.stderr.on('data', (chunk) => { stderr += String(chunk) })

const deadline = Date.now() + timeoutMs
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

async function endpoint() {
  while (Date.now() < deadline) {
    const match = /DevTools listening on (ws:\/\/\S+)/.exec(stderr)
    if (match !== null) {
      const port = new URL(match[1]).port
      const list = await fetch('http://127.0.0.1:' + port + '/json/list').then((response) => response.json()).catch(() => [])
      const page = list.find((target) => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string')
      if (page !== undefined) return page.webSocketDebuggerUrl
    }
    await sleep(200)
  }
  throw new Error('the browser did not expose a debugging endpoint')
}

function client(socket) {
  let nextId = 1
  const pending = new Map()
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data))
    const entry = pending.get(message.id)
    if (entry === undefined) return
    pending.delete(message.id)
    if (message.error !== undefined) entry.reject(new Error(message.error.message))
    else entry.resolve(message.result)
  })
  const send = (method, params = {}) => new Promise((resolveCall, rejectCall) => {
    const id = nextId++
    pending.set(id, { resolve: resolveCall, reject: rejectCall })
    socket.send(JSON.stringify({ id, method, params }))
  })
  return send
}

try {
  const ws = await endpoint()
  const socket = new WebSocket(ws)
  await new Promise((done) => socket.addEventListener('open', done, { once: true }))
  const send = client(socket)
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.navigate', { url })

  let rect
  while (Date.now() < deadline) {
    const result = await send('Runtime.evaluate', {
      expression: `(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (node === null) return null; const box = node.getBoundingClientRect(); return { x: box.x + window.scrollX, y: box.y + window.scrollY, width: box.width, height: box.height }; })()`,
      returnByValue: true,
    })
    const value = result.result?.value
    if (value !== null && value !== undefined && value.width > 0) {
      rect = value
      break
    }
    await sleep(500)
  }
  if (rect === undefined) {
    throw new Error('no element matched ' + selector + ' within ' + timeoutMs + ' ms; open a conversation that shows a format_gate card and pass its URL')
  }
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: rect.x, y: rect.y, width: rect.width + 2, height: rect.height + 2, scale },
    captureBeyondViewport: true,
  })
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, Buffer.from(shot.data, 'base64'))
  console.log('captured ' + out + ' (' + Math.round(rect.width) + 'x' + Math.round(rect.height) + ' at ' + scale + 'x)')
  socket.close()
} catch (error) {
  console.error('preview:live failed: ' + (error instanceof Error ? error.message : String(error)))
  process.exitCode = 1
} finally {
  child.kill()
  await new Promise((done) => setTimeout(done, 500))
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  } catch {
    // The browser may still hold the profile directory; a temp directory is harmless.
  }
}
