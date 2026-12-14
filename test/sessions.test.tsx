import { afterEach, describe, expect, mock, test } from 'bun:test'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { footerItemsSchema as footersSchema, headerItemsSchema } from 'kehikot-module-protocol'
import { resetServerStanding } from 'kehikot-module-protocol/client'
import { Profiler, useEffect, useRef } from 'react'

import type { Listing, Row } from '../doors.ts'
import { contextOf, emptyGauge, readUsage, usageOf } from '../meter.ts'
import type { ActivityRow, Notice, SessionsChanged, Stated } from '../live.ts'
import { NOTICES } from '../manifest.ts'
import type { Api } from '../src/api.ts'
import type { Hosted } from '../src/app.tsx'
import { LAND_WITHIN_MS, NOT_OPENED, asksLive, itemSession, landingStep, showStep } from '../src/view/conversations.ts'
import { FURTHER_UP } from 'kehikot-agent-kit/page/land-on'
import { standing } from '../src/view/places.ts'
import type { Said, Standing, Target } from '../src/view/terminal-view.tsx'

/**
 * The component that keeps a session per place, rendered with a stand-in for
 * the terminal.
 *
 * The real `TerminalView` builds an xterm emulator and opens a socket;
 * neither exists in `happy-dom` and neither is the thing under test. What
 * matters here is what the parent DOES when the canvas speaks: what it opens,
 * what it asks before opening, and which views it leaves alone. So the
 * stand-in records every mount and unmount by what it was asked to open, and
 * hands the test the two callbacks the server would drive.
 *
 * `mock.module` has to run before `app.tsx` is imported, which is why the
 * import of `Sessions` is dynamic and below it.
 */

interface Mounted {
  target: Target
  tell: (standing: Standing) => void
  say: (said: Said) => void
}
const mounted: Mounted[] = []
const unmounted: Target[] = []
const which = (kehikko: Extract<Target, { what: 'session' }>['place']['kehikko']) => (kehikko === null ? '-' : 'key' in kehikko ? `key:${kehikko.key}` : kehikko.id)
const naming = (target: Target) => (target.what === 'install' ? 'install' : target.what === 'watch' ? `watch:${target.session}` : `${target.place.parts.join('+') || 'whole'}@${which(target.place.kehikko)}:${target.session ?? 'new'}`)

/** What Compact or Clear the view on screen was asked to type, in order. */
const typed: string[] = []
/** What answers the view on screen was asked to type, from the tile (protocol 2.58.0). */
const answered: string[] = []

mock.module('../src/view/terminal-view.tsx', () => ({
  TerminalView: ({ target, shown, watched, background, onStanding, onSaid, commands, typer }: { target: Target; shown: boolean; watched?: boolean; background?: boolean; onStanding?: (s: Standing) => void; onSaid?: (s: object) => void; commands?: { current: ((which: string) => boolean) | null }; typer?: { current: ((text: string) => boolean) | null } }) => {
    /* As the real view does: the view on screen is what Compact and Clear go through. */
    if (commands) commands.current = (which) => (typed.push(which), true)
    if (typer) typer.current = (text) => (answered.push(text), true)
    /* The callbacks as they are NOW, as the real view holds them: it reads them from a ref on every call. */
    const latest = useRef({ onStanding, onSaid })
    latest.current = { onStanding, onSaid }
    useEffect(() => {
      const mine: Mounted = { target, tell: (next) => latest.current.onStanding?.(next), say: (said) => latest.current.onSaid?.(said) }
      mounted.push(mine)
      return () => {
        unmounted.push(target)
        mounted.splice(mounted.indexOf(mine), 1)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    return <div data-terminal={naming(target)} data-shown={shown ? 'yes' : 'no'} data-watched={(watched ?? shown) ? 'yes' : 'no'} data-background={background ? 'yes' : 'no'} data-path={target.what === 'session' ? target.projectPath : ''} />
  },
  /* Go to it's key gate (protocol 2.120.0): its own behaviour is the agent kit's `releaseGate`, tested there. */
  keyGate: { arm: () => {}, pass: () => true },
}))

const { Sessions: Real } = await import('../src/app.tsx')
/* A new session waits for the canvas to stop moving; here it does not have to, except where that wait is the thing under test. */
const Sessions = (props: Parameters<typeof Real>[0]) => <Real settleMs={0} {...props} />

const P = '/Users/someone/Projects/thesis'
const row = (id: string, more: Partial<Row> = {}): Row => ({ id, label: '', lastActive: null, running: false, ...more })

/** A server in a variable: what each place holds, and what was asked of it. */
function server(start: Record<string, Row[]> = {}) {
  const held: Record<string, Row[]> = { ...start }
  const state = { found: '/bin/claude' as string | null, lacks: null as string | null, running: [] as Listing['running'], others: [] as Row[], own: undefined as string | null | undefined, current: undefined as string | null | undefined }
  const asked: string[] = []
  /** What the page asked to have brought across to a kehikko's key, in order with the reads. */
  const order: string[] = []
  const api: Api = {
    rekey: async (_projectPath, kehikko) => {
      order.push(`rekey ${kehikko.key} ${kehikko.name} ${kehikko.id}`)
      await new Promise((done) => setTimeout(done, 1))
      order.push('rekeyed')
    },
    place: async (_projectPath, key) => {
      asked.push(key)
      order.push(`read ${key}`)
      return {
        ok: true,
        program: { name: 'OpenCode', found: state.found, foundAt: state.found, looked: ['/usr/bin', '/Users/someone/.local/bin'], where: 'PATH, ~/.local/bin', lacks: state.lacks, install: { line: 'curl -fsSL https://claude.ai/install.sh | bash', lands: '~/.local/bin/claude' }, asked: 'yes' },
        sessions: held[key] ?? [],
        others: state.others,
        running: state.running,
        ...(state.own !== undefined ? { own: state.own } : {}),
        ...(state.current !== undefined ? { current: state.current } : {}),
      }
    },
    assign: async (_projectPath, key, session, own, kehikkoName) => {
      asked.push(`assign ${session} ${key}${own ? ' own' : ''} ${kehikkoName ?? ''}`.trimEnd())
      if (own) state.own = session
      /* As the record does: listed here, and no longer among the ones that belong nowhere. */
      const free = state.others.find((one) => one.id === session)
      if (free) {
        state.others = state.others.filter((one) => one.id !== session)
        held[key] = [...(held[key] ?? []), { ...free, unplaced: undefined }]
      }
    },
    end: async (session) => {
      asked.push(`end ${session}`)
      state.running = state.running.filter((one) => one.id !== session)
    },
    detach: async (_projectPath, key, session) => {
      asked.push(`detach ${session}`)
      const was = (held[key] ?? []).find((one) => one.id === session)
      held[key] = (held[key] ?? []).filter((one) => one.id !== session)
      /* Kept, and belonging nowhere. */
      if (was) state.others = [...state.others, { ...was, unplaced: true }]
    },
  }
  return { api, held, state, asked, order }
}

const at = (parts: string[] = [], kehikko = 3, epic: string | null = 'thesis', projectPath = P) =>
  standing({ where: 'hosted', projectPath, epic, parts: parts.map((id) => ({ id, picked: true })), kehikko: { id: kehikko, name: `k${kehikko}` } })!
/** The same, from a host that names the kehikko by its key (protocol 1.1.0). */
const keyed = (parts: string[] = [], id = 3, key = '4072c9e5', name = 'writing') =>
  standing({ where: 'hosted', projectPath: P, epic: 'thesis', parts: parts.map((part) => ({ id: part, picked: true })), kehikko: { id, name, key } })!
const KEY = (parts: string[] = [], kehikko = 3) => at(parts, kehikko).key

/* Twice: what the server said is drawn when the first round ends, and a new session is started on a timer set by that drawing. */
const round = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))))
const flush = async () => {
  await round()
  await round()
}
const shown = (container: HTMLElement) => [...container.querySelectorAll('[data-shown="yes"]')].map((one) => one.getAttribute('data-terminal'))
const all = (container: HTMLElement) => [...container.querySelectorAll('[data-terminal]')].map((one) => one.getAttribute('data-terminal'))
const view = (name: string) => mounted.find((one) => naming(one.target) === name)!

afterEach(() => {
  cleanup()
  typed.length = 0
  mounted.length = 0
  unmounted.length = 0
  sessionStorage.clear()
  localStorage.clear()
  resetServerStanding()
})

describe('the doors of the conversation on screen', () => {
  test('are asked again when another conversation comes on screen, with the containers as they were', async () => {
    const s = server({ [KEY(['methods'])]: [row('a')], [KEY(['results'])]: [row('b')] })
    const seen: string[] = []
    s.api.doors = async (session) => (seen.push(session), { added: session === 'b' ? ['notes'] : [], removed: [] })
    const { container, rerender } = render(<Sessions theme="dark" at={at(['methods'])} api={s.api} containers="kehikot.notes" />)
    await flush()
    await flush()
    expect(container.querySelector('[data-doors]')).toBeNull()
    rerender(<Sessions theme="dark" at={at(['results'])} api={s.api} containers="kehikot.notes" />)
    await flush()
    await flush()
    expect(seen).toEqual(['a', 'b'])
    expect(container.querySelector('[data-doors]')?.textContent).toContain('notes')
  })
})

describe('opening the module on a place', () => {
  test('no session there: a new one opens at once, with no question', async () => {
    const s = server()
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:new'])
  })

  test('exactly one: it opens at once', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
  })

  test('more than one: one of them opens at once — its own — and nothing asks which', async () => {
    const s = server({ [KEY()]: [row('a', { label: 'the first', lastActive: 9 }), row('b', { label: 'the second', lastActive: 1 })] })
    s.state.own = 'b'
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:b'])
    expect(container.querySelector('[role="listbox"]')).toBeNull()
    /* With no own, the one last open there; with neither, the most recently active. */
    cleanup()
    mounted.length = 0
    sessionStorage.clear()
    s.state.own = null
    const latest = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(shown(latest.container)).toEqual(['whole@3:a'])
  })
  test('with no project there is one sentence and no session — not a session somewhere else', async () => {
    const s = server()
    const { container } = render(<Sessions theme="dark" at={null} cover="no-project" api={s.api} />)
    await flush()
    expect(container.textContent).toContain('No project is open')
    expect(mounted.length).toBe(0)
    expect(s.asked).toEqual([])
  })
})

