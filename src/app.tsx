import { SessionsPage } from 'kehikot-agent-kit/page/sessions-page'
import type { SessionsPageParts } from 'kehikot-agent-kit/page/sessions-page-parts'
import { footerWords } from './view/footer.ts'
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { NOT_COVERED, type Covered, type FindCount } from 'kehikot-module-protocol/client'
import { LAND_WITHIN_MS, showIsNews, tileItemOf, type ActivityItem, type BoxSize, type FooterItemInput, type HeaderItemInput, type SharedShow } from 'kehikot-module-protocol'

import { held, probeServer, type PressAnswer } from 'kehikot-module-protocol/client'
import { AgentTile, Cover, coverFor, useFocus, useHost, useServerStanding, useTileSize, type CoverState } from 'kehikot-module-protocol/client/react'

import type { Listing } from '../doors.ts'
import type { Command, Elsewhere, Notice } from '../live.ts'
import type { Context } from '../meter.ts'
import { ID, NOTICES } from '../ids.ts'
import type { State } from '../program.ts'
import { api as realApi, type Api } from './api.ts'
import { DISCONNECT, MAKE_OWN, NOT_CONNECTED, NOT_OPENED, RESUME, TOLD, VIEW, asksLive, connected, disconnectedLine, HERE_COMMAND, NONE_CONNECTED, STARTED_HERE, itemSession, landingStep, resumeToggle, showStep, viewHeader, NEW, UNTITLED } from './view/conversations.ts'
import type { Landed } from 'kehikot-agent-kit/page/land-on'
import { onOpenedLand } from 'kehikot-agent-kit/page/session-view'
import { answers as keptAnswers } from 'kehikot-agent-kit/page/answers'
import { type SessionsTypes } from 'kehikot-agent-kit/page/sessions-core'
import { ContextLine } from './view/meter.tsx'
import {
  COPY,
  LEAVE,
  elsewhereSaid,
  answerFor,
  stillAnswered,
  MOST_VIEWS,
  SETTLE_MS,
  brief,
  decide,
  noticeLine,
  placeId,
  projectOf,
  relinked,
  standing,
  standingWords,
  LEFT_OUT,
  surplus,
  type Standing as Place,
  COPY_HERE,
  NEW_HERE,
  leftSaid,
} from './view/places.ts'
import { TerminalView, keyGate, type Said } from './view/terminal-view.tsx'
import { TaskView, taskSession } from './view/task-view.tsx'
import { findSlot, type FindSlot } from 'kehikot-module-protocol/client/find'
import { Button } from '@/components/ui/button'

/** What the shared sentences call this module. */
const NAME = 'OpenCode'
/** The mark its tile is drawn with. */
const ICON = 'brand:opencode'

/** The server's reasons for closing a socket that the page acts on (`CLOSED` in live.ts). */
const INSTALLED = 4010
const MISSING = 4404
/** Put away while it was quiet and nobody was looking. Not news: the view is let go and nothing is drawn. */
const RESTED = 4001
/** The session is open in another process that cannot be attached to. Nothing was started: the person is asked. */
const ELSEWHERE = 4409
/** Ended on the person's press to be resumed in the project's new folder: the view opens it again at once. */
const MOVED = 4002

/** Try again: ask whether this module's own server is there now. The standing it reports is what redraws. */
const knock = () => void probeServer()

/** What a refused list says while Try again asks again. */
export const TRYING = 'Trying…'

/**
 * Which session this page was showing for a place, kept for as long as the
 * tab lives and no longer.
 *
 * Not a default — the owner asked to be asked, and a page opened afresh asks.
 * It is here for the reload nobody chose: the plumbing reloads a page that is
 * older than its server, Vite's client reloads one when its server returns,
 * and a person who answered "which one?" a minute ago should come back to
 * what was on screen. Scoped by project — its id when the host sends one, so
 * a renamed folder is the same project — and keyed by place, so a choice made
 * in one place cannot land in another.
 */
const remembered = held<string>('kehikot.opencode.showing', (stored) => (typeof stored === 'string' && stored ? stored : null))

/** A press on one of this module's header items — or, with `place: 'footer'`, its footer's — as the page takes it. */
type Press = (press: { item: string; value?: string | boolean; place?: 'header' | 'footer'; carried?: string }) => PressAnswer

/**
 * What the page asks of a host beyond being told where it stands: carry a
 * notice, and draw this kehikko's conversations in the container's own menus.
 * Handed to `Sessions` whole, so that a test can stand one in and a page
 * nothing is framing has none.
 */
