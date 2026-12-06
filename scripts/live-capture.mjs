/** Capture one DOM element from a page through the Chrome DevTools Protocol. @module dsh-format-gate/live-capture */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const BINARIES = [
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
]

/**
 * Find an installed Chromium browser.
 * @returns the executable path, or undefined.
 */
export function findBrowser() {
  return BINARIES.find((candidate) => existsSync(candidate))
}

/**
 * Capture one element with even padding on every side.
 * @param url - page URL (file:// or http://).
 * @param options - selector, output path, padding, scale, timeout.
 * @returns the output path and the captured size.
 */
export async function captureElement(url, options) {
  const selector = options.selector ?? '[data-format-gate-card]'
  const padding = options.padding ?? 14
  const scale = options.scale ?? 2
  const timeoutMs = options.timeout ?? 30000
  const binary = findBrowser()
  if (binary === undefined) throw new Error('no Chrome or Edge found for the capture')

  const profile = mkdtempSync(join(tmpdir(), 'dsh-format-gate-capture-'))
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

  try {
    let ws
    while (Date.now() < deadline) {
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(stderr)
      if (match !== null) {
        const port = new URL(match[1]).port
        const list = await fetch('http://127.0.0.1:' + port + '/json/list').then((response) => response.json()).catch(() => [])
        const page = list.find((target) => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string')
        if (page !== undefined) { ws = page.webSocketDebuggerUrl; break }
      }
      await sleep(200)
    }
    if (ws === undefined) throw new Error('the browser did not expose a debugging endpoint')

    const socket = new WebSocket(ws)
    await new Promise((done) => socket.addEventListener('open', done, { once: true }))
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

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.navigate', { url })

    let box
    while (Date.now() < deadline) {
      const result = await send('Runtime.evaluate', {
        expression: `(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (node === null) return null; const rect = node.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }; })()`,
        returnByValue: true,
      })
      const value = result.result?.value
      if (value !== null && value !== undefined && value.width > 0) { box = value; break }
      await sleep(200)
    }
    if (box === undefined) throw new Error('no element matched ' + selector + ' within ' + timeoutMs + ' ms')

    const shot = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: {
        x: Math.max(0, box.x - padding),
        y: Math.max(0, box.y - padding),
        width: box.width + padding * 2,
        height: box.height + padding * 2,
        scale,
      },
    })
    mkdirSync(dirname(options.out), { recursive: true })
    writeFileSync(options.out, Buffer.from(shot.data, 'base64'))
    socket.close()
    return { path: options.out, width: Math.round(box.width + padding * 2), height: Math.round(box.height + padding * 2) }
  } finally {
    child.kill()
    await sleep(300)
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } catch {
      // The browser may still hold the profile directory; a temp directory is harmless.
    }
  }
}