describe('the kehikko by its key', () => {
  test('the host renumbering a kehikko moves nothing: the same place, the same session, nothing reopened', async () => {
    const s = server({ [keyed().key]: [row('a')] })
    const { container, rerender } = render(<Sessions theme="dark" at={keyed([], 2)} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@key:4072c9e5:a'])
    const before = view('whole@key:4072c9e5:a')
    /* Removed from the host and added again: 2, then 9, then 28. */
    rerender(<Sessions theme="dark" at={keyed([], 9)} api={s.api} />)
    await flush()
    rerender(<Sessions theme="dark" at={keyed([], 28)} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@key:4072c9e5:a'])
    expect(view('whole@key:4072c9e5:a')).toBe(before)
    expect(unmounted).toEqual([])
    /* The place was read once: the number is not part of it. */
    expect(s.asked).toEqual([keyed().key])
  })

  test('a page opened after the renumbering finds the session by itself, with nothing attached by hand', async () => {
    const s = server({ [keyed().key]: [row('a')] })
    const { container } = render(<Sessions theme="dark" at={keyed([], 28)} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@key:4072c9e5:a'])
    expect(container.querySelector('[data-chooser]')).toBeNull()
  })

  test('what an older release filed under the row number is asked to be brought across BEFORE the place is read, once per kehikko', async () => {
    const s = server({ [keyed().key]: [row('a')] })
    const { rerender } = render(<Sessions theme="dark" at={keyed([], 28)} api={s.api} />)
    await flush()
    expect(s.order).toEqual(['rekey 4072c9e5 writing 28', 'rekeyed', `read ${keyed().key}`])
    /* Another place on the same kehikko: read, and not asked again. */
    rerender(<Sessions theme="dark" at={keyed(['methods'], 28)} api={s.api} />)
    await flush()
    expect(s.order.filter((one) => one.startsWith('rekey ')).length).toBe(1)
    expect(s.order.at(-1)).toBe(`read ${keyed(['methods']).key}`)
    /* Another kehikko is asked about in its turn. */
    rerender(<Sessions theme="dark" at={keyed([], 4, 'review-2', 'review')} api={s.api} />)
    await flush()
    expect(s.order.filter((one) => one.startsWith('rekey '))).toEqual(['rekey 4072c9e5 writing 28', 'rekey review-2 review 4'])
  })

  test('a host that sends no key is not asked about one: the place is the space, as with one', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(KEY()).toBe('thesis:kehikot.opencode')
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(s.order).toEqual([`read ${KEY()}`])
  })

  test('if the bringing across is refused, nothing is read and nothing opened — a new session is not started beside the old ones', async () => {
    const s = server({ [keyed().key]: [] })
    s.api.rekey = async () => {
      throw new Error('places.json is not readable JSON.')
    }
    const { container } = render(<Sessions theme="dark" at={keyed()} api={s.api} />)
    await flush()
    expect(all(container)).toEqual([])
    expect(s.asked).toEqual([])
    expect(container.textContent).toContain('places.json is not readable JSON.')
  })
  test('Try again says it is trying, asks afresh rather than waiting on the asking that failed, and shows what comes back', async () => {
    const s = server({ [keyed().key]: [row('a')] })
    let asks = 0
    let letGo!: () => void
    s.api.rekey = async () => {
      asks += 1
      /* The first asking is refused, in the host's words; the second waits until it is let go. */
      if (asks === 1) throw new Error('The host refused: Kehikot is not answering.')
      await new Promise<void>((done) => (letGo = done))
    }
    const { container, getByText } = render(<Sessions theme="dark" at={keyed()} api={s.api} />)
    await flush()
    expect(container.textContent).toContain('The host refused: Kehikot is not answering.')
    expect(container.textContent).not.toContain('Trying…')

    fireEvent.click(getByText('Try again'))
    await flush()
    /* Seen at once, with what was refused still beside it, and asked again: not the failed promise reused. */
    expect(container.textContent).toContain('Trying…')
    expect(container.textContent).toContain('The host refused: Kehikot is not answering.')
    expect(asks).toBe(2)
    expect(s.asked).toEqual([])

    await act(async () => letGo())
    await flush()
    expect(container.textContent).not.toContain('Trying…')
    expect(container.textContent).not.toContain('The host refused')
    expect(shown(container)).toEqual(['whole@key:4072c9e5:a'])
  })

  test('Try again on a list refused after its bringing across went through does not ask for that again', async () => {
    const s = server({ [keyed().key]: [row('a')] })
    let reads = 0
    const place = s.api.place
    s.api.place = async (...args) => {
      reads += 1
      if (reads === 1) throw new Error('could not be read')
      return place(...args)
    }
    const { container, getByText } = render(<Sessions theme="dark" at={keyed()} api={s.api} />)
    await flush()
    expect(container.textContent).toContain('could not be read')
    fireEvent.click(getByText('Try again'))
    await flush()
    expect(s.order.filter((one) => one.startsWith('rekey ')).length).toBe(1)
    expect(shown(container)).toEqual(['whole@key:4072c9e5:a'])
  })

})

describe('a session from another computer', () => {
  test('the only one recorded here is somewhere else: a new session, at once, and no question', async () => {
    const s = server({ [KEY()]: [row('away', { label: 'started on the laptop', missing: true })] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:new'])
  })

  test('one here and one elsewhere: the one here opens, and the other is not offered', async () => {
    const s = told({ [KEY()]: [row('away', { label: 'started on the laptop', missing: true }), row('a', { label: 'here' })] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(lastHeader(s)[0]!.options!.map((one) => one.id)).toEqual(['a', 'new-conversation', 'disconnect-conversation'])
    expect(typeof pressOn(s, 'conversation', 'away')).toBe('string')
    expect(all(container)).toEqual(['whole@3:a'])
  })
})

describe('moving between places', () => {
  test('picking a part is another place with a session of its own; the one left behind is not touched', async () => {
    const s = server()
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    act(() => view('whole@3:new').say({ session: 'first', typed: true }))
    rerender(<Sessions theme="dark" at={at(['methods'])} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['methods@3:new'])
    /* Still mounted, still attached: hidden is all that happened to it. */
    expect(all(container).length).toBe(2)
    expect(unmounted).toEqual([])
  })

  test('coming back shows the view that was there, as it was, without asking the server to open anything', async () => {
    const s = server()
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    const first = view('whole@3:new')
    act(() => first.say({ session: 'first', exists: true }))
    rerender(<Sessions theme="dark" at={at(['methods'])} api={s.api} />)
    await flush()
    rerender(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:first'])
    expect(mounted.includes(first)).toBe(true)
    expect(unmounted.map(naming)).toEqual(['methods@3:new'])
  })

  test('a new session nobody typed into is let go when the canvas moves on, so a walk through places leaves nothing behind', async () => {
    const s = server()
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    rerender(<Sessions theme="dark" at={at(['methods'])} api={s.api} />)
    await flush()
    rerender(<Sessions theme="dark" at={at(['methods', 'results'])} api={s.api} />)
    await flush()
    expect(all(container)).toEqual(['methods+results@3:new'])
    expect(unmounted.map(naming)).toEqual(['whole@3:new', 'methods@3:new'])
  })

  test('a new session is not started for a place the canvas only passed through', async () => {
    const s = server({ [KEY(['results'])]: [row('r')] })
    const { container, rerender } = render(<Real theme="dark" at={at()} api={s.api} settleMs={40} />)
    await flush()
    rerender(<Real theme="dark" at={at(['methods'])} api={s.api} settleMs={40} />)
    await flush()
    expect(mounted.length).toBe(0)
    /* A session that exists does not wait: it is opened as soon as the place is known. */
    rerender(<Real theme="dark" at={at(['results'])} api={s.api} settleMs={40} />)
    await flush()
    expect(shown(container)).toEqual(['results@3:r'])
    act(() => view('results@3:r').say({ session: 'r', exists: true }))
    rerender(<Real theme="dark" at={at(['methods', 'results'])} api={s.api} settleMs={40} />)
    await flush()
    await act(async () => void (await new Promise((done) => setTimeout(done, 80))))
    expect(shown(container)).toEqual(['methods+results@3:new'])
    expect(mounted.map((one) => naming(one.target)).sort()).toEqual(['methods+results@3:new', 'results@3:r'])
  })

  test('another epic is another place, the order parts were picked in is not, and another kehikko is not either (protocol 2.133.0)', async () => {
    const s = server()
    const { container, rerender } = render(<Sessions theme="dark" at={at(['methods', 'results'])} api={s.api} />)
    await flush()
    const first = view('methods+results@3:new')
    rerender(<Sessions theme="dark" at={at(['results', 'methods'])} api={s.api} />)
    await flush()
    expect(mounted).toEqual([first])
    act(() => first.say({ typed: true }))
    /* The space swapped its kehikko: the same conversation, still on screen, nothing new started. */
    rerender(<Sessions theme="dark" at={at(['methods', 'results'], 4)} api={s.api} />)
    await flush()
    expect(mounted).toEqual([first])
    rerender(<Sessions theme="dark" at={at(['methods', 'results'], 4, 'other-epic')} api={s.api} />)
    await flush()
    expect(all(container).length).toBe(2)
  })

  test('a place with several sessions: what was chosen in the View menu is what is there on return', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'the first' }), row('b', { label: 'the second' })] })
    s.state.own = 'b'
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:b'])
    expect(pressOn(s, 'conversation', 'a')).toBe(true)
    await flush()
    rerender(<Sessions theme="dark" at={at(['methods'])} api={s.api} hosted={s.hosted} />)
    await flush()
    rerender(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
  })
  test('a page that reloads comes back to what it was showing; a page opened afresh opens the place’s own', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'the first' }), row('b', { label: 'the second' })] })
    s.state.own = 'a'
    const one = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    pressOn(s, 'conversation', 'b')
    await flush()
    one.unmount()

    /* The same tab: its session storage is what `held` kept. */
    const again = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(shown(again.container)).toEqual(['whole@3:b'])
    again.unmount()

    sessionStorage.clear()
    const fresh = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(shown(fresh.container)).toEqual(['whole@3:a'])
  })
})

describe('what is drawn beside the terminal', () => {
  test('with a conversation connected, nothing at all: no list, no corner control, no row', async () => {
    const s = server({ [KEY()]: [row('a', { label: 'tighten the methods section and everything after it' })] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(container.querySelector('[data-sessions]')).toBeNull()
    expect(container.querySelector('[role="listbox"]')).toBeNull()
    expect(bar(container)).toBeNull()
    expect(container.querySelector('[data-ended]')).toBeNull()
    expect(container.querySelector('[role="status"]')).toBeNull()
  })
  test('a session that ended keeps its last screen, with Resume beside the reason', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const { container, getByText } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    act(() => view('whole@3:a').tell({ at: 'closed', code: 4000, why: 'the session ended (0)' }))
    expect(container.querySelector('[data-ended]')?.textContent).toContain('the session ended (0)')
    expect(shown(container)).toEqual(['whole@3:a'])
    const before = view('whole@3:a')
    fireEvent.click(getByText('Resume'))
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(view('whole@3:a')).not.toBe(before)
    expect(container.querySelector('[data-ended]')).toBeNull()
  })

  test('when this module’s server goes, the screen stays and the words go in a strip', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    rerender(<Sessions theme="dark" at={at()} cover="down" api={s.api} />)
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(container.textContent).toContain('own server is not answering')
  })
})