export interface Hosted {
  /** Send one extension payload through the host (`events.emit`). */
  emit(extension: string, payload: Record<string, unknown>): Promise<unknown>
  /**
   * Say what the sessions are doing, whole (`activity.set`, protocol 1.5.0). The client sends it
   * to a host that answers the method, drops a list identical to the last, and sends nothing to
   * one that does not. Absent from a host stand-in that predates it.
   */
  activity?: (items: ActivityItem[]) => void
  /**
   * The methods the host said it answers for this module (`hello.answers`), or null from a host
   * that did not say. A host that answers `activity.set` holds the activity list, and derives
   * the one-time notice from its transitions itself: this module then sends no `events.emit`.
   */
  answers?: readonly string[] | null
  /** Declare the header items, whole. */
  header(items: HeaderItemInput[]): void
  /**
   * Whether the host draws this module's declared footer (`hello.footer`, protocol 2.38.0): `true`,
   * or `false`/`null` from a host that does not (an older app, or before the greeting). Only when it
   * is `true` is the footer declared and the page's own bottom rows left undrawn.
   */
  drawsFooter?: boolean | null
  /** The acts the host carries out inside the person's click (`hello.carries`, protocol 2.40.0): `copy` makes Copy a footer run. */
  carries?: readonly string[] | null
  /** Declare the footer items, whole. */
  footer?: (items: FooterItemInput[]) => void
  /** Where the page puts what takes a press. */
  presses: MutableRefObject<Press | null>
  /**
   * Show this container large over the canvas (`view.expand`, protocol 2.58.0), on the person's press
   * on the tile. Absent from a host that does not say it answers it: the tile then shows the
   * conversation in place.
   */
  expand?: () => Promise<unknown>
}

/** Go to it (protocol 2.120.0): what the page that hears `kehikot.opened` reads of the view that lands. */
export interface GoTo {
  lander: MutableRefObject<((question: string | null, live: boolean) => Landed | null) | null>
  view: MutableRefObject<string | null>
  doings: MutableRefObject<readonly ActivityItem[]>
}

/** Whether the host's greeting says it takes `activity.set`, and so makes notices from it: the agent kit's. */
export { holdsActivity } from 'kehikot-agent-kit/page/sessions-core'

/**
 * What a person answered about a conversation another process has open ("Leave it", or the other
 * answer), by project and conversation, kept across reloads: the agent kit's (`page/answers`), under this
 * module's own name.
 */
const answers = keptAnswers(`${ID}.elsewhere`)

/** This module's types, as the Sessions page's state core carries them (`page/sessions-core`). */
interface Types extends SessionsTypes {
  place: Place
  listing: Listing
  state: State
  context: Context
  elsewhere: Elsewhere
  said: Said
  command: Command
}

/** This module's rules for a place, its close codes and its words for a notice, as the state core uses them. */
const PARTS = {
  id: ID,
  notices: NOTICES,
  codes: { moved: MOVED, rested: RESTED, elsewhere: ELSEWHERE, missing: MISSING },
  mostViews: MOST_VIEWS,
  placeId,
  projectOf,
  relinked,
  surplus,
  decide,
  connected,
  showStep: (show: SharedShow | null, acted: SharedShow | null, listing: Listing | null) => showStep(show, acted, listing, showIsNews),
  noticeLine,
  remembered,
  answers,
  answerFor,
  stillAnswered,
}

