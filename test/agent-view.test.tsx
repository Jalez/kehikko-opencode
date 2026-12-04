import { afterAll, beforeAll, mock, test } from 'bun:test'
import { act, cleanup, render } from '@testing-library/react'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MESSAGE, PROTOCOL } from 'kehikot-module-protocol'
import { expectAgentConformance } from 'kehikot-module-protocol/testing'

/**
 * The `agent.tasks` view contract (protocol 2.121.0, `expectAgentConformance.view`): the view at `/app?session=<id>`
 * shows ANY conversation this module keeps — here one placed in a project's record that no task started — lands when
 * the host greets it and sends `kehikot.opened` with `go`, and takes what is typed. The page is the real `App` at the view's address,
 * its server the real door (`/api/tasks/view` through the page's ticket), its terminal the real `TerminalView` with a
 * stand-in emulator and socket (the pattern of `terminal-view.test.tsx`).
 */

const emulators: FakeTerminal[] = []
class FakeTerminal {
  cols = 80
  rows = 24
  options: Record<string, unknown> = {}
  disposed = false
  private typed: ((data: string) => void) | null = null
  constructor() {
    emulators.push(this)
  }
  loadAddon(addon: { activate?: (terminal: FakeTerminal) => void }) {
    addon.activate?.(this)
  }
  open() {}
  focus() {}
  write(_data: string | Uint8Array, parsed?: () => void) {
    parsed?.()
  }
  onRender() {
    return { dispose() {} }
  }
  onData(heard: (data: string) => void) {
    this.typed = heard
    return { dispose: () => void (this.typed = null) }
  }
  attachCustomKeyEventHandler() {}
  scrollToBottom() {}
  type(data: string) {
    this.typed?.(data)
  }
  clearSelection() {}
  dispose() {
    this.disposed = true
  }
}
class FakeFit {
  activate() {}
  fit() {}
}
class FakeSearch {
  activate() {}
  findNext() {
    return false
  }
  findPrevious() {
    return false
  }
  clearDecorations() {}
  onDidChangeResults() {
    return { dispose() {} }
  }
}
mock.module('@xterm/xterm', () => ({ Terminal: FakeTerminal }))
mock.module('@xterm/addon-fit', () => ({ FitAddon: FakeFit }))
mock.module('@xterm/addon-search', () => ({ SearchAddon: FakeSearch }))
mock.module('@xterm/xterm/css/xterm.css', () => ({}))
/* `sessions.test.tsx` stands a fake in for the terminal view, and bun's `mock.module` holds for the whole run: the
   page here gets the real one (by a specifier of its own, as `terminal-view.test.tsx` does). */
const real = '../src/view/terminal-view.tsx?real'
const realTerminal = (await import(real)) as typeof import('../src/view/terminal-view.tsx')
mock.module('../src/view/terminal-view.tsx', () => realTerminal)

const sockets: FakeSocket[] = []
class FakeSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  readyState = FakeSocket.CONNECTING
  sent: string[] = []
  binaryType = 'blob'
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number; reason: string }) => void) | null = null
  onerror: (() => void) | null = null
  constructor(readonly url: string) {
    sockets.push(this)
  }
  send(frame: string) {
    this.sent.push(frame)
  }
  close() {
    this.readyState = FakeSocket.CLOSED
  }
  addEventListener() {}
  removeEventListener() {}
}
class FakeObserver {
  observe() {}
  disconnect() {}
}

const saved = { WebSocket: globalThis.WebSocket, ResizeObserver: globalThis.ResizeObserver }
const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
const made: string[] = []
beforeAll(() => {
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket
  globalThis.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 400 })
})
afterAll(() => {
  globalThis.WebSocket = saved.WebSocket
  globalThis.ResizeObserver = saved.ResizeObserver
  if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width)
  if (height) Object.defineProperty(HTMLElement.prototype, 'clientHeight', height)
  for (const one of made) rmSync(one, { recursive: true, force: true })
})

const turn = (ms = 0) => act(() => new Promise((done) => setTimeout(done, ms)))

test('the agent.tasks view shows any conversation by its id, lands when greeted with go, and takes what is typed', async () => {
  const { MANIFEST } = await import('../manifest.ts')
  const { answer, TICKET } = await import('../doors.ts')
  const { assign } = await import('../record.ts')
  const { App } = await import('../src/app.tsx')
  const { taskSession } = await import('../src/view/task-view.tsx')
  const project = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-opencode-view-')))
  made.push(project)
  const WRITING = { epic: 'thesis', parts: [], kehikko: { key: 'k1a2b3c4' }, kehikkoName: 'writing' }
  const KEPT = 'ses_7777777777abcdefKEPT'

  /* The page's server: the real door for its reads, through the page's ticket; anything else it asks answers empty. */
  const wasFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://module.invalid/app')
    if (url.pathname.startsWith('/api/tasks/view')) {
      const said = await answer('GET', '/api/tasks/view', url.searchParams, null, TICKET)
      return Response.json(said?.body ?? null, { status: said?.status ?? 404 })
    }
    return new Response('{}', { status: 404 })
  }) as typeof fetch


  try {
  await expectAgentConformance.view({
    manifest: MANIFEST,
    conversation: async () => {
      /* Placed in the project's record, as a conversation the person started here is: no task, no run. */
      assign(project, WRITING, KEPT, { own: false })
      return KEPT
    },
    show: async (path) => {
      const search = new URL(path, 'http://module.invalid').search
      const session = taskSession(search)
      if (!session) throw new Error(`the view at ${path} names no conversation`)
      const sent: Record<string, unknown>[] = []
      const parent = { postMessage: (message: unknown) => void sent.push(message as Record<string, unknown>) }
      const say = (data: unknown) => act(() => void window.dispatchEvent(new MessageEvent('message', { data, source: parent as never, origin: '' })))
      ;(window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(`http://module.invalid${path}`)
      const view = render(<App />)
      /* The host greets the framed view, with the project it stands in. */
      say({ type: MESSAGE.HELLO, protocol: PROTOCOL, session: 'host-1', context: { epic: 'thesis', parts: [], theme: 'dark', projectPath: project } })
      for (let n = 0; n < 20 && !sockets.length; n += 1) await turn(10)
      const socket = () => sockets.at(-1)!
      if (sockets.length) {
        await act(async () => {
          socket().readyState = FakeSocket.OPEN
          socket().onopen?.()
        })
      }
      return {
        showing: () => {
          const shown = view.container.querySelector('[data-task-view]')?.getAttribute('data-task-view') ?? null
          /* What the terminal was asked to open, as the server hears it. */
          const opened = sockets.length ? (JSON.parse(socket().sent[0] ?? '{}') as { session?: string }).session ?? null : null
          return shown !== null && shown === opened ? shown : null
        },
        opened: async (message) => {
          const before = sent.length
          say(message)
          for (let n = 0; n < 50; n += 1) {
            const landed = sent.slice(before).find((one) => one.type === MESSAGE.LANDED)
            if (landed) return landed as never
            await turn(20)
          }
          return null
        },
        type: async (text) => {
          const before = socket().sent.length
          await act(async () => emulators.filter((one) => !one.disposed).at(-1)!.type(text))
          const typed = socket()
            .sent.slice(before)
            .map((frame) => (JSON.parse(frame) as { d?: string }).d ?? '')
            .join('')
          return typed.length ? typed : null
        },
        close: () => {
          cleanup()
          ;(window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('about:blank')
        },
      }
    },
  })
  } finally {
    globalThis.fetch = wasFetch
  }
}, 30_000)