describe('nothing stands between a place and its session', () => {
  const elsewhere = (n: number): Listing['running'] => Array.from({ length: n }, (_, k) => ({ id: `r${k}`, label: '', projectPath: '/p/other', place: null, here: false, startedAt: k }))

  test('however many are running, a place with one recorded session opens it, and one with none gets a new one', async () => {
    const s = server({ [KEY()]: [row('a')] })
    s.state.running = elsewhere(12)
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(container.querySelector('[data-chooser]')).toBeNull()
    rerender(<Sessions theme="dark" at={at(['methods'])} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['methods@3:new'])
    expect(container.querySelector('[data-chooser]')).toBeNull()
    expect(container.textContent).not.toContain('as many as')
  })

  test('the server is told which view is on screen: the one of the place the canvas is on, and no other', async () => {
    const s = server({ [KEY()]: [row('a')], [KEY(['methods'])]: [row('b')] })
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    act(() => view('whole@3:a').say({ session: 'a', exists: true }))
    rerender(<Sessions theme="dark" at={at(['methods'])} api={s.api} />)
    await flush()
    const watched = () => Object.fromEntries([...container.querySelectorAll('[data-terminal]')].map((one) => [one.getAttribute('data-terminal'), one.getAttribute('data-watched')]))
    expect(watched()).toEqual({ 'whole@3:a': 'no', 'methods@3:b': 'yes' })
  })

  test('a page the host keeps hidden (kehikot.visible false) watches nothing, and is watched again when shown', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} visible={false} />)
    await flush()
    const watched = () => Object.fromEntries([...container.querySelectorAll('[data-terminal]')].map((one) => [one.getAttribute('data-terminal'), one.getAttribute('data-watched')]))
    expect(watched()).toEqual({ 'whole@3:a': 'no' })
    rerender(<Sessions theme="dark" at={at()} api={s.api} visible />)
    await flush()
    expect(watched()).toEqual({ 'whole@3:a': 'yes' })
  })

  test('a session put away behind another view is let go without a word, and its place resumes it', async () => {
    const s = server({ [KEY()]: [row('a')], [KEY(['methods'])]: [row('b')] })
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    act(() => view('whole@3:a').say({ session: 'a', exists: true }))
    rerender(<Sessions theme="dark" at={at(['methods'])} api={s.api} />)
    await flush()
    expect(all(container)).toEqual(['whole@3:a', 'methods@3:b'])

    /* The server put the first one's process away (`CLOSED.rested`). */
    act(() => view('whole@3:a').tell({ at: 'closed', code: 4001, why: 'put away while it was quiet' }))
    await flush()
    expect(all(container)).toEqual(['methods@3:b'])
    expect(shown(container)).toEqual(['methods@3:b'])
    expect(container.querySelector('[data-ended]')).toBeNull()
    expect(container.querySelector('[data-chooser]')).toBeNull()
    expect(container.textContent).not.toContain('put away')

    /* Back to the place: the same session, asked for by its id, with no question. */
    rerender(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(container.querySelector('[data-chooser]')).toBeNull()
    expect(container.querySelector('[data-ended]')).toBeNull()
  })

  test('were the one on screen ever put away, it is opened again at once and no strip is drawn', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    const before = view('whole@3:a')
    act(() => before.tell({ at: 'closed', code: 4001, why: 'put away while it was quiet' }))
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(view('whole@3:a')).not.toBe(before)
    expect(container.querySelector('[data-ended]')).toBeNull()
  })
})

describe('when the program is not installed', () => {
  test('one sentence saying what is missing and where it was looked for, and one press', async () => {
    const s = server()
    s.state.found = null
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(container.textContent).toContain('OpenCode is not installed — looked in PATH, ~/.local/bin.')
    expect([...container.querySelectorAll('button')].map((one) => one.textContent)).toEqual(['Install'])
    /* Nothing runs until the press. */
    expect(mounted.length).toBe(0)
  })

  test('the press runs the installer in a terminal here; found afterwards, the session opens without another press', async () => {
    const s = server()
    s.state.found = null
    const { container, getByText } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    fireEvent.click(getByText('Install'))
    await flush()
    expect(shown(container)).toEqual(['install'])

    s.state.found = '/Users/someone/.local/bin/claude'
    act(() => view('install').tell({ at: 'closed', code: 4010, why: 'installed at /Users/someone/.local/bin/claude' }))
    await flush()
    expect(shown(container)).toEqual(['whole@3:new'])
    expect(container.querySelector('[data-install]')).toBeNull()
  })

  test('an install that does not finish says plainly what happened and what to do; the output waits behind "See the log"', async () => {
    const s = server()
    s.state.found = null
    const { container, getByText } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    fireEvent.click(getByText('Install'))
    await flush()
    const why = "npm can't write to /usr/local without admin rights. Install into your home folder instead: npm install -g --prefix ~/.local @openai/codex"
    act(() => view('install').tell({ at: 'closed', code: 4011, why }))
    await flush()
    expect(container.querySelector('[data-install-why]')?.textContent).toBe(why)
    expect(container.querySelector('[data-installing]')?.hasAttribute('hidden')).toBe(true)
    fireEvent.click(getByText('See the log'))
    expect(container.querySelector('[data-installing]')?.hasAttribute('hidden')).toBe(false)
    expect(shown(container)).toEqual(['install'])
    fireEvent.click(getByText('Hide the log'))
    expect(container.querySelector('[data-installing]')?.hasAttribute('hidden')).toBe(true)
    fireEvent.click(getByText('Try again'))
    await flush()
    expect(container.textContent).toContain('is not installed')
  })

  test('a copy that is too old says so, and the press is Update', async () => {
    const s = server({ [KEY()]: [row('a')] })
    s.state.lacks = '--session-id'
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(container.textContent).toContain('OpenCode at /bin/claude is too old for this: it has no --session-id.')
    expect([...container.querySelectorAll('button')].map((one) => one.textContent)).toEqual(['Update'])
    expect(mounted.length).toBe(0)
  })

  test('a session refused because the program vanished falls back to the same sentence', async () => {
    const s = server()
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    s.state.found = null
    act(() => view('whole@3:new').tell({ at: 'closed', code: 4404, why: 'OpenCode is not installed.' }))
    await flush()
    expect(container.textContent).toContain('is not installed')
  })
})

/* ------------------------------------------------------------------ *
 * What a session is doing: the mark, the notice, the header
 * ------------------------------------------------------------------ */

/** A server whose feed the test drives, and a host that writes down what it is asked. */
function told(start: Record<string, Row[]> = {}) {
  const s = server(start)
  const feeds: { notices: boolean; heard: { state(stated: Stated): void; notice(notice: Notice): void; activity?(items: ActivityRow[]): void; sessions?(event?: SessionsChanged): void }; stopped: boolean }[] = []
  s.api.feed = (notices, heard) => {
    const one = { notices, heard, stopped: false }
    feeds.push(one)
    return () => {
      one.stopped = true
    }
  }
  const emitted: { extension: string; payload: Record<string, unknown> }[] = []
  const headers: unknown[][] = []
  const activities: unknown[][] = []
  const hosted: Hosted = {
    emit: async (extension, payload) => void emitted.push({ extension, payload }),
    activity: (items) => void activities.push(items),
    header: (items) => void headers.push(items),
    presses: { current: null },
  }
  return { ...s, feeds, emitted, headers, activities, hosted }
}
/** The header as last declared, and a press on it as the host would send it. */
const lastHeader = (s: ReturnType<typeof told>) => s.headers.at(-1) as { kind: string; id: string; label: string; value?: string; confirm?: boolean; agents?: boolean; options?: { id: string; label: string; group?: string; detail?: string }[] }[]
const pressOn = (s: ReturnType<typeof told>, item: string, value?: string | boolean) => {
  let answer: unknown
  act(() => {
    answer = s.hosted.presses.current?.({ item, ...(value === undefined ? {} : { value }) })
  })
  return answer
}
const bar = (container: HTMLElement) => container.querySelector('[data-no-conversation]')

const NOTICE: Notice = { seq: 1, session: 'far', state: 'finished', label: 'draft the results', projectPath: P, epic: 'thesis', parts: ['Results'], kehikko: 'writing', at: 1 }
const height = (container: HTMLElement) => [...(container.firstElementChild as HTMLElement).children].filter((one) => !(one as HTMLElement).className.includes('absolute')).length

describe('what the session on screen is doing', () => {
  test('is said in words under its title in the chooser — and no row', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'tighten the methods', running: true })] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    const option = () => lastHeader(s)[0]!.options![0]!.detail
    const title = () => lastHeader(s)[0]!.options![0]!.label
    const rows = height(container)
    expect(option()).toBe('idle')
    expect(title()).toBe('tighten the methods')
    act(() => view('whole@3:a').say({ session: 'a', state: 'needs-you', since: Date.now() }))
    act(() => s.feeds[0]!.heard.state({ session: 'a', state: 'needs-you', since: Date.now() }))
    expect(option()).toBe('needs you')
    act(() => s.feeds[0]!.heard.state({ session: 'a', state: 'working', since: Date.now() }))
    expect(option()).toBe('working')
    act(() => s.feeds[0]!.heard.state({ session: 'a', state: 'finished', since: Date.now() }))
    expect(option()).toBe('finished')
    /* Taken back: idle. */
    act(() => s.feeds[0]!.heard.state({ session: 'a', state: null, since: Date.now() }))
    expect(option()).toBe('idle')
    expect(title()).toBe('tighten the methods')
    expect(height(container)).toBe(rows)
  })
  test('the chooser shows what the feed has said since it was read, for conversations this page has no view of', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'one', running: true }), row('b', { label: 'two', running: true, state: 'working', since: 1 })] })
    s.state.own = 'a'
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    const labels = () => lastHeader(s)[0]!.options!.filter((one) => one.group).map((one) => [one.label, one.group, one.detail])
    expect(labels()).toEqual([['one', 'This kehikko’s conversation', 'idle'], ['two', 'Other conversations here', 'working']])
    act(() => s.feeds[0]!.heard.state({ session: 'b', state: 'finished', since: Date.now() }))
    expect(labels()).toEqual([['one', 'This kehikko’s conversation', 'idle'], ['two', 'Other conversations here', 'finished']])
  })
  test('news of the project’s other conversations draws nothing here, however many there are', async () => {
    /* A project with hundreds of spaces: nearly everything the feed says is about conversations of other places. */
    const s = told({ [KEY()]: [row('a', { label: 'one', running: true })] })
    s.state.own = 'a'
    s.state.others = Array.from({ length: 400 }, (_, n) => row(`o${n}`, { label: `other ${n}`, running: true }))
    let commits = 0
    render(
      <Profiler id="sessions" onRender={() => void (commits += 1)}>
        <Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />
      </Profiler>,
    )
    await flush()
    const before = commits
    for (let n = 0; n < 50; n++) {
      act(() => s.feeds[0]!.heard.state({ session: `o${n}`, state: n % 2 ? 'working' : 'needs-you', since: Date.now() }))
      act(() => (s.feeds[0]!.heard as { context?(said: { session: string; context: null }): void }).context?.({ session: `o${n}`, context: null }))
    }
    expect(commits - before).toBe(0)
    /* The same activity list said again draws nothing; this place's own news still does. */
    const items = [{ id: 'x', label: 'x', state: 'working' }] as unknown as ActivityRow[]
    act(() => s.feeds[0]!.heard.activity?.(items))
    /* React may render once more to find an equal state equal (its bail-out); from then on, nothing. */
    act(() => s.feeds[0]!.heard.activity?.(structuredClone(items)))
    const after = commits
    for (let n = 0; n < 20; n++) act(() => s.feeds[0]!.heard.activity?.(structuredClone(items)))
    expect(commits).toBe(after)
    act(() => s.feeds[0]!.heard.state({ session: 'a', state: 'working', since: Date.now() }))
    expect(commits).toBeGreaterThan(after)
    expect(lastHeader(s)[0]!.options![0]!.detail).toBe('working')
  })

})