export function App() {
  const presses = useRef<Press | null>(null)
  /** The search of the session on screen, for the host's find bar (`TerminalView`). */
  const finder = useMemo(findSlot, [])
  /* What to show: the newest of the host's `context.show` and an item the person opened. */
  const openedSeq = useRef(0)
  const [shown, setShown] = useState<SharedShow | null>(null)
  /* Go to it (protocol 2.120.0): what lands on the question in the view on screen (`TerminalView`), and
     what the page and the Inbox's item last said, read when the conversation has come on screen. */
  const goTo = useMemo<GoTo>(() => ({ lander: { current: null }, view: { current: null }, doings: { current: [] } }), [])
  const { lander, view: viewNow, doings: doingsNow } = goTo
  const landingTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  /* One conversation on its own, for one of Kehikot's tasks or the host's Spaces Map (`agent.tasks`' view): no greeting needed. */
  const task = useMemo(() => taskSession(window.location.search), [])
  const stopTaskLanding = useRef<(() => void) | null>(null)
  useEffect(() => () => stopTaskLanding.current?.(), [])
  const host = useHost(ID, {
    /* Answered at once and always no: a terminal holds a session, not a
       document with anchors, and silence would make every reference pointing
       here sit out the host's timeout first. */
    onGoto: (_goto, answer) => {
      answer(false, 'A terminal holds a session, not a document: there is nothing here to walk to.')
    },
    onPress: (press) => (presses.current ? presses.current(press) : 'There is no conversation here yet.'),
    /* The host's find bar (protocol 2.69.0): the session on screen searches its screen and scrollback
       (`xtermFind`, protocol 2.74.0, set in the slot by `TerminalView`). No session on screen is nothing to search. */
    onFind: finder.onFind,
    /* The person opened one of this module's Inbox items and the host has come to its place (protocol
       2.35.0): that conversation is put on screen, as an ask to show it is — which is them looking at
       it, and its "needs you" goes. One of another place is left alone. */
    onOpened: (opened) => {
      const { item, go, land } = opened
      /* The view of one conversation (protocol 2.121.0): the host sends it only its own conversation's items. The
         question is at the foot for the session's own item; anything else is landed in the conversation, saying where
         the question is. Once it is on screen (`onOpenedLand`), or said why not. Nothing is typed. */
      if (task) {
        stopTaskLanding.current?.()
        stopTaskLanding.current = null
        if (!go) return
        const live = itemSession(item) === task && asksLive(item)
        stopTaskLanding.current = onOpenedLand(opened, () => lander.current?.(null, live) ?? null, { gate: keyGate, notOpened: NOT_OPENED, within: LAND_WITHIN_MS })
        return
      }
      const session = itemSession(item)
      if (session) setShown({ subject: 'agent-session', id: session, at: `opened-${Date.now()}-${++openedSeq.current}` })
      /* Go to it (protocol 2.120.0): once that conversation is on screen, the question is landed on where
         its screen allows, and where it landed is said, once. Nothing is typed. */
      if (!go) return
      keyGate.arm()
      if (landingTimer.current) clearInterval(landingTimer.current)
      if (!session) {
        land('none', NOT_OPENED)
        return
      }
      const question = doingsNow.current.find((one) => one.id === item)?.question?.text ?? null
      const started = Date.now()
      landingTimer.current = setInterval(() => {
        const landed = viewNow.current === session && lander.current ? lander.current(question, asksLive(item)) : null
        const said = landingStep(landed, Date.now() - started)
        if (!said) return
        if (landingTimer.current) clearInterval(landingTimer.current)
        landingTimer.current = null
        if (said.landed === 'question') land('question')
        else land(said.landed, said.why)
      }, 250)
    },
  }, {
    /* The kept view (protocol 2.70.0): every switch and toggle here is either which conversation is on
       screen (which this module keeps per place itself) or a project setting a press writes, so none is
       pressed back by the client. The scroll is the document's, which does not move: the session's
       scrollback is the emulator's own, drawn again from the session on every attach, and is not marked
       `data-kehikot-scroll`. */
    keepView: { except: [VIEW, RESUME] },
  })
  const contextShow = host.context?.show ?? null
  useEffect(() => setShown(contextShow), [contextShow])
  /* The parts as one steady value: the same array until the list changes by
     value, so the place below moves when a part is picked and not every time
     the host speaks. */
  const { parts } = useFocus(host)
  const { where, projectPath, projectId, epic, kehikko } = host
  /* The kehikko by its `key` when the host sends one, and by its `id` when it
     does not (see `standing`). All three are dependencies: the key is what the
     place is, and the id and the name are written beside it. */
  const space = host.context?.space ?? null
  const spaceSaid = space ? JSON.stringify(space.path) : ''
  /* The instance the host says this is (protocol 2.133.0), and the mode's scope: at `project` the root space. */
  const instance = (host.context as { instance?: { space?: readonly string[] } | null } | null)?.instance ?? null
  const instanceSaid = instance?.space ? instance.space.join('/') : null
  const scope = host.context?.scope ?? null
  const at = useMemo(
    () => standing({ where, projectPath, projectId, epic, parts, kehikko, space, instance, scope }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [where, projectPath, projectId, epic, parts, kehikko?.key, kehikko?.id, kehikko?.name, spaceSaid, instanceSaid, scope],
  )
  const server = useServerStanding()
  const cover = coverFor({ where, projectPath, server })
  const { request, header, footer, drawsFooter, activity, answers, hostCarries } = host
  const hosted = useMemo<Hosted | null>(
    () =>
      where === 'hosted'
        ? {
            emit: (extension, payload) => request('events.emit', { extension, payload }),
            activity,
            answers,
            header,
            footer,
            drawsFooter,
            carries: hostCarries,
            presses,
            ...(answers?.includes('view.expand') ? { expand: () => request('view.expand', { expand: true }) } : {}),
          }
        : null,
    [where, request, header, footer, drawsFooter, activity, answers, hostCarries],
  )
  /* The modules on this kehikko, as one steady string: a change is what offers "Restart to load …". */
  const containers = host.containers.map((one) => one.module).sort().join(',')
  if (task) return <TaskView session={task} theme={host.theme} onDrawn={host.ready} projectPath={projectPath ?? null} lander={lander} />
  return <Sessions theme={host.theme} at={at} cover={cover} hosted={hosted} canvasEpic={epic} containers={containers} show={shown} covered={host.covered} visible={host.visible} finder={finder} onFound={host.findResult} onDrawn={host.ready} goTo={goTo} />
}

/**
 * The session for the place the canvas is about, on screen.
 *
 * Separate from `App` so that it can be rendered in a test with the canvas's
 * answer handed in as a prop. What it decides is in `view/places.ts`; this
 * holds the state and draws it.
 *
 * ## Every view stays mounted, and it matters less than it does in Terminal
 *
 * Views not on screen are `hidden`, so coming back to a place is instant and
 * its scrollback is exactly as it was. But a view here is only a viewer: the
 * session is the server's. Letting one go — to keep the page to `MOST_VIEWS`
 * emulators, or because the page reloaded — ends nothing, and the next view
 * of that session is sent its screen.
 *
 * ## A place opens its session, and nothing stands in the way
 *
 * There is no number of running sessions at which a place is refused, and
 * so no list a person is made to end something from. A session left waiting
 * behind another view for a long time has its process put away by the server
 * (`QUIET_REST` in live.ts); its view here is told so, is let go without a
 * word, and coming back to the place resumes the same session.
 *
 * ## OpenCode's own UI, always
 *
 * There is no list of the project's conversations to pick from: the place
 * opens one of its connected conversations, or a new one when it has none
 * (`decide` in view/places.ts). Choosing among the connected ones is the
 * header's View menu; starting another is OpenCode's own `/clear`, and
 * going to an older one its own `/resume`, both in the terminal.
 *
 * One question is still put before anything is started, in the terminal's
 * own space: a session another OpenCode process has open, and that cannot
 * be attached to, is not resumed. The server says who has it and closes the
 * socket (`ELSEWHERE`), and the person chooses between leaving it and opening
 * a copy, with what a copy means beside the word. While that stands for a
 * place, nothing is opened there by itself (`blocked`). A session OpenCode
 * Code runs in the background needs no question: the server attaches to it.
 *
 * ## What is drawn besides the terminal
 *
 * One slim bar above it while no conversation is connected to this kehikko
 * (`view/bar.tsx`), saying so and what to type where. Nothing else costs a
 * row while a session is running. A strip appears along the bottom only when
 * there is nothing running to take the space from: the session has ended,
 * the install did not finish, or this module's server has gone.
 *
 * ## What a session is doing, and what is done about it
 *
 * Its program says — working, needs you, finished (`State` in program.ts) —
 * and the page is told as it changes, on the view's own socket and, for the
 * sessions it has no view of, on one feed (`api.feed`). It is drawn as one
 * glyph before its title in the header's View menu, and adds no row, line or
 * pixel of height to the page.
 *
 * When a session nobody has on screen comes to need its person, or finishes,
 * the server raises a notice and ONE framed page passes it to the host, in
 * the protocol's own format, for whatever on the canvas shows such lines.
 * The line names the session and its place in words. Pressing it goes
 * nowhere: the format carries an epic and no place, and a line on somebody
 * else's panel is not this module's to make pressable.
 *
 * The connected conversations are declared for the container's header as a
 * View switch, with "Make this the kehikko's own" and "Disconnect from this
 * kehikko" beside it (`viewHeader` in view/conversations.ts).
 *
 * ## When a conversation is connected from inside it
 *
 * `/kehikot-here`, typed in a conversation, writes the record and tells every
 * page following the project which place it went to (the feed's `sessions`
 * event). The page on that place reads its list again — so the bar goes —
 * and puts that conversation on screen (`switchTo`).
 */
export function Sessions({
  theme,
  at,
  cover = null,
  api = realApi,
  settleMs = SETTLE_MS,
  hosted = null,
  canvasEpic = null,
  containers = '',
  show = null,
  covered = NOT_COVERED,
  visible = true,
  tileSize = null,
  finder,
  onFound,
  onDrawn,
  goTo,
}: {
  /**
   * Go to it from the Inbox (protocol 2.120.0): where the view on screen puts what lands on a question,
   * and where this tells the page which conversation is on screen and what the sessions are doing.
   */
  goTo?: GoTo
  /**
   * The page is drawn (protocol 2.70.0, the host's `ready()`): the first of a session's bytes on
   * screen, or a page that has no terminal to wait for. Never gated on being visible: the host keeps
   * the page hidden while its cover is up.
   */
  onDrawn?: () => void
  /** Where the session on screen puts its search, for the host's find bar (protocol 2.69.0). */
  finder?: FindSlot
  /** A count that changed by itself under an open search, to the host. */
  onFound?: (count: FindCount) => void
  theme: 'light' | 'dark'
  /** The place the canvas is about, or null when there is nothing to open. */
  at: Place | null
  /** The shared not-ready state — waiting, unhosted, no project, server down, page stale — or none. */
  cover?: CoverState | null
  api?: Api
  /** How long a place is stood on before a new session is started for it. */
  settleMs?: number
  /** The host, for the two things asked of it; null when nothing is framing the page. */
  hosted?: Hosted | null
  /** The epic the canvas is on, which is not always the epic of the session a notice is about. */
  canvasEpic?: string | null
  /** The modules on this kehikko, sorted and joined: when it changes, a running session may lack a door. */
  containers?: string
  /** One thing another module asked to have shown here (`context.show`, protocol 2.28.0): an agent session. */
  show?: SharedShow | null
  /** What the host's revealed header and footer cover of the page (protocol 2.42.0), for the view on screen. See `kehikot-agent-kit/page/keep-last`. */
  covered?: Covered
  /**
   * Whether the host has this page on screen (protocol 2.44.0, `kehikot.visible`). A page the host
   * keeps hidden on a kehikko the person left is not being looked at: no view of it is `watched`, so
   * a question that arrives then is not taken as seen, and coming back is looking again (`saw`).
   */
  visible?: boolean
  /** The page's size, given instead of measured (a test). Null: measured (`useTileSize`). */
  tileSize?: BoxSize | null
}) {

  const pageApi = useMemo(() => ({
    ...api,
    setSetting: api.setResume ? (project: string, change: Record<string, boolean>) => api.setResume!(project, change.resumeCutOff!) : undefined,
  }), [api])
  return <SessionsPage parts={PAGE} {...{ theme, at, cover, api: pageApi, settleMs, hosted, canvasEpic, containers, show, covered, visible, tileSize, finder, onFound, onDrawn, goTo }} />
}

const PAGE: SessionsPageParts<Types, ActivityItem, Notice> = {
  ...PARTS,
  name: NAME, icon: ICON, closed: { installed: INSTALLED }, knock, trying: TRYING,
  itemSession, tileItem: tileItemOf,
  components: { Button, Cover, AgentTile, TerminalView, ContextLine, useTileSize },
  words: {
    footer: footerWords,
    bar: { command: HERE_COMMAND, none: NONE_CONNECTED, started: STARTED_HERE },
    compactSent: `Compact sent: ${NAME} is compacting the conversation.`,
    notReady: `It is not known yet whether ${NAME} is waiting at its prompt.`,
    program: NAME, leave: LEAVE, copy: COPY, copyHere: COPY_HERE, newHere: NEW_HERE, leftOut: LEFT_OUT,
    disconnected: disconnectedLine, standing: standingWords, elsewhere: elsewhereSaid, left: leftSaid, brief,
  },
  header: {
    untitled: UNTITLED,
    ids: { view: VIEW, fresh: NEW, disconnect: DISCONNECT, notConnected: NOT_CONNECTED, told: TOLD, makeOwn: MAKE_OWN },
    toggles: [{ id: RESUME, key: 'resumeCutOff', ask: 'Say whether conversations cut off by a restart are resumed.', items: resumeToggle }],
    items: viewHeader,
  },
}
