import { confirmReplacement } from 'kehikot-agent-kit/page/open-step'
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
import { NoConversationBar } from './view/bar.tsx'
import { OthersHere, type OtherHere } from 'kehikot-agent-kit/page/others-here'
import { ToldPanel } from './view/told.tsx'
import type { Told } from './api.ts'
import { DISCONNECT, MAKE_OWN, NOT_CONNECTED, NOT_OPENED, RESUME, TOLD, VIEW, asksLive, connected, disconnectedLine, optionDetail, itemSession, landingStep, resumeToggle, showStep, viewHeader, NEW, UNTITLED } from './view/conversations.ts'
import type { Landed } from 'kehikot-agent-kit/page/land-on'
import { onOpenedLand } from 'kehikot-agent-kit/page/session-view'
import { ElsewhereQuestion } from 'kehikot-agent-kit/page/elsewhere'
import { answers as keptAnswers } from 'kehikot-agent-kit/page/answers'
import { useSessionsCore, type SessionsTypes } from 'kehikot-agent-kit/page/sessions-core'
import { WORKING_ELSEWHERE, workingItem, workingPress } from 'kehikot-agent-kit/page/working-elsewhere'
import { FOOT, SAID_MS, WORKING, footerItems, type FooterState } from './view/footer.ts'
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
  /** This project's "Resume conversations cut off by a restart", by project; absent until read. */
  const [resume, setResume] = useState<{ project: string; on: boolean } | null>(null)
  /** The page's own size, and whether it is small enough for the tile. */
  const size = useTileSize(tileSize)
  /** "Show here", on a host that cannot show the container large: the conversation in the small box, until it grows. */
  const [inPlace, setInPlace] = useState(false)
  useEffect(() => {
    if (!size.tile) setInPlace(false)
  }, [size.tile])
  /* The page's state, and what keeps it: the agent kit's (`page/sessions-core`), the same in every agent module. */
  const {
    views, standings, labels, states, setListing, refusal, blocked, setBlocked, hows, moves, dismissed, setDismissed, notMoved,
    setNotMoved, log, setLog, installing, setInstalling, setAgain, contexts, readies, commanded, commands, typer, doings,
    refolded, setRefolded, trying, count, id, here, view, drop, tryAgain, open, copyHere, stood, said,
  } = useSessionsCore<Types, ActivityItem, Notice>({ at, api, settleMs, hosted, canvasEpic, containers, show, goTo }, PARTS)

  const step = here && !view ? decide(here, null) : null
  const standingNow = view ? standings[view.n] : undefined
  const ended = standingNow?.at === 'closed' ? standingNow : null

  /* The question about a session that is open elsewhere, for this place, until it is answered. */
  const stuck = blocked && blocked.place === id && !view ? blocked : null
  const questioning = Boolean(at && here && !installing && stuck && !stuck.left && !stuck.copy)
  /* Answered "Leave it": nothing is on screen, and one sentence says so. */
  const leftAlone = Boolean(at && here && !installing && stuck?.left)
  const stuckLabel = stuck ? labels[stuck.session] || [...(here?.sessions ?? []), ...(here?.others ?? [])].find((one) => one.id === stuck.session)?.label || '' : ''
  const wanting = Boolean(at && here && !installing && !view && step?.do === 'install')
  /* What the place opens, and the others it lists: the ones the strip offers to delete. */
  const opens = here ? decide(here) : null
  const others: OtherHere[] = here
    ? connected(here)
        .filter((one) => one.id !== (opens?.do === 'open' ? opens.session : null))
        .map((one) => ({
          id: one.id,
          title: one.label,
          detail: optionDetail(one, Date.now()),
          busy: one.state === 'working' ? 'Working — delete it once it has finished' : one.state === 'needs-you' ? 'Waiting for you — answer it first' : null,
        }))
    : []

  /* Drawn without a terminal (protocol 2.70.0): what is on screen is words, not a session to wait for. */
  const wordsOnly = Boolean((cover && cover !== 'waiting' && !(view || installing)) || (!cover && at && refusal && !view) || wanting || questioning || leftAlone)
  useEffect(() => {
    if (wordsOnly) onDrawn?.()
  }, [wordsOnly, onDrawn])

  const terminal = Boolean(at && view && !installing)
  const label = view ? brief((view.session && (labels[view.session] || here?.sessions.find((one) => one.id === view.session)?.label)) || '') : ''
  /* What the session on screen is besides this module's own: a view of a background one, a copy, or unchecked. */
  const how = view ? standingWords(hows[view.n], here?.program.name ?? 'OpenCode', Date.now()) : null
  const doing = (view?.session && Object.hasOwn(states, view.session) ? states[view.session] : undefined) ?? null
  /* The session on screen runs in a folder its project has left: the line saying so, until dismissed. */
  const movedTo = view && at && moves[view.n] && dismissed[view.n] !== moves[view.n] ? at.projectPath : null
  const working = doing?.state === 'working'
  /* Drawn as the tile: too small, a session view on screen, and not shown in place by the person's press. */
  const tiled = Boolean(size.tile && terminal && view && !inPlace)
  /* The kehikko gained or lost a module since the session on screen was started: its doors are not
     the kehikko's any more. Asked when the containers change, and said in one line with a restart. */
  const [doorsNow, setDoorsNow] = useState<{ session: string; added: string[]; removed: string[] } | null>(null)
  const viewed = view?.session ?? null
  const seenContainers = useRef('')
  useEffect(() => {
    /* Asked as well when a session comes on screen: its doors may have changed while another was. */
    const key = `${containers}|${viewed ?? ''}`
    if (seenContainers.current === key) return
    seenContainers.current = key
    if (!viewed || !api.doors) return
    let live = true
    void api
      .doors(viewed)
      .then((changed) => {
        if (live) setDoorsNow(changed && (changed.added.length || changed.removed.length) ? { session: viewed, ...changed } : null)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [containers, viewed, api])
  const doorsLine = doorsNow && doorsNow.session === viewed ? doorsNow : null
  const restartForDoors = () => {
    if (!viewed || !api.restart || working) return
    setDoorsNow(null)
    void api.restart(viewed, 'doors').catch(() => {})
  }
  /* The project's other folders changed since the session on screen started (folders.ts): they apply when it restarts. */
  const foldersLine = Boolean(view && refolded[view.n])
  const restartForFolders = () => {
    if (!viewed || !view || !api.restart || working) return
    setRefolded((all) => ({ ...all, [view.n]: false }))
    void api.restart(viewed, 'folders').catch(() => {})
  }
  const restartHere = () => {
    const session = view?.session
    if (!session || !api.restart || working) return
    setNotMoved(null)
    void api.restart(session).catch((error: unknown) => setNotMoved(error instanceof Error ? error.message : String(error)))
  }

  /*
   * This kehikko's conversations, as the program can open them here: what the bar and the View menu
   * are about. Nothing while the program is missing or being installed.
   */
  const usable = Boolean(at && here && here.program.found && !here.program.lacks && !installing)
  const rows = usable ? connected(here) : []
  /* What each row says, with what has been said since the list was read. */
  const worded = rows.map((one) => (labels[one.id] ? { ...one, label: labels[one.id]! } : one))
  /* Said after a disconnect, in full, until dismissed or another conversation is connected. */
  const [farewell, setFarewell] = useState<{ place: string; title: string } | null>(null)
  /* The project's setting, read when the project changes. */
  const settingsOf = at?.projectPath ?? null
  useEffect(() => {
    if (!settingsOf || !api.settings) return
    let live = true
    void api
      .settings(settingsOf)
      .then((said) => live && setResume({ project: settingsOf, on: said.resumeCutOff }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [settingsOf])
  const resumeOn = resume && resume.project === settingsOf ? resume.on : null
  /* Whether the host draws the footer (protocol 2.38.0). Then what is said about the conversation on
     screen — what it is besides this module's own — is the footer's, and the header only chooses. */
  const drawsFooter = hosted?.drawsFooter === true
  const items = useMemo<HeaderItemInput[]>(
    () => (usable ? [...viewHeader({ rows: worded, own: here ? here.own : undefined, viewing: view?.session ?? null, viewingLabel: label, viewingElsewhere: Boolean(how) && how?.word !== 'unchecked' && how?.word !== LEFT_OUT, now: Date.now() }), ...workingItem(worded, view?.session ?? null, states, UNTITLED), ...resumeToggle(resumeOn)] : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [usable, JSON.stringify(workingItem(worded, view?.session ?? null, states, UNTITLED)), JSON.stringify(worded.map((one) => [one.id, one.label, one.state ?? '', one.lastActive, one.running, one.elsewhere ?? null, one.as ?? null])), here?.own, view?.session, label, how?.word, resumeOn],
  )
  useEffect(() => {
    hosted?.header(items)
  }, [hosted, items])

  /*
   * The footer, when the host draws it (protocol 2.38.0): what the bottom rows below say, declared
   * from the same state, and the rows themselves left undrawn. With any other host nothing is
   * declared and the rows are drawn as they always were.
   */
  const lineShown = Boolean(terminal && view && view.session && !ended && !cover && standingNow?.at === 'live')
  /* What the last Compact or Clear came to, for the view it was pressed in, for a while. */
  const [footSaid, setFootSaid] = useState<{ n: number; text: string } | null>(null)
  useEffect(() => {
    if (!footSaid) return
    const off = setTimeout(() => setFootSaid(null), SAID_MS)
    return () => clearTimeout(off)
  }, [footSaid])
  const answered = view ? commanded[view.n] : undefined
  useEffect(() => {
    if (view && answered && !answered.ok && answered.why) setFootSaid({ n: view.n, text: answered.why })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answered?.at])
  const footReady = view && Object.hasOwn(readies, view.n) ? (readies[view.n] ?? null) : 'It is not known yet whether OpenCode is waiting at its prompt.'
  /* How the last Copy of the command went, for a while. The host wrote the clipboard (protocol 2.40.0). */
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  useEffect(() => {
    if (!copied) return
    const off = setTimeout(() => setCopied(null), SAID_MS)
    return () => clearTimeout(off)
  }, [copied])
  /* Copy is a footer run only where the host writes the clipboard itself: a relayed press has no click to write it with. */
  const hostCopies = Boolean(hosted?.carries?.includes('copy'))
  const farewellHere = Boolean(!cover && usable && farewell && farewell.place === id)
  const unconnected = Boolean(!cover && usable && rows.length === 0 && !farewellHere)
  /* What is on screen is the new conversation this module started for this place: it is filed under
     the place by itself, as its own, once its person speaks to it (`autoFile` in context.ts), so the
     bar says that rather than that nothing is connected. */
  const startedHere = Boolean(unconnected && terminal && view?.started)
  const footState: FooterState = {
    session: terminal && view && !cover ? { state: doing?.state ?? null, label, how: how ? { word: how.word, means: how.means } : null } : null,
    unconnected: unconnected ? { copy: hostCopies, copied, ...(startedHere ? { started: true } : {}) } : null,
    disconnected: farewellHere && farewell ? disconnectedLine(farewell.title) : null,
    line:
      lineShown && view?.session
        ? {
            context: Object.hasOwn(contexts, view.session) ? (contexts[view.session] ?? null) : (here?.sessions.find((one) => one.id === view.session)?.context ?? null),
            ready: footReady,
            said: footSaid && footSaid.n === view.n ? footSaid.text : null,
          }
        : null,
    moved: terminal && view && movedTo && !ended && !cover ? { to: movedTo, notMoved, working, canRestart: Boolean(view.session && api.restart) } : null,
    doors: terminal && view && doorsLine && !ended && !cover ? { added: doorsLine.added, removed: doorsLine.removed, working } : null,
    folders: terminal && view && foldersLine && !ended && !cover ? { working } : null,
    ended: terminal && ended && !cover && view ? { why: ended.why } : null,
    installFailed: installing?.failed && !cover && here ? { failed: installing.failed, log } : null,
  }
  const footer = drawsFooter ? footerItems(footState) : null
  const footerSaid = footer ? JSON.stringify(footer) : null
  useEffect(() => {
    if (footer) hosted?.footer?.(footer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hosted, footerSaid])
  const pressFooter = (item: string, value?: string | boolean, carried?: string): PressAnswer => {
    if (item === FOOT.COPY_HERE) {
      if (!footState.unconnected) return 'A conversation is connected here already.'
      setCopied(carried === 'copy' ? 'yes' : 'failed')
      return true
    }
    if (item === FOOT.DISMISS_DISCONNECTED) {
      if (!footState.disconnected) return 'There is nothing to dismiss.'
      setFarewell(null)
      return true
    }
    if (item === FOOT.COMPACT || item === FOOT.CLEAR) {
      const which: Command = item === FOOT.COMPACT ? 'compact' : 'clear'
      if (!footState.line || !view) return 'There is no session on screen.'
      if (footReady) return `${which === 'compact' ? 'Compact' : 'Clear'} waits: ${footReady}`
      if (!(commands.current?.(which) ?? false)) return 'The session’s connection is not open; nothing was sent.'
      setFootSaid({ n: view.n, text: which === 'compact' ? 'Compact sent: OpenCode is compacting the conversation.' : 'Clear sent: a new conversation starts here.' })
      return true
    }
    if (item === FOOT.RESTART_MOVED) {
      if (!footState.moved) return 'The folder is not renamed any more.'
      if (working) return WORKING
      if (!view?.session || !api.restart) return 'There is no session here to restart.'
      restartHere()
      return true
    }
    if (item === FOOT.DISMISS_MOVED) {
      const was = view ? moves[view.n] : null
      if (!view || !was) return 'There is nothing to dismiss.'
      setDismissed((all) => ({ ...all, [view.n]: was }))
      return true
    }
    if (item === FOOT.RESTART_FOLDERS) {
      if (!footState.folders) return 'The session has the folders set now already.'
      if (working) return WORKING
      restartForFolders()
      return true
    }
    if (item === FOOT.RESTART_DOORS) {
      if (!footState.doors) return 'The kehikko’s modules are the session’s already.'
      if (working) return WORKING
      restartForDoors()
      return true
    }
    if (item === FOOT.RESUME) {
      if (!footState.ended || !view) return 'There is no ended session to resume.'
      open(view.session)
      return true
    }
    if (item === FOOT.TRY_AGAIN) {
      if (!footState.installFailed) return 'There is no failed install to try again.'
      setInstalling(null)
      setLog(false)
      setAgain((n) => n + 1)
      return true
    }
    if (item === FOOT.INSTALL_LOG) {
      if (!footState.installFailed) return 'There is no failed install whose log to show.'
      if (typeof value !== 'boolean') return 'Say whether to show the log.'
      setLog(value)
      return true
    }
    return 'That is not something here.'
  }
  /* "What this conversation was told": the panel over the terminal, for the session it was asked about. */
  const [toldOpen, setToldOpen] = useState<{ session: string; told: Told | null | undefined; error: string | null } | null>(null)
  const showTold = (session: string) => {
    if (!at || !api.told) return
    setToldOpen({ session, told: undefined, error: null })
    void api
      .told(at.projectPath, session)
      .then((told) => setToldOpen((was) => (was?.session === session ? { session, told, error: null } : was)))
      .catch((error: unknown) => setToldOpen((was) => (was?.session === session ? { session, told: null, error: error instanceof Error ? error.message : String(error) } : was)))
  }
  if (hosted) {
    hosted.presses.current = ({ item, value, place, carried }) => {
      if (place === 'footer') return pressFooter(item, value, carried)
      const session = view?.session ?? null
      const on = session !== null && rows.some((one) => one.id === session)
      /* Disconnect, from the chooser: off the record, then off the screen. Unconfirmed: it is kept. */
      const disconnect = (): PressAnswer => {
        if (!session || !on || !at || !view || id === null) return 'There is no conversation of this kehikko’s on screen to disconnect.'
        const gone = view.n
        const place = id
        const title = worded.find((one) => one.id === session)?.label || label
        if (remembered.at(projectOf(at)).read(at.key) === session) remembered.at(projectOf(at)).keep(at.key, null)
        /* Taken off the record, then off the screen: the place opens what it opens now — another of its
           conversations, or a new one with the bar — from the list read after the record changed. The
           conversation itself is not ended; typing the command in it connects it again. */
        void api.detach(at.projectPath, at.key, session).finally(() => {
          setListing(null)
          drop(gone)
          setFarewell({ place, title })
          setAgain((n) => n + 1)
        })
        return true
      }
      if (item === VIEW && value === NEW) {
        if (session === null) return true
        open(null, false, true)
        return true
      }
      if (item === VIEW && value === DISCONNECT) return disconnect()
      if (item === VIEW) {
        if (typeof value !== 'string') return 'Choose one of this kehikko’s conversations.'
        if (value === session || (value === NOT_CONNECTED && session === null)) return true
        if (!rows.some((one) => one.id === value)) return 'That conversation is no longer connected to this kehikko.'
        open(value)
        return true
      }
      if (item === RESUME) {
        if (typeof value !== 'boolean' || !at || !api.setResume) return 'Say whether conversations cut off by a restart are resumed.'
        const project = at.projectPath
        void api
          .setResume(project, value)
          .then((said) => setResume({ project, on: said.resumeCutOff }))
          .catch(() => {})
        return true
      }
      if (item === TOLD) {
        if (!session || !on || !at || !api.told) return 'There is no conversation of this kehikko’s on screen.'
        showTold(session)
        return true
      }
      if (item === WORKING_ELSEWHERE) {
        /* Another conversation of this place is working (the kit's `page/working-elsewhere`): put on screen the one
           working now, at the press. What was on screen stays until this press. */
        const to = workingPress(worded, session, states)
        if ('why' in to) return to.why
        open(to.open)
        return true
      }
      if (item === MAKE_OWN) {
        if (!session || !on || !at || !api.assign) return 'There is no conversation of this kehikko’s on screen to make its own.'
        if (!confirmReplacement(here?.attached ?? [], session)) return true
        void api.assign(at.projectPath, at.key, session, true, at.kehikkoName, here?.attached).catch((error) => window.alert(String(error))).finally(() => setAgain((n) => n + 1))
        return true
      }
      return 'That is not something here.'
    }
  }

  return (
    <div data-kehikot-page className="text-foreground relative flex h-dvh min-h-0 flex-col">
      {/* The shared cover, whole, only while there is no session to look at.
          Once one has been on screen its last screen stays there when this
          module's server stops, and the words go in the strip below. */}
      {cover && cover !== 'waiting' && !(view || installing) && <Cover state={cover} name={NAME} onRetry={knock} />}

      {toldOpen && toldOpen.session === (view?.session ?? null) && <ToldPanel told={toldOpen.told} error={toldOpen.error} onClose={() => setToldOpen(null)} />}

      {!cover && at && refusal && !view && (trying ? (
        <Cover state="loading" name={NAME} detail={refusal}>
          {TRYING}
        </Cover>
      ) : (
        <Cover state="refused" name={NAME} detail={refusal} onRetry={tryAgain} />
      ))}

      {/* No conversation is connected to this kehikko yet: one slim line above OpenCode — the new one
          started here becomes its own once spoken to, and one started elsewhere is connected by
          typing the command in it. Gone once the record lists one. */}
      {!drawsFooter && farewellHere && farewell && (
        <div className="flex items-center gap-2 border-b px-2 py-1 text-[11px]" role="status" data-disconnected>
          <span className="text-muted-foreground min-w-0 flex-1">{disconnectedLine(farewell.title)}</span>
          <Button size="sm" variant="outline" className="h-6 shrink-0 px-2 text-xs" data-dismiss-disconnected onClick={() => setFarewell(null)}>
            Dismiss
          </Button>
        </div>
      )}
      {unconnected && !(drawsFooter && hostCopies) && <NoConversationBar started={startedHere} />}
      {/* The place's other conversations, besides the one it opens: each with a Delete that asks once (the agent kit's). */}
      {at && here?.attached && here.attached.length > 1 && api.assign && (
        <div role="group" aria-label="Choose the attached conversation" className="flex flex-col gap-2 overflow-auto p-3">
          Several conversations are attached. Choose one to keep. All histories will remain available.
          {here.attached.map((session) => (
            <button type="button" className="border p-2 text-left" key={session} onClick={() => {
              if (!confirmReplacement(here.attached!, session)) return
              void api.assign!(at.projectPath, at.key, session, true, at.kehikkoName, here.attached)
                .catch((error) => window.alert(String(error))).finally(() => setAgain((n) => n + 1))
            }}>
              {here.sessions.find((one) => one.id === session)?.label} {session}
            </button>
          ))}
        </div>
      )}
      {at && here && (here.attached?.length ?? 0) <= 1 && others.length > 0 && (
        <OthersHere
          others={others}
          Button={Button}
          ask={(session, confirm) => api.deleteOther(at.projectPath, at.key, session, confirm).finally(() => confirm && setAgain((n) => n + 1))}
        />
      )}

      {wanting && here && (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-4" data-install={here.program.lacks ? 'update' : 'install'}>
          <div title={here.program.lacks ? (here.program.found ?? '') : here.program.looked.join('\n')}>
            <Cover state="empty" name={NAME}>
              {here.program.lacks
                ? `${here.program.name} at ${here.program.foundAt} is too old for this: it has no ${here.program.lacks}.`
                : `${here.program.name} is not installed — looked in ${here.program.where}.`}
            </Cover>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-3 text-xs"
            title={`Runs, in a terminal here: ${here.program.install.line}`}
            onClick={() => {
              count.current += 1
              setInstalling({ n: count.current, failed: null })
            }}
          >
            {here.program.lacks ? 'Update' : 'Install'}
          </Button>
        </div>
      )}

      {/* A session another process has open: nothing was started, and the two answers are put in
          words where the terminal would be. */}
      {questioning && here && stuck && (
        <div className="min-h-0 flex-1">
          <ElsewhereQuestion
            said={elsewhereSaid(here.program.name, stuckLabel, stuck.there, Date.now())}
            kind={stuck.there?.kind}
            leave={LEAVE}
            copy={COPY}
            onLeave={() => {
              if (at) answers.keep(projectOf(at), stuck.session, answerFor('leave', stuck.there))
              setBlocked((was) => (was ? { ...was, left: true } : was))
              setAgain((n) => n + 1)
            }}
            onCopy={() => copyHere(stuck)}
          />
        </div>
      )}

      {/* "Leave it": nothing was started and nothing is on screen. One quiet line says where the
          conversation is, with two plain actions; the place opens nothing by itself while the same
          process has it. */}
      {leftAlone && here && stuck && (
        <div className="text-muted-foreground flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2 text-xs" data-left-alone>
          <span className="min-w-0">{leftSaid(here.program.name, stuckLabel ? brief(stuckLabel, 60) : '', stuck.there)}</span>
          <button type="button" className="hover:text-foreground underline-offset-2 hover:underline" data-left-action="copy" title={COPY.means} onClick={() => copyHere(stuck)}>
            {COPY_HERE}
          </button>
          <button type="button" className="hover:text-foreground underline-offset-2 hover:underline" data-left-action="new" onClick={() => open(null, false, true)}>
            {NEW_HERE}
          </button>
        </div>
      )}

      {/* The installer, in a terminal of its own: the command on its first
          line, then everything it prints. Reached only by the press above. */}
      {installing && (
        <div className="min-h-0 flex-1" data-installing hidden={Boolean(installing.failed) && !log}>
          <TerminalView
            onDrawn={onDrawn}
            key={installing.n}
            theme={theme}
            target={{ what: 'install' }}
            shown
            covered={covered}
            onStanding={(next) => {
              if (next.at !== 'closed') return
              if (next.code === INSTALLED) {
                /* Found. Carry on to the session for this place, without another press. */
                setInstalling(null)
                setAgain((n) => n + 1)
              } else {
                setInstalling((was) => (was ? { ...was, failed: next.why } : was))
              }
            }}
          />
        </div>
      )}

      {/* Too small for a terminal (protocol 2.58.0): the tile, over everything. The terminal stays
          mounted under it, `hidden`, so it measures nothing and no size is sent while it is a tile. */}
      {tiled && view && (
        <div className="absolute inset-0 z-10" data-tile={view.session ?? 'new'}>
          <AgentTile
            name={NAME}
            icon={ICON}
            title={label}
            item={tileItemOf(doings.filter((one) => view.session !== null && itemSession(one.id) === view.session))}
            size={size}
            onExpand={hosted?.expand ? () => hosted.expand?.().catch(() => undefined) : () => setInPlace(true)}
            expandWord={hosted?.expand ? undefined : 'Show here'}
            onAnswer={(text) => typer.current?.(text) ?? false}
            {...(footState.line ? { onCompact: () => void pressFooter(FOOT.COMPACT), onClear: () => void pressFooter(FOOT.CLEAR) } : {})}
          />
        </div>
      )}

      <div className="flex min-h-0 flex-1" hidden={!terminal || tiled}>
        <div className="relative h-full min-w-0 flex-1">
        {views.map((one) => {
          const shown = terminal && one.n === view?.n
          return (
            /* `hidden` rather than unmounted: the wrapper carries the attribute
               so the view's own holder keeps its size the moment it is shown. */
            <div key={one.n} hidden={!shown} className="h-full w-full" data-view={one.session ?? 'new'} data-place={one.at.key}>
              <TerminalView
                theme={theme}
                target={{
                  what: 'session',
                  projectPath: one.at.projectPath,
                  ...(one.at.projectId ? { projectId: one.at.projectId } : {}),
                  place: {
                    epic: one.at.epic,
                    parts: one.at.parts,
                    kehikko: one.at.kehikko,
                    kehikkoName: one.at.kehikkoName,
                    ...(one.at.kehikkoId === null ? {} : { kehikkoId: one.at.kehikkoId }),
                    ...(Object.keys(one.at.partNames).length ? { partNames: one.at.partNames } : {}),
                    ...(one.at.space ? { space: one.at.space } : {}),
                  },
                  session: one.session,
                  ...(one.copy ? { copy: true } : {}),
                }}
                shown={shown}
                covered={shown ? covered : undefined}
                watched={visible && one.n === view?.n}
                onStanding={(next) => stood(one, next)}
                onSaid={(heard) => said(one, heard)}
                {...(shown ? { commands, typer, finder, onFound, ...(goTo ? { lander: goTo.lander } : {}) } : {})}
                onDrawn={onDrawn}
                background={shown && tiled}
              />
            </div>
          )
        })}
        </div>
      </div>

      {cover && (view || installing) && <Cover strip state={cover} name={NAME} onRetry={knock} />}

      {/* The context meter, and Compact and Clear, for the session on screen: one thin line, once
          the conversation exists. Read by the server from its transcript and its own status line;
          nothing is typed into it but a person's press here. */}
      {!drawsFooter && terminal && view && view.session && !ended && !cover && standingNow?.at === 'live' && (
        <ContextLine
          key={`${view.n}:${view.session}`}
          context={Object.hasOwn(contexts, view.session) ? (contexts[view.session] ?? null) : (here?.sessions.find((one) => one.id === view.session)?.context ?? null)}
          ready={Object.hasOwn(readies, view.n) ? (readies[view.n] ?? null) : 'It is not known yet whether OpenCode is waiting at its prompt.'}
          answer={commanded[view.n] ?? null}
          onCommand={(which) => commands.current?.(which) ?? false}
        />
      )}

      {/* The project's folder was renamed while this session ran. It goes on working there, under the
          old name; restarting it in the new folder is the person's to press, never done by itself. */}
      {!drawsFooter && terminal && view && movedTo && !ended && !cover && (
        <div className="flex items-center justify-between gap-2 border-t px-2 py-1" role="status" data-moved={movedTo}>
          <span className="text-muted-foreground min-w-0 text-[11px]">
            This folder was renamed to {movedTo}. OpenCode still uses the old path; restart in the new folder when it's idle.
            {notMoved ? ` ${notMoved}` : ''}
          </span>
          <span className="flex shrink-0 gap-1">
            <Button
              size="sm"
              variant="outline"
              className="h-6 px-2 text-xs"
              disabled={working || !view.session || !api.restart}
              title={working ? 'It is working. Restart it when it is idle.' : 'Ends this session and resumes it in the new folder'}
              onClick={restartHere}
            >
              Restart in the new folder
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={() => {
                const was = moves[view.n]
                if (was) setDismissed((all) => ({ ...all, [view.n]: was }))
              }}
            >
              Dismiss
            </Button>
          </span>
        </div>
      )}

      {/* The kehikko's modules changed while this session ran: its tools are the old ones until it restarts. */}
      {!drawsFooter && terminal && view && doorsLine && !ended && !cover && (
        <div className="flex items-center justify-between gap-2 border-t px-2 py-1" role="status" data-doors>
          <span className="text-muted-foreground min-w-0 text-[11px]">
            {doorsLine.added.length ? `Restart to load ${doorsLine.added.join(', ')}’s tools.` : ''}
            {doorsLine.removed.length ? ` ${doorsLine.removed.join(', ')} left this kehikko; its tools stay until a restart.` : ''}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-6 shrink-0 px-2 text-xs"
            disabled={working}
            title={working ? 'It is working. Restart it when it is idle.' : 'Ends this session and resumes it with the doors of this kehikko now'}
            onClick={restartForDoors}
          >
            Restart
          </Button>
        </div>
      )}

      {/* The person changed the project's other folders while this session ran: it has the old ones until it restarts. */}
      {!drawsFooter && terminal && view && foldersLine && !ended && !cover && (
        <div className="flex items-center justify-between gap-2 border-t px-2 py-1" role="status" data-folders>
          <span className="text-muted-foreground min-w-0 text-[11px]">The folders sessions may work in changed. That applies when the session restarts.</span>
          <Button
            size="sm"
            variant="outline"
            className="h-6 shrink-0 px-2 text-xs"
            disabled={working}
            title={working ? 'It is working. Restart it when it is idle.' : 'Ends this session and resumes it with the folders set now'}
            onClick={restartForFolders}
          >
            Restart
          </Button>
        </div>
      )}

      {!drawsFooter && terminal && ended && !cover && view && (
        <div className="flex items-center justify-between gap-2 border-t px-2 py-1" data-ended>
          <span className="text-muted-foreground truncate text-[11px]">{ended.why}</span>
          <span className="flex shrink-0 gap-1">
            <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => open(view.session)}>
              Resume
            </Button>
          </span>
        </div>
      )}

      {!drawsFooter && installing?.failed && !cover && here && (
        <div className="flex items-center justify-between gap-2 border-t px-2 py-1" data-install-failed>
          <span className="text-muted-foreground min-w-0 text-[11px]" data-install-why>
            {installing.failed}
          </span>
          <Button size="sm" variant="ghost" className="h-6 shrink-0 px-2 text-xs" onClick={() => setLog((on) => !on)}>
            {log ? 'Hide the log' : 'See the log'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-6 shrink-0 px-2 text-xs"
            onClick={() => {
              setInstalling(null)
              setLog(false)
              setAgain((n) => n + 1)
            }}
          >
            Try again
          </Button>
        </div>
      )}
    </div>
  )
}