describe('a notice for a person who is not looking', () => {
  test('a framed page asks for notices and passes one to the host, in the protocol’s format, once', async () => {
    const s = told()
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} canvasEpic="thesis" />)
    await flush()
    expect(s.feeds.map((one) => one.notices)).toEqual([true])
    act(() => s.feeds[0]!.heard.notice(NOTICE))
    await flush()
    expect(s.emitted).toEqual([{ extension: NOTICES, payload: { epic: 'thesis', level: 'done', message: 'Finished: “draft the results” — space thesis › Results · writing', refs: [], place: { epic: 'thesis' } } }])
    act(() => s.feeds[0]!.heard.notice({ ...NOTICE, seq: 2, state: 'needs-you' }))
    expect(s.emitted[1]?.payload).toMatchObject({ level: 'attention', message: 'Waiting for you: “draft the results” — space thesis › Results · writing' })
    expect(s.emitted.length).toBe(2)
  })

  test('a host that holds the activity list makes the notice itself: no events.emit, the list is sent', async () => {
    const s = told()
    s.hosted.answers = ['parts.set', 'events.emit', 'activity.set']
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} canvasEpic="thesis" />)
    await flush()
    const one = { id: 'far', state: 'done' as const, label: 'draft the results', since: 1, detail: 'turn ended', project: '/work/p' }
    act(() => s.feeds[0]!.heard.notice(NOTICE))
    act(() => s.feeds[0]!.heard.activity!([one]))
    await flush()
    expect(s.emitted).toEqual([])
    expect(s.activities).toEqual([[one]])
  })

  test('a host without activity.set is sent the notice as before, and no activity', async () => {
    const s = told()
    s.hosted.answers = ['parts.set', 'events.emit']
    s.hosted.activity = undefined
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} canvasEpic="thesis" />)
    await flush()
    act(() => s.feeds[0]!.heard.notice(NOTICE))
    act(() => s.feeds[0]!.heard.activity!([]))
    await flush()
    expect(s.emitted.length).toBe(1)
    expect(s.activities).toEqual([])
  })

  test('a host that did not say what it answers (null) is sent the notice, and the list is attempted', async () => {
    const s = told()
    s.hosted.answers = null
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} canvasEpic="thesis" />)
    await flush()
    act(() => s.feeds[0]!.heard.notice(NOTICE))
    act(() => s.feeds[0]!.heard.activity!([]))
    await flush()
    expect(s.emitted.length).toBe(1)
    expect(s.activities).toEqual([[]])
  })

  test('nothing is drawn for it here: no banner, no row', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'one' })] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} canvasEpic="thesis" />)
    await flush()
    const before = container.innerHTML
    act(() => s.feeds[0]!.heard.notice(NOTICE))
    await flush()
    expect(container.innerHTML).toBe(before)
  })

  test('the whole list the server writes goes to the host as it is, and again when it changes', async () => {
    const s = told()
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    const one = { id: 'a', state: 'attention' as const, label: 'draft', since: 1, detail: 'waiting for you', project: '/work/p' }
    act(() => s.feeds[0]!.heard.activity!([one]))
    act(() => s.feeds[0]!.heard.activity!([]))
    expect(s.activities).toEqual([[one], []])
    /* No notice is made of it: the one-time lines are the notices' own. */
    expect(s.emitted).toEqual([])
  })

  test('a page nothing is framing hands the list to nobody', async () => {
    const s = told()
    render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(() => act(() => s.feeds[0]!.heard.activity!([]))).not.toThrow()
    expect(s.activities).toEqual([])
  })

  test('a page nothing is framing follows the states and asks for no notices', async () => {
    const s = told()
    const { unmount } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(s.feeds.map((one) => one.notices)).toEqual([false])
    unmount()
    expect(s.feeds[0]!.stopped).toBe(true)
  })

  test('one about a place with no epic is filed under the canvas’s, and under nothing when there is none', async () => {
    const s = told()
    const { rerender } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} canvasEpic="another" />)
    await flush()
    act(() => s.feeds[0]!.heard.notice({ ...NOTICE, epic: null }))
    expect(s.emitted[0]?.payload.epic).toBe('another')
    rerender(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} canvasEpic={null} />)
    act(() => s.feeds[0]!.heard.notice({ ...NOTICE, epic: null }))
    expect(s.emitted.length).toBe(1)
    /* The canvas moving does not open a second feed. */
    expect(s.feeds.length).toBe(1)
  })

  test('a host that will not carry it is not an error anybody sees', async () => {
    const s = told()
    s.hosted.emit = async () => {
      throw new Error('nothing on this canvas shows these')
    }
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} canvasEpic="thesis" />)
    await flush()
    /* It is said to the console, which is where whoever can act on it looks. */
    const info = console.info
    const said: unknown[][] = []
    console.info = (...words: unknown[]) => void said.push(words)
    try {
      act(() => s.feeds[0]!.heard.notice(NOTICE))
      await flush()
    } finally {
      console.info = info
    }
    expect(said.length).toBe(1)
    expect(container.querySelector('[data-terminal]')).not.toBeNull()
  })
})

/* ------------------------------------------------------------------ *
 * A place with no session in a project that has some (#6)
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ *
 * A session that is running somewhere this module did not start it (#5)
 * ------------------------------------------------------------------ */

describe('a session that is already running somewhere else', () => {
  const terminal = { kind: 'interactive' as const, called: 'interactive', pid: 82070, cwd: '/Users/someone/Projects/thesis', since: Date.now() - 17 * 60_000, name: 'project-ea' }
  const job = { kind: 'background' as const, called: 'background', pid: 82454, cwd: '/Users/someone/Projects/thesis', since: Date.now() - 60 * 60_000, name: 'stand-in' }
  /** The server refuses to resume it: it says who has it, and closes. */
  const refuse = (name: string) => {
    const one = view(name)
    act(() => one.say({ elsewhere: terminal, session: 'a' }))
    act(() => one.tell({ at: 'closed', code: 4409, why: 'open in another process; nothing was started' }))
  }

  test('open in another terminal: the place says where and for how long, and offers the two choices in words — nothing is started by itself', async () => {
    const s = server({ [KEY()]: [row('a', { label: 'tighten the methods' })] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    refuse('whole@3:a')
    await flush()
    await flush()
    /* The view is gone and nothing took its place: no second attempt, however often the list is read. */
    expect(all(container)).toEqual([])
    expect(mounted.length).toBe(0)
    const question = container.querySelector('[data-elsewhere-question]') as HTMLElement
    expect(question.getAttribute('data-elsewhere-question')).toBe('interactive')
    expect(question.textContent).toContain('“tighten the methods” is already open in another OpenCode process on this computer: an OpenCode process in a terminal, an editor or the OpenCode app, process 82070, in /Users/someone/Projects/thesis, started 17 min ago.')
    expect(question.textContent).toContain('Nothing has been started here')
    const rows = [...question.querySelectorAll('[data-row]')]
    expect(rows.map((one) => one.getAttribute('data-row'))).toEqual(['leave', 'copy'])
    expect(rows[0]?.textContent).toContain('Leave it')
    expect(rows[1]?.textContent).toContain('Open it here anyway')
    /* What a copy means is beside the word, before it is chosen. */
    expect(rows[1]?.textContent).toContain('keeps no lock on a conversation')
    /* The keyboard starts on the answer that starts nothing. */
    expect(question.querySelector('[aria-selected="true"]')?.getAttribute('data-row')).toBe('leave')
    expect(document.activeElement).toBe(question)
  })

  test('"Open it here anyway" opens it with the word for a copy, and the chooser says it runs elsewhere for as long as it is on screen', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'tighten the methods' })] })
    const { container, getByText } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    const before = view('whole@3:a').target
    expect(before.what === 'session' && before.copy).toBeFalsy()
    refuse('whole@3:a')
    await flush()
    fireEvent.click(getByText('Open it here anyway'))
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    const target = view('whole@3:a').target
    expect(target.what === 'session' && target.copy).toBe(true)
    expect(container.querySelector('[data-elsewhere-question]')).toBeNull()

    act(() => view('whole@3:a').say({ opened: 'copy', session: 'a', label: 'tighten the methods', exists: true, copyOf: terminal }))
    await flush()
    expect(lastHeader(s)[0]!.options![0]).toMatchObject({ label: 'tighten the methods', detail: 'idle · (running elsewhere)' })
  })
  test('"Leave it" starts nothing: one quiet line says so, a copy and a new conversation are plain presses, and reading the list again does not try the session again', async () => {
    const s = server({ [KEY()]: [row('a', { label: 'tighten the methods', elsewhere: terminal })] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    refuse('whole@3:a')
    await flush()
    fireEvent.keyDown(container.querySelector('[data-elsewhere-question]') as HTMLElement, { key: 'Enter' })
    await flush()
    await flush()
    expect(container.querySelector('[data-elsewhere-question]')).toBeNull()
    const left = container.querySelector('[data-left-alone]') as HTMLElement
    expect(left.textContent).toContain('“tighten the methods” is open in a terminal or an editor (process 82070). Nothing was started here.')
    expect([...left.querySelectorAll('[data-left-action]')].map((one) => one.textContent)).toEqual(['Open a copy', 'Start a new conversation'])
    expect(mounted.length).toBe(0)
    expect(all(container)).toEqual([])
  })
  /* ---- Asked once per conversation while the same process has it ---- */

  const listed = () => ({ [KEY()]: [row('a', { label: 'tighten the methods', elsewhere: terminal })] })

  test('"Open it here anyway", then the page opened again: the copy, without the question', async () => {
    const s = server(listed())
    const first = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    refuse('whole@3:a')
    await flush()
    fireEvent.click(first.getByText('Open it here anyway'))
    await flush()
    first.unmount()
    mounted.length = 0

    /* A fresh page, as on every open of the app: the same process still has the conversation. */
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(container.querySelector('[data-elsewhere-question]')).toBeNull()
    expect(shown(container)).toEqual(['whole@3:a'])
    const target = view('whole@3:a').target
    expect(target.what === 'session' && target.copy).toBe(true)
  })

  test('the copy was put away, and the place is stood on again: the copy is resumed without asking', async () => {
    const s = server({ ...listed(), [KEY(['methods'])]: [row('b')] })
    const { container, getByText, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    refuse('whole@3:a')
    await flush()
    fireEvent.click(getByText('Open it here anyway'))
    await flush()
    act(() => view('whole@3:a').say({ opened: 'copy', session: 'a', exists: true, copyOf: terminal }))
    rerender(<Sessions theme="dark" at={at(['methods'])} api={s.api} />)
    await flush()
    /* The server put the copy's process away (`CLOSED.rested`). */
    act(() => view('whole@3:a').tell({ at: 'closed', code: 4001, why: 'put away while it was quiet' }))
    await flush()
    expect(all(container)).toEqual(['methods@3:b'])

    rerender(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(container.querySelector('[data-elsewhere-question]')).toBeNull()
    const target = view('whole@3:a').target
    expect(target.what === 'session' && target.copy).toBe(true)
  })

  test('the server refuses it anyway (the list was older), with the same process: the copy is opened again, not asked about', async () => {
    const s = server({ [KEY()]: [row('a', { label: 'tighten the methods' })] })
    localStorage.setItem(`kehikot.opencode.elsewhere:${P}`, JSON.stringify({ a: { answer: 'copy', pid: terminal.pid, since: terminal.since } }))
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    /* The list did not say the other process has it, so the stored answer lapsed and it was opened as usual. */
    expect(localStorage.getItem(`kehikot.opencode.elsewhere:${P}`)).toBeNull()
    const plain = view('whole@3:a').target
    expect(plain.what === 'session' && plain.copy).toBeFalsy()
    /* The server says the same process has it after all: asked, as for anything not answered. */
    refuse('whole@3:a')
    await flush()
    expect(container.querySelector('[data-elsewhere-question]')).not.toBeNull()
  })

  test('the other process ended: the place opens its conversation as usual, and the old answer is forgotten', async () => {
    const s = server({ [KEY()]: [row('a', { label: 'tighten the methods' })] })
    localStorage.setItem(`kehikot.opencode.elsewhere:${P}`, JSON.stringify({ a: { answer: 'copy', pid: terminal.pid, since: terminal.since } }))
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(container.querySelector('[data-elsewhere-question]')).toBeNull()
    expect(container.querySelector('[data-left-alone]')).toBeNull()
    expect(shown(container)).toEqual(['whole@3:a'])
    const target = view('whole@3:a').target
    expect(target.what === 'session' && target.copy).toBeFalsy()
    expect(localStorage.getItem(`kehikot.opencode.elsewhere:${P}`)).toBeNull()
  })

  test('another process has it now (same pid, another start): the answer lapsed, and the question is put again', async () => {
    const s = server({ [KEY()]: [row('a', { label: 'tighten the methods', elsewhere: { ...terminal, since: (terminal.since ?? 0) + 5_000 } })] })
    localStorage.setItem(`kehikot.opencode.elsewhere:${P}`, JSON.stringify({ a: { answer: 'leave', pid: terminal.pid, since: terminal.since } }))
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(container.querySelector('[data-left-alone]')).toBeNull()
    expect(shown(container)).toEqual(['whole@3:a'])
  })

  test('"Leave it", then the page opened again: the quiet line, no question and nothing started; "Start a new conversation" starts one here', async () => {
    const s = server(listed())
    const first = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    refuse('whole@3:a')
    await flush()
    fireEvent.keyDown(first.container.querySelector('[data-elsewhere-question]') as HTMLElement, { key: 'Enter' })
    await flush()
    first.unmount()
    mounted.length = 0

    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    await flush()
    expect(container.querySelector('[data-elsewhere-question]')).toBeNull()
    expect(mounted.length).toBe(0)
    const left = container.querySelector('[data-left-alone]') as HTMLElement
    expect(left.textContent).toContain('is open in a terminal or an editor (process 82070)')

    fireEvent.click(left.querySelector('[data-left-action="new"]') as HTMLElement)
    await flush()
    expect(container.querySelector('[data-left-alone]')).toBeNull()
    expect(shown(container)).toEqual(['whole@3:new'])
  })

  test('coming back to the place asks the program again: what was running is never remembered', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    refuse('whole@3:a')
    await flush()
    expect(container.querySelector('[data-elsewhere-question]')).not.toBeNull()
    rerender(<Sessions theme="dark" at={at(['results'])} api={s.api} />)
    await flush()
    rerender(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    /* A fresh view, which is a fresh socket and a fresh check on the server. */
    expect(container.querySelector('[data-elsewhere-question]')).toBeNull()
    expect(shown(container)).toEqual(['whole@3:a'])
  })

  test('a server that closes that way without saying who has it is still asked about, never retried silently', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    act(() => view('whole@3:a').tell({ at: 'closed', code: 4409, why: 'open in another process; nothing was started' }))
    await flush()
    expect(container.querySelector('[data-elsewhere-question]')?.textContent).toContain('This conversation is already open in another OpenCode process on this computer.')
    expect(mounted.length).toBe(0)
  })

  test('running in the background: it is simply on screen, attached, and the chooser says it runs elsewhere, without a row', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'a background job' })] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    act(() => view('whole@3:a').say({ opened: 'background', session: 'a', label: 'a background job', exists: true, background: job }))
    await flush()
    expect(container.querySelector('[data-elsewhere-question]')).toBeNull()
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(lastHeader(s)[0]!.options![0]).toMatchObject({ label: 'a background job', detail: 'idle · (running elsewhere)' })
  })
  test('resumed by a copy too old to be asked: the chooser says nothing of it (the footer does)', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'an old install' })] })
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    act(() => view('whole@3:a').say({ opened: 'resumed', session: 'a', label: 'an old install', exists: true, unchecked: 'too-old' }))
    await flush()
    expect(lastHeader(s)[0]!.options![0]).toMatchObject({ label: 'an old install', detail: 'idle' })
  })
  test('an ordinary session says none of it', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'only here' })] })
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    act(() => view('whole@3:a').say({ opened: 'resumed', session: 'a', label: 'only here', exists: true }))
    await flush()
    expect(lastHeader(s)[0]!.options![0]!.label).toBe('only here')
  })
})

describe('a project folder renamed while its session runs', () => {
  const ID = 'c1a2b3c4-d5e6-4f70-8a9b-0c1d2e3f4a5b'
  const OTHER = 'f0e1d2c3-b4a5-4968-8776-655443322110'
  const RENAMED = '/Users/someone/Projects/thesis-renamed'
  const ELSE = '/Users/someone/Projects/another'
  const by = (projectPath: string, projectId: string) =>
    standing({ where: 'hosted', projectPath, projectId, epic: 'thesis', parts: [], kehikko: { id: 3, name: 'k3' } })!
  const line = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-moved]')
  const button = (container: HTMLElement, text: string) => [...container.querySelectorAll('button')].find((one) => one.textContent === text) as HTMLButtonElement | undefined

  test('the same id at a new folder keeps the view and its session, points it at the new folder, and says so once', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const restarted: string[] = []
    s.api.restart = async (session) => void restarted.push(session)
    const { container, rerender } = render(<Sessions theme="dark" at={by(P, ID)} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    act(() => view('whole@3:a').say({ session: 'a', exists: true }))

    rerender(<Sessions theme="dark" at={by(RENAMED, ID)} api={s.api} />)
    await flush()
    /* Nothing let go, nothing reopened: the same view, now saying the new folder should it connect. */
    expect(unmounted).toEqual([])
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(container.querySelector('[data-terminal="whole@3:a"]')?.getAttribute('data-path')).toBe(RENAMED)
    expect(line(container)).toBeNull()

    /* The server followed the run there (reading the list does that) and said the program is still in the old folder. */
    act(() => view('whole@3:a').say({ session: 'a', moved: RENAMED, cwd: P }))
    expect(line(container)?.textContent).toContain(`This folder was renamed to ${RENAMED}. OpenCode still uses the old path; restart in the new folder when it's idle.`)

    /* Working: the restart waits. */
    act(() => view('whole@3:a').say({ session: 'a', state: 'working', since: 1 }))
    expect(button(container, 'Restart in the new folder')?.disabled).toBe(true)
    act(() => view('whole@3:a').say({ session: 'a', state: 'finished', since: 2 }))
    expect(button(container, 'Restart in the new folder')?.disabled).toBe(false)
    await act(async () => button(container, 'Restart in the new folder')!.click())
    expect(restarted).toEqual(['a'])

    /* The server ended it to be resumed there: a fresh view of the same session, at the new folder. */
    act(() => view('whole@3:a').tell({ at: 'closed', code: 4002, why: 'restarting in the new folder' }))
    await flush()
    expect(unmounted.length).toBe(1)
    expect(shown(container)).toEqual(['whole@3:a'])
    const fresh = mounted.find((one) => naming(one.target) === 'whole@3:a')!
    expect(fresh.target).toMatchObject({ what: 'session', projectPath: RENAMED, projectId: ID, session: 'a' })
    expect(line(container)).toBeNull()
  })

  test('the line can be dismissed, and nothing else changes', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const { container, rerender } = render(<Sessions theme="dark" at={by(P, ID)} api={s.api} />)
    await flush()
    rerender(<Sessions theme="dark" at={by(RENAMED, ID)} api={s.api} />)
    await flush()
    act(() => view('whole@3:a').say({ session: 'a', moved: RENAMED, cwd: P }))
    expect(line(container)).not.toBeNull()
    act(() => button(container, 'Dismiss')!.click())
    expect(line(container)).toBeNull()
    expect(unmounted).toEqual([])
    expect(shown(container)).toEqual(['whole@3:a'])
  })

  test('a different id is a different project: its own place and session, and no line', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const { container, rerender } = render(<Sessions theme="dark" at={by(P, ID)} api={s.api} />)
    await flush()
    act(() => view('whole@3:a').say({ session: 'a', exists: true }))
    s.held[KEY()] = [row('b')]
    rerender(<Sessions theme="dark" at={by(ELSE, OTHER)} api={s.api} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:b'])
    expect(container.querySelector('[data-terminal="whole@3:a"]')?.getAttribute('data-path')).toBe(P)
    expect(line(container)).toBeNull()
  })
})

/* ------------------------------------------------------------------ *
 * Connecting conversations: the bar, the chooser, /kehikot-here
 * ------------------------------------------------------------------ */

describe('the bar, when no conversation is connected to this kehikko', () => {
  const WORDS = 'A new OpenCode conversation: it becomes this kehikko’s own once you say something in it. For one started elsewhere, type /kehikot-here in it.'

  test('is drawn above OpenCode — a new conversation this module started, which is not called unconnected — and copies the command', async () => {
    const s = told()
    s.state.others = [row('elsewhere', { label: 'a conversation of another kehikko' })]
    const copied: string[] = []
    const was = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } })
    try {
      const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
      await flush()
      expect(bar(container)?.textContent).toContain(WORDS)
      expect(bar(container)?.textContent).not.toContain('No conversation is connected')
      /* OpenCode's own UI, not a list: nothing from the rest of the project is offered. */
      expect(shown(container)).toEqual(['whole@3:new'])
      expect(container.textContent).not.toContain('a conversation of another kehikko')
      /* Above the terminal, not an Inbox item. */
      expect((container.firstElementChild as HTMLElement).firstElementChild).toBe(bar(container))
      expect(s.activities.flat()).toEqual([])
      const button = bar(container)!.querySelector('[data-copy-command]') as HTMLElement
      expect(button.textContent).toBe('Copy /kehikot-here')
      fireEvent.click(button)
      await flush()
      expect(copied).toEqual(['/kehikot-here'])
      expect(button.textContent).toBe('Copied')
      /* Nothing to choose from: the header declares nothing. */
      expect(lastHeader(s)).toEqual([])
    } finally {
      if (was) Object.defineProperty(navigator, 'clipboard', was)
      else delete (navigator as { clipboard?: unknown }).clipboard
    }
  })

  test('is not drawn while a conversation is connected, nor while the program is missing', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(bar(container)).toBeNull()
    cleanup()
    const missing = server()
    missing.state.found = null
    const other = render(<Sessions theme="dark" at={at()} api={missing.api} />)
    await flush()
    expect(bar(other.container)).toBeNull()
  })

  test('a conversation on another computer only is not one connected here: the bar says so', async () => {
    const s = server({ [KEY()]: [row('away', { missing: true })] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    expect(bar(container)).not.toBeNull()
  })

  test('goes once the new conversation is spoken to: started here, it is this kehikko’s from then on', async () => {
    const s = told()
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    expect(bar(container)).not.toBeNull()
    /* The server records it at its place when OpenCode has a record of it, and says so. */
    s.held[KEY()] = [row('x', { label: 'what was first asked', running: true })]
    s.state.own = 'x'
    act(() => view('whole@3:new').say({ session: 'x', exists: true, typed: true }))
    await flush()
    expect(bar(container)).toBeNull()
    /* The same view, not reopened: it only knows its id now. */
    expect(shown(container)).toEqual(['whole@3:x'])
    expect(mounted.length).toBe(1)
    expect(unmounted).toEqual([])
    expect(lastHeader(s)[0]).toMatchObject({ kind: 'switch', id: 'conversation', label: 'Conversation: what was first asked', value: 'x', options: [{ id: 'x', label: 'what was first asked', group: 'This kehikko’s conversation' }, { id: 'new-conversation' }, { id: 'disconnect-conversation' }] })
  })

  test('/kehikot-here connecting another conversation: the bar goes and the container switches to it', async () => {
    const s = told()
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:new'])
    /* The server wrote the record, and the feed says where it went. */
    s.held[KEY()] = [row('t', { label: 'started in my terminal' })]
    s.state.own = 't'
    s.state.current = 't'
    act(() => s.feeds[0]!.heard.sessions?.({ project: P, key: KEY(), session: 't' }))
    await flush()
    expect(bar(container)).toBeNull()
    expect(shown(container)).toEqual(['whole@3:t'])
  })

  test('/kehikot-here to another place, or another kehikko, moves nothing here', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'mine' })] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    s.held[KEY(['methods'])] = [row('t')]
    act(() => s.feeds[0]!.heard.sessions?.({ project: P, key: KEY(['methods']), session: 't' }))
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
  })

  test('/kehikot-here while another of this kehikko’s conversations is on screen: that one is put on screen', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'mine' })] })
    s.state.own = 'a'
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    act(() => view('whole@3:a').say({ session: 'a', exists: true, typed: true }))
    s.held[KEY()] = [row('a', { label: 'mine' }), row('t', { label: 'from the terminal' })]
    s.state.current = 't'
    act(() => s.feeds[0]!.heard.sessions?.({ project: P, key: KEY(), session: 't' }))
    await flush()
    expect(shown(container)).toEqual(['whole@3:t'])
  })
})

describe('the conversation chooser', () => {
  test('one switch, labelled with the one on screen: its own under one heading, the others here under another, nothing from elsewhere', async () => {
    const now = Date.now()
    const s = told({
      [KEY()]: [row('a', { label: 'draft the results', lastActive: now - 5 * 60_000, running: true, state: 'needs-you', since: 1 }), row('b', { label: 'tighten the methods', lastActive: now - 2 * 3_600_000 }), row('gone', { missing: true })],
      [KEY(['methods'])]: [row('m', { label: 'another place’s' })],
    })
    s.state.own = 'b'
    s.state.others = [row('loose', { label: 'started in a terminal', unplaced: true })]
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    const items = lastHeader(s)
    expect(items[0]).toEqual({
      kind: 'switch',
      id: 'conversation',
      label: 'Conversation: tighten the methods',
      icon: 'list',
      value: 'b',
      options: [
        { id: 'b', label: 'tighten the methods', group: 'This kehikko’s conversation', detail: 'idle · 2 h ago' },
        { id: 'a', label: 'draft the results', group: 'Other conversations here', detail: 'needs you · 5 min ago' },
        { id: 'new-conversation', label: 'New conversation' },
        { id: 'disconnect-conversation', label: 'Disconnect this conversation' },
      ],
    } as unknown as (typeof items)[number])
    /* Viewing the own one: nothing to make own. No Go menu: nothing here is a jump. */
    expect(items.map((one) => one.id)).toEqual(['conversation', 'told', ...items.slice(2).map((one) => one.id)])
    expect(items.some((one) => one.kind === 'go')).toBe(false)
    expect(items.some((one) => one.id === 'connect' || one.id === 'connected' || one.id === 'disconnect')).toBe(false)
    expect(headerItemsSchema.safeParse(items).success).toBe(true)
    /* Person-only, every one of them. */
    expect(items.some((one) => one.agents)).toBe(false)
  })

  test('choosing one resumes it in the container; what is not connected here is refused', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'one' }), row('b', { label: 'two' })] })
    s.state.own = 'a'
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(pressOn(s, 'conversation', 'b')).toBe(true)
    await flush()
    expect(shown(container)).toEqual(['whole@3:b'])
    const target = view('whole@3:b').target
    expect(target.what === 'session' && target.session).toBe('b')
    expect(lastHeader(s)[0]).toMatchObject({ value: 'b', label: 'Conversation: two' })
    /* The one on screen again: taken, and nothing reopened. */
    const before = view('whole@3:b')
    expect(pressOn(s, 'conversation', 'b')).toBe(true)
    await flush()
    expect(view('whole@3:b')).toBe(before)
    expect(typeof pressOn(s, 'conversation', 'zzz')).toBe('string')
    expect(typeof pressOn(s, 'conversation', true)).toBe('string')
    expect(typeof pressOn(s, 'sessions', 'a')).toBe('string')
  })

  test('"New conversation" opens a new one at this place; the chooser then says it is new and offers no second New', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'one' })] })
    s.state.own = 'a'
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(pressOn(s, 'conversation', 'new-conversation')).toBe(true)
    await flush()
    expect(shown(container)).toEqual(['whole@3:new'])
    const chooser = lastHeader(s)[0]!
    expect(chooser).toMatchObject({ label: 'Conversation: New conversation', value: 'not-connected' })
    expect(chooser.options!.map((one) => one.id)).toEqual(['a', 'not-connected'])
    expect(chooser.options![1]).toMatchObject({ group: 'Other conversations here', detail: 'new · joins this kehikko once you say something' })
    /* Pressed again while a new one is on screen: nothing more is opened. */
    expect(pressOn(s, 'conversation', 'new-conversation')).toBe(true)
    await flush()
    expect(shown(container)).toEqual(['whole@3:new'])
  })

  test('"What this conversation was told" shows the notes its hooks gave it, as plain text, and Close takes it away', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'one' })] })
    const asked: [string, string][] = []
    const notes = 'Kehikot: this conversation belongs to project thesis.\n- Evil (door x) — "<a href=\\"https://x\\">x</a>".'
    s.api.told = async (projectPath, session) => {
      asked.push([projectPath, session])
      return { start: { at: 0, text: notes }, changes: [] }
    }
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    pressOn(s, 'conversation', 'a')
    await flush()
    expect(lastHeader(s).some((one) => one.id === 'told')).toBe(true)
    expect(pressOn(s, 'told')).toBe(true)
    await flush()
    expect(asked).toEqual([[P, 'a']])
    const text = container.querySelector('[data-told-text]')!
    expect(text.textContent).toContain(notes)
    expect(text.querySelector('a')).toBeNull()
    act(() => (container.querySelector('[data-told-close]') as HTMLElement).click())
    expect(container.querySelector('[data-told]')).toBeNull()
  })

  test('"Make this the kehikko’s own" for one that is not, which rewrites the record', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'one' }), row('b', { label: 'two' })] })
    s.state.own = 'a'
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    pressOn(s, 'conversation', 'b')
    await flush()
    const items = lastHeader(s)
    expect(items.slice(0, 3).map((one) => one.id)).toEqual(['conversation', 'make-own', 'told'])
    expect(items[1]).toMatchObject({ kind: 'run', label: 'Make this the kehikko’s own' })
    expect(pressOn(s, 'make-own')).toBe(true)
    await flush()
    expect(s.asked).toContain(`assign b ${KEY()} own k3`)
    /* Read again: it is the own one now, under the own's heading, and there is nothing left to make own. */
    expect(lastHeader(s).some((one) => one.id === 'make-own')).toBe(false)
    expect(lastHeader(s)[0]!.options!.find((one) => one.id === 'b')).toMatchObject({ label: 'two', group: 'This kehikko’s conversation' })
  })

  test('"Disconnect this conversation", in the chooser, not confirmed: it takes the one on screen off the record and opens what is left', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'one' }), row('b', { label: 'two' })] })
    s.state.own = 'a'
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    pressOn(s, 'conversation', 'b')
    await flush()
    expect(lastHeader(s)[0]!.options!.at(-1)).toEqual({ id: 'disconnect-conversation', label: 'Disconnect this conversation' })
    expect(pressOn(s, 'conversation', 'disconnect-conversation')).toBe(true)
    await flush()
    expect(s.asked).toContain('detach b')
    /* Not ended: only taken off. The place opens its own. */
    expect(s.asked.some((one) => one.startsWith('end'))).toBe(false)
    expect(shown(container)).toEqual(['whole@3:a'])
    expect(lastHeader(s)[0]!.options!.map((one) => one.id)).toEqual(['a', 'new-conversation', 'disconnect-conversation'])

    /* The last one: OpenCode all the same, a new conversation. */
    pressOn(s, 'conversation', 'disconnect-conversation')
    await flush()
    expect(s.asked).toContain('detach a')
    expect(shown(container)).toEqual(['whole@3:new'])
    /* The strip says what happened and how to connect it again, in place of the bar. */
    expect(container.querySelector('[data-disconnected]')!.textContent).toContain('in it connects it here again')
    expect(bar(container)).toBeNull()
    /* Nothing is connected and a new one is on screen: nothing declared, and never a list of the place-less. */
    expect(lastHeader(s)).toEqual([])
  })

  test('Disconnect is refused with nothing of this kehikko’s on screen', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'one' })] })
    s.state.own = 'a'
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    pressOn(s, 'conversation', 'new-conversation')
    await flush()
    expect(pressOn(s, 'conversation', 'disconnect-conversation')).toMatch(/no conversation of this kehikko’s on screen/)
    expect(s.asked.some((one) => one.startsWith('detach'))).toBe(false)
  })

  test('the old ids are gone: a press naming one is not taken', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'one' })] })
    s.state.own = 'a'
    s.state.others = [row('c', { label: 'loose', unplaced: true })]
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    expect(typeof pressOn(s, 'connect', 'c')).toBe('string')
    expect(typeof pressOn(s, 'connected', false)).toBe('string')
    expect(typeof pressOn(s, 'disconnect')).toBe('string')
    expect(s.asked.some((one) => one.startsWith('detach') || one.startsWith('assign'))).toBe(false)
  })

  test('nothing connected: no menus at all, whatever belongs to no place', async () => {
    const s = told({})
    s.state.others = [row('c', { label: 'loose', unplaced: true })]
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    expect(lastHeader(s)).toEqual([])
  })

  test('fits the header at every width: every label within the protocol’s 48 characters, every detail within 64', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'x'.repeat(120), lastActive: Date.now() - 3 * 86_400_000, running: true, state: 'needs-you', since: 1 }), row('b', { label: 'y'.repeat(60) })] })
    s.state.own = 'a'
    render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    pressOn(s, 'conversation', 'b')
    await flush()
    const items = lastHeader(s)
    /* The host folds a module's menus into icons under 300 px and one "⋯" under 220, keeping every item: each
       item has an icon it can be drawn as, and every label fits one line of the menu at 380, 280 and 200 px. */
    expect(items.every((one) => typeof (one as { icon?: string }).icon === 'string')).toBe(true)
    const labels = [...items.map((one) => one.label), ...items.flatMap((one) => (one.options ?? []).map((option) => option.label))]
    expect(labels.every((label) => label.length <= 48)).toBe(true)
    expect(items.flatMap((one) => (one.options ?? []).map((option) => option.detail ?? '')).every((detail) => detail.length <= 64)).toBe(true)
    expect(items[0]!.options![0]).toMatchObject({ group: 'This kehikko’s conversation', detail: 'needs you · 3 d ago' })
    expect(items[0]!.options![0]!.label).toMatch(/^x+…$/)
    expect(headerItemsSchema.safeParse(items).success).toBe(true)
  })
})

/*
 * `context.show` (protocol 2.28.0): Test runs going to the conversation that queued a run.
 */
describe('asked to show a conversation', () => {
  const ask = (id: string, at = '2026-10-28T10:00:00.000Z') => ({ subject: 'agent-session', id, by: 'kehikot.queue', at })

  test('one connected to this place is put on screen', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'mine' }), row('t', { label: 'queued the run' })] })
    s.state.own = 'a'
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    rerender(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} show={ask('t')} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:t'])
  })

  test('one that is not this place’s moves nothing: it may be another place’s, or Claude’s', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'mine' })] })
    s.state.own = 'a'
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    rerender(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} show={ask('elsewhere')} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
  })

  test('the same ask is acted on once; the person may move away from it after', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'mine' }), row('t', { label: 'queued the run' })] })
    s.state.own = 'a'
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} show={ask('t')} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:t'])
    rerender(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} show={ask('t')} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:t'])
  })
})

describe('an Inbox item the person opened (kehikot.opened, protocol 2.35.0)', () => {
  test('names the conversation of each kind of item this module reports', () => {
    const id = 'ses_0f3a2b1c000040008000000000000000'
    expect(itemSession(id)).toBe(id)
    expect(itemSession(`cut-off:${id}`)).toBe(id)
    expect(itemSession(`resumed:${id}`)).toBe(id)
    expect(itemSession(`${id}:agent:a1b2`)).toBe(id)
    expect(itemSession(`${id}:decision`)).toBe(id)
    expect(itemSession(`${id}:refused`)).toBe(id)
    expect(itemSession('')).toBeNull()
    expect(itemSession('odd:thing')).toBeNull()
  })

  test('Go to it, per kind of item: what is drawn now is the foot of the screen, what was asked in a reply is searched for (protocol 2.120.0)', () => {
    const id = '0f3a2b1c-0000-4000-8000-000000000000'
    /* The session's own item (a permission dialog, a turn's end) is drawn at the foot now. */
    const table: [string, string | null, boolean][] = [
      [id, id, true],
      [`${id}:decision`, id, false],
      [`${id}:refused`, id, false],
      [`cut-off:${id}`, id, false],
      [`resumed:${id}`, id, false],
      [`${id}:agent:a1b2`, id, false],
    ]
    for (const [item, session, live] of table) {
      expect([item, itemSession(item), asksLive(item)]).toEqual([item, session, live])
    }
  })

  test('Go to it says where it landed once the conversation is on screen, and none when it never comes', () => {
    expect(landingStep(null, 0)).toBeNull()
    expect(landingStep(null, LAND_WITHIN_MS - 1)).toBeNull()
    expect(landingStep(null, LAND_WITHIN_MS)).toEqual({ landed: 'none', why: NOT_OPENED })
    expect(landingStep({ landed: 'question' }, 10)).toEqual({ landed: 'question' })
    expect(landingStep({ landed: 'conversation', why: FURTHER_UP }, 10)).toEqual({ landed: 'conversation', why: FURTHER_UP })
    /* What the view did wins over the clock: a late landing is still said as it landed. */
    expect(landingStep({ landed: 'question' }, LAND_WITHIN_MS * 2)).toEqual({ landed: 'question' })
  })

  test('its conversation is put on screen at the place the host came to, though another was showing', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'mine' }), row('q', { label: 'asked a question' })] })
    s.state.own = 'a'
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:a'])
    rerender(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} show={{ subject: 'agent-session', id: itemSession('q')!, at: 'opened-1-1' }} />)
    await flush()
    expect(shown(container)).toEqual(['whole@3:q'])
  })
})

describe('showStep', () => {
  const listing = { sessions: [row('a'), row('gone', { missing: true })], own: 'a' } as unknown as Parameters<typeof showStep>[2]
  const news = (show: { at?: string }, acted: { at?: string | null } | null) => !acted || show.at !== acted.at
  test('waits for the list, switches to a connected one, and leaves the rest', () => {
    expect(showStep(null, null, listing, news)).toEqual({ do: 'none' })
    expect(showStep({ subject: 'agent-session', id: 'a', at: '1' }, null, null, news)).toEqual({ do: 'wait' })
    expect(showStep({ subject: 'agent-session', id: 'a', at: '1' }, null, listing, news)).toEqual({ do: 'switch', session: 'a' })
    expect(showStep({ subject: 'agent-session', id: 'gone', at: '1' }, null, listing, news)).toEqual({ do: 'not-here' })
    expect(showStep({ subject: 'slide', id: 'a', at: '1' }, null, listing, news)).toEqual({ do: 'not-here' })
    expect(showStep({ subject: 'agent-session', id: 'a', at: '1' }, { at: '1' }, listing, news)).toEqual({ do: 'none' })
  })
})

describe('what this page has on screen, said to the server', () => {
  test('is said when it changes and as the feed (re)opens — never on a clock', async () => {
    const s = told()
    const said: { page: string; at: { key: string; onScreen: boolean } | null }[] = []
    s.api.showing = async (page, at) => void said.push({ page, at })
    const heard = s.feeds as unknown as { heard: { attached?(): void } }[]
    const intervals: unknown[] = []
    const timeouts: number[] = []
    const realInterval = globalThis.setInterval
    const realTimeout = globalThis.setTimeout
    globalThis.setInterval = ((...args: Parameters<typeof setInterval>) => (intervals.push(args[1]), realInterval(...args))) as typeof setInterval
    globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => (timeouts.push(Number(args[1] ?? 0)), realTimeout(...args))) as typeof setTimeout
    let rerender: ReturnType<typeof render>['rerender']
    try {
      rerender = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} containers="" />).rerender
      /* Counted before anything of the test's own waits. */
      expect(intervals).toEqual([])
      expect(timeouts.filter((ms) => ms >= 1000)).toEqual([])
    } finally {
      globalThis.setInterval = realInterval
      globalThis.setTimeout = realTimeout
    }
    await flush()
    expect(said.length).toBe(1)
    expect(said[0]!.at?.key).toBe(KEY())
    /* Time passing says nothing. */
    await new Promise((done) => setTimeout(done, 50))
    expect(said.length).toBe(1)
    /* The feed (re)opening says it again: the server keeps it only while a feed is open. */
    act(() => heard[0]!.heard.attached?.())
    expect(said.length).toBe(2)
    expect(said[1]).toEqual(said[0]!)
    /* A render that changes nothing says nothing; a change of place does. */
    rerender(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} containers="" />)
    await flush()
    expect(said.length).toBe(2)
    rerender(<Sessions theme="dark" at={at(['methods'])} api={s.api} hosted={s.hosted} containers="" />)
    await flush()
    expect(said.length).toBe(3)
    expect(said[2]!.at?.key).toBe(KEY(['methods']))
    act(() => heard[0]!.heard.attached?.())
    expect(said.at(-1)!.at?.key).toBe(KEY(['methods']))
  })
})

describe('the feed, as the page opens it', () => {
  test('tells `attached` each time the stream opens, and asks nothing else', async () => {
    const { api: real } = await import('../src/api.ts')
    /* The feed is read over fetch since protocol 2.152.0 (`StreamSource`, which carries the page's ticket). */
    const fetched: string[] = []
    const streams: ReadableStreamDefaultController<Uint8Array>[] = []
    const wasFetch = globalThis.fetch
    globalThis.fetch = (async (url: string) => {
      fetched.push(String(url))
      const body = new ReadableStream<Uint8Array>({ start: (stream) => void streams.push(stream) })
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
    }) as unknown as typeof fetch
    const until = async (done: () => boolean) => {
      for (let i = 0; i < 400 && !done(); i++) await new Promise((wake) => setTimeout(wake, 5))
    }
    try {
      let attached = 0
      const stop = real.feed!(true, { state() {}, notice() {}, attached: () => void attached++ }, P, 'page-abcdefgh')
      await until(() => attached === 1)
      expect(attached).toBe(1)
      expect(fetched).toHaveLength(1)
      expect(fetched[0]).toContain('page=page-abcdefgh')
      /* The stream ending and opening again by itself: said again. */
      streams[0]!.enqueue(new TextEncoder().encode('retry: 1\n\n'))
      streams[0]!.close()
      await until(() => attached === 2)
      expect(attached).toBe(2)
      stop()
      /* Nothing asked but the feed itself. */
      expect(fetched).toHaveLength(2)
      expect(fetched.every((url) => url.includes('page=page-abcdefgh'))).toBe(true)
    } finally {
      globalThis.fetch = wasFetch
    }
  })
})

/* ------------------------------------------------------------------ *
 * The footer: the host's when it draws one, the page's own otherwise
 * ------------------------------------------------------------------ */

describe('the footer', () => {
  const answer = (total: number) => usageOf(new URLSearchParams({ input: String(total - 60), cacheRead: '40', output: '20', model: 'openai/gpt-5.5', window: '258400', compactAt: '245480' }))!
  const ctx = (total: number) => contextOf(readUsage(emptyGauge(), answer(total), Date.parse('2026-10-24T11:55:51.076Z')))!
  const METER = { session: 'a', context: ctx(225_000), ready: null }
  /** A host that does, or does not, say it draws the footer, writing down every footer it is given. */
  const footed = (draws: boolean | null | undefined) => {
    const s = told({ [KEY()]: [row('a')] })
    const footers: unknown[][] = []
    s.hosted.drawsFooter = draws
    s.hosted.footer = (items) => void footers.push(items)
    return { ...s, footers }
  }
  const lastFooter = (footers: unknown[][]) => footersSchema.parse(footers.at(-1))
  const pressFoot = (s: ReturnType<typeof told>, item: string) => {
    let answer: unknown
    act(() => {
      answer = s.hosted.presses.current?.({ item, place: 'footer' })
    })
    return answer
  }
  const live = async (s: ReturnType<typeof footed>) => {
    const page = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    act(() => view('whole@3:a').tell({ at: 'live' }))
    act(() => view('whole@3:a').say({ session: 'a', meter: METER }))
    return page
  }

  test('the conversation on screen leads the footer: what it is doing and what it is called, read again as it changes', async () => {
    const s = footed(true)
    await live(s)
    act(() => s.feeds[0]!.heard.state({ session: 'a', state: 'needs-you', since: Date.now() }))
    const first = lastFooter(s.footers)[0]
    expect(first).toMatchObject({ kind: 'text', id: 'session', level: 'warn' })
    expect((first as { text: string }).text.startsWith('◆ Needs you · ')).toBe(true)
    act(() => s.feeds[0]!.heard.state({ session: 'a', state: 'working', since: Date.now() }))
    expect(lastFooter(s.footers)[0]).toMatchObject({ id: 'session', level: 'normal' })
    expect((lastFooter(s.footers)[0] as { text: string }).text.startsWith('● Working · ')).toBe(true)
  })

  const unconnected = async (carries: readonly string[] | null) => {
    const s = told()
    const footers: unknown[][] = []
    s.hosted.drawsFooter = true
    s.hosted.carries = carries
    s.hosted.footer = (items) => void footers.push(items)
    const page = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    return { s, footers, page }
  }

  test('nothing connected, a host that writes the clipboard: the footer says so with Copy beside it, and the page draws no bar', async () => {
    const { s, footers, page } = await unconnected(['copy'])
    expect(page.container.querySelector('[data-no-conversation]')).toBeNull()
    const items = lastFooter(footers)
    expect(items.find((one) => one.id === 'unconnected')).toMatchObject({ kind: 'text' })
    expect(items.find((one) => one.id === 'copy-here')).toMatchObject({ kind: 'run', align: 'end', copy: { plain: '/kehikot-here' } })
    let answer: unknown
    act(() => {
      answer = s.hosted.presses.current?.({ item: 'copy-here', place: 'footer', carried: 'copy' })
    })
    expect(answer).toBe(true)
    expect(lastFooter(footers).find((one) => one.id === 'copy-here')).toMatchObject({ label: 'Copied' })
    act(() => {
      answer = s.hosted.presses.current?.({ item: 'copy-here', place: 'footer' })
    })
    expect(lastFooter(footers).find((one) => one.id === 'copy-here')).toMatchObject({ tooltip: 'Could not copy: select /kehikot-here and copy it' })
  })

  test('nothing connected, a host that does not write the clipboard: the footer says so, and Copy stays on the page, where the click is', async () => {
    const { footers, page } = await unconnected(null)
    expect(page.container.querySelector('[data-no-conversation]')).not.toBeNull()
    const items = lastFooter(footers)
    expect(items.some((one) => one.id === 'unconnected')).toBe(true)
    expect(items.some((one) => one.id === 'copy-here')).toBe(false)
  })

  test('a host that draws it is given the line, and the page draws none of its own rows', async () => {
    const s = footed(true)
    const { container } = await live(s)
    expect(container.querySelector('[data-context-line]')).toBeNull()
    const items = lastFooter(s.footers)
    expect(items.map((one) => one.id)).toEqual(['session', 'context', 'model', 'compact', 'clear'])
    expect(items.find((one) => one.id === 'context')).toMatchObject({ kind: 'meter', level: 'warn' })
    expect(items.find((one) => one.id === 'clear')).toMatchObject({ confirm: true })
  })

  test('a press in the footer types Compact or Clear, and the footer says it went', async () => {
    const s = footed(true)
    await live(s)
    expect(pressFoot(s, 'compact')).toBe(true)
    expect(typed).toEqual(['compact'])
    expect(lastFooter(s.footers)[0]).toMatchObject({ kind: 'text', id: 'said', text: 'Compact sent: OpenCode is compacting the conversation.' })
    /* The host asked before sending Clear (`confirm`): it goes at once here. */
    expect(pressFoot(s, 'clear')).toBe(true)
    expect(typed).toEqual(['compact', 'clear'])
    /* The same id from the header is the header's, which has none. */
    let header: unknown
    act(() => {
      header = s.hosted.presses.current?.({ item: 'compact' })
    })
    expect(header).toBe('That is not something here.')
    expect(typed).toEqual(['compact', 'clear'])
  })

  test('not ready, a press is not taken, and says why', async () => {
    const s = footed(true)
    await live(s)
    act(() => view('whole@3:a').say({ session: 'a', meter: { ...METER, ready: 'Claude is working.' } }))
    expect(lastFooter(s.footers).find((one) => one.id === 'compact')).toMatchObject({ disabled: 'Compact waits: Claude is working.' })
    expect(pressFoot(s, 'compact')).toBe('Compact waits: Claude is working.')
    expect(typed).toEqual([])
  })

  test('an ended session is a sentence and Resume in the footer, and Resume opens it again', async () => {
    const s = footed(true)
    const { container } = await live(s)
    act(() => view('whole@3:a').tell({ at: 'closed', code: 4000, why: 'the session ended (0)' }))
    expect(container.querySelector('[data-ended]')).toBeNull()
    const items = lastFooter(s.footers)
    expect(items.map((one) => one.id)).toEqual(['session', 'ended', 'resume'])
    expect(items.find((one) => one.id === 'ended')).toMatchObject({ text: 'the session ended (0)' })
    const before = view('whole@3:a')
    expect(pressFoot(s, 'resume')).toBe(true)
    await flush()
    expect(view('whole@3:a')).not.toBe(before)
    expect(pressFoot(s, 'try-again')).toBe('There is no failed install to try again.')
  })

  test('an install that does not finish is its reason, a log toggle and Try again in the footer', async () => {
    const s = footed(true)
    s.state.found = null
    const { container, getByText } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    fireEvent.click(getByText('Install'))
    await flush()
    const why = "npm can't write to /usr/local without admin rights. Install into your home folder instead: npm install -g --prefix ~/.local @openai/codex"
    act(() => view('install').tell({ at: 'closed', code: 4011, why }))
    await flush()
    expect(container.querySelector('[data-install-failed]')).toBeNull()
    const items = lastFooter(s.footers)
    expect(items.map((one) => one.id)).toEqual(['install-failed', 'install-log', 'try-again'])
    expect(items[0]).toMatchObject({ level: 'critical', tooltip: why })
    expect(container.querySelector('[data-installing]')?.hasAttribute('hidden')).toBe(true)
    let answer: unknown
    act(() => {
      answer = s.hosted.presses.current?.({ item: 'install-log', value: true, place: 'footer' })
    })
    expect(answer).toBe(true)
    expect(container.querySelector('[data-installing]')?.hasAttribute('hidden')).toBe(false)
    expect(lastFooter(s.footers).find((one) => one.id === 'install-log')).toMatchObject({ checked: true })
    expect(pressFoot(s, 'try-again')).toBe(true)
    await flush()
    expect(container.textContent).toContain('is not installed')
  })

  for (const draws of [false, null, undefined]) {
    test(`a host that does not draw it (${String(draws)}) is declared nothing, and the page draws its own line and rows`, async () => {
      const s = footed(draws)
      const { container, getByText } = await live(s)
      expect(container.querySelector('[data-context-line]')).not.toBeNull()
      act(() => view('whole@3:a').tell({ at: 'closed', code: 4000, why: 'the session ended (0)' }))
      expect(container.querySelector('[data-ended]')?.textContent).toContain('the session ended (0)')
      expect(getByText('Resume')).toBeTruthy()
      expect(s.footers).toEqual([])
    })
  }
})

/* ------------------------------------------------------------------ *
 * Too small for a terminal: the tile (protocol 2.58.0)
 * ------------------------------------------------------------------ */

describe('the tile, in a small box', () => {
  const SMALL = { width: 200, height: 200 }
  const asks = (item: Partial<ActivityRow> = {}): ActivityRow => ({ id: 'a', state: 'attention', label: 'tighten the methods', since: 1, ...item }) as ActivityRow

  test('a small box shows the tile over the terminal, which stays mounted and hidden; a large one shows the terminal', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'tighten the methods', running: true })] })
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} tileSize={SMALL} />)
    await flush()
    const tile = container.querySelector('[data-tile="a"]')
    expect(tile).not.toBeNull()
    expect(container.querySelector('.kehikot-tile-face')?.getAttribute('title')).toBe('OpenCode — tighten the methods. Idle.')
    expect(all(container)).toEqual(['whole@3:a'])
    expect((container.querySelector('[data-terminal]')!.closest('[hidden]'))).not.toBeNull()
    rerender(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} tileSize={{ width: 900, height: 600 }} />)
    await flush()
    expect(container.querySelector('[data-tile]')).toBeNull()
    expect(all(container)).toEqual(['whole@3:a'])
    expect(mounted.length).toBe(1)
  })

  test('the tile reads the session’s activity: working, then a question, answered from the tile into the session', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'tighten the methods', running: true })] })
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} tileSize={SMALL} />)
    await flush()
    act(() => s.feeds[0]!.heard.activity!([asks({ state: 'working' }), asks({ id: 'other', state: 'attention' })]))
    expect(container.querySelector('.kehikot-tile')?.getAttribute('data-look')).toBe('working')
    act(() => s.feeds[0]!.heard.activity!([asks({ question: { text: 'Merge it?', choices: ['Yes', 'No'], to: { module: 'kehikot.opencode', session: 'a' } } } as Partial<ActivityRow>)]))
    expect(container.querySelector('.kehikot-tile')?.getAttribute('data-look')).toBe('question')
    answered.length = 0
    fireEvent.click(container.querySelector('button[data-action=answer]')!)
    fireEvent.click(container.querySelector('button[data-choice=Yes]')!)
    await flush()
    expect(answered).toEqual(['Yes'])
  })

  test('a place with no conversation, in a small box: its new one is started behind the tile, not left until the box grows', async () => {
    const s = told()
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} tileSize={SMALL} />)
    await flush()
    /* The tile, over a view that runs hidden: the server starts OpenCode for the place now. */
    expect(container.querySelector('[data-tile="new"]')).not.toBeNull()
    expect(container.querySelector('[data-terminal="whole@3:new"]')?.getAttribute('data-background')).toBe('yes')
    /* Spoken to from anywhere, the server files it under the place as its own and says which it is: the tile follows it. */
    s.held[KEY()] = [row('x', { label: 'what was first asked', running: true })]
    s.state.own = 'x'
    act(() => view('whole@3:new').say({ session: 'x', exists: true, typed: true }))
    await flush()
    expect(container.querySelector('[data-tile="x"]')).not.toBeNull()
    /* Large: the same view, shown and no longer behind anything. */
    rerender(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} tileSize={{ width: 900, height: 600 }} />)
    await flush()
    expect(container.querySelector('[data-terminal="whole@3:x"]')?.getAttribute('data-background')).toBe('no')
    expect(mounted.length).toBe(1)
  })

  test('pressing the tile asks the host to show it large, or shows it in place on a host that cannot', async () => {
    const s = told({ [KEY()]: [row('a', { label: 'tighten the methods', running: true })] })
    let asked = 0
    s.hosted.expand = async () => void asked++
    const { container, rerender } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} tileSize={SMALL} />)
    await flush()
    fireEvent.click(container.querySelector('.kehikot-tile-face')!)
    expect(asked).toBe(1)
    expect(container.querySelector('[data-tile]')).not.toBeNull()
    const older = { ...s.hosted, expand: undefined }
    rerender(<Sessions theme="dark" at={at()} api={s.api} hosted={older} tileSize={SMALL} />)
    await flush()
    expect(container.querySelector('.kehikot-tile-face')?.getAttribute('aria-label')).toContain('Show here')
    fireEvent.click(container.querySelector('.kehikot-tile-face')!)
    await flush()
    expect(container.querySelector('[data-tile]')).toBeNull()
  })
})

describe('the project’s other folders changed while its session runs', () => {
  const line = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-folders]')
  const button = (container: HTMLElement) => line(container)?.querySelector('button') as HTMLButtonElement | undefined

  test('says it applies when the session restarts, offers the restart (not while it works), and goes when they are the same again', async () => {
    const s = server({ [KEY()]: [row('a')] })
    const restarted: [string, string | undefined][] = []
    s.api.restart = async (session, why) => void restarted.push([session, why])
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} />)
    await flush()
    act(() => view('whole@3:a').say({ session: 'a', exists: true }))
    expect(line(container)).toBeNull()

    act(() => view('whole@3:a').say({ session: 'a', folders: 'changed' }))
    expect(line(container)?.textContent).toContain('The folders sessions may work in changed. That applies when the session restarts.')
    act(() => view('whole@3:a').say({ session: 'a', folders: 'same' }))
    expect(line(container)).toBeNull()

    act(() => view('whole@3:a').say({ session: 'a', folders: 'changed' }))
    act(() => view('whole@3:a').say({ session: 'a', state: 'working', since: 1 }))
    expect(button(container)?.disabled).toBe(true)
    act(() => view('whole@3:a').say({ session: 'a', state: 'finished', since: 2 }))
    await act(async () => button(container)!.click())
    expect(restarted).toEqual([['a', 'folders']])
    expect(line(container)).toBeNull()
  })
})

describe('the project’s other folders changed, in a footer the host draws', () => {
  test('the footer says it and its Restart restarts for the folders; the page draws no row of its own', async () => {
    const s = told({ [KEY()]: [row('a')] })
    const footers: unknown[][] = []
    s.hosted.drawsFooter = true
    s.hosted.footer = (items) => void footers.push(items)
    const restarted: [string, string | undefined][] = []
    s.api.restart = async (session, why) => void restarted.push([session, why])
    const { container } = render(<Sessions theme="dark" at={at()} api={s.api} hosted={s.hosted} />)
    await flush()
    act(() => view('whole@3:a').say({ session: 'a', exists: true }))
    act(() => view('whole@3:a').say({ session: 'a', folders: 'changed' }))
    expect(container.querySelector('[data-folders]')).toBeNull()
    const items = footersSchema.parse(footers.at(-1))
    expect(items.map((one) => one.id)).toContain('restart-folders')
    let answer: unknown
    await act(async () => {
      answer = s.hosted.presses.current?.({ item: 'restart-folders', place: 'footer' })
    })
    expect(answer).toBe(true)
    expect(restarted).toEqual([['a', 'folders']])
  })
})
