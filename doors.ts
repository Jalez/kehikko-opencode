import { saidVars } from './posting.ts'
import { deleteExtra } from 'kehikot-agent-kit/serve/delete-extra'
import { HELD_PATH, PLACE_FACTS_PARAM, PROJECT_ID } from 'kehikot-module-protocol'
import { deliveryReply, hostVouches, refuseTicket, sameTicket, settingsDoor, type Reply, type Stream } from 'kehikot-module-protocol/serve'
import { SETTINGS, SETTINGS_FILE, settingIssue } from './settings.ts'
import { waitingOf, TICKET, theRuns } from './live.ts'
import { DELIVER_PATH, ID, VERSION } from './manifest.ts'
import { isKehikkoKey, readPlaceKey } from './place.ts'
import { PROGRAM } from './program.ts'
import { PLACE_TOKEN, WHERE, assign, detach, projectRoot, readSettings, rekey, writeSettings } from './record.ts'
import { here } from './here.ts'
import { skillAt } from './skills.ts'
import { usageOf } from './meter.ts'
import { hostCheck, ok, bad } from './doorProtocol.ts'
import { mcp, type Rpc } from './sessionTools.ts'
import { FOLDERED, listing } from './sessionListing.ts'
import { deletePort } from './sessionDeletion.ts'
export { type Row, type Listing, contextSaid, runOf, ordered, listing, lookedIn } from './sessionListing.ts'
export { MANIFEST, servingAt, ours, MOST_READ, hostCheck, HOST_DOOR, BUILD } from './doorProtocol.ts'
export { deletePort } from './sessionDeletion.ts'

/**
 * The HTTP doors, as one function: `answer` takes a request and returns a
 * status and a body, or `null` for "not ours, let Vite have it". `doors()` in
 * vite.config.ts is the only thing that touches a socket, which is what lets
 * the tests call this directly.
 *
 * Almost everything this module does happens on the socket in `live.ts`.
 * What is here is what the page needs to know BEFORE it opens one — which
 * sessions this place has, whether the program is installed — and the two
 * things a person can do to a session that are not typing into it.
 *
 * ## Reads carry the ticket too
 *
 * `GET /api/place` says what somebody has been working on: the first line of
 * each session's first prompt, and when. Terminal deleted the one door it had
 * like that (`/api/chats`) and was right to. This one is needed — it is the
 * list the person chooses from — so it is fenced the way a write is: the
 * ticket this process printed into its own page. The MCP door says the same
 * things to an agent without one, because an agent has no page to have been
 * handed a ticket by; what fences that is what fences every module's MCP
 * door, the loopback bind and the absence of any CORS header.
 *
 * ## Nothing here starts anything
 *
 * A session is started by the socket's first frame, from the page, and the
 * installer by a press in the page. No door below runs a program, and the MCP
 * door has one tool, which reads.
 *
 * ## One door is not the page's
 *
 * `POST /api/state` is where a session's own program says what it is doing
 * (see "Told, not read" in live.ts). It carries no page ticket and is not
 * asked for one: what it must carry is the secret of the one session it
 * speaks for, in the same header. It answers 204 to a report it took and 403
 * to everything else — a wrong secret, no secret, a session that is not
 * running — in one sentence that does not say which. It reads no body, and
 * nothing in a report is stored or shown.
 */

export { TICKET }

/**
 * This project's settings at the module's door, for the host (protocol 2.15.0): `settings.get` and
 * `settings.set` at `/api/kehikot/settings`, over the same `.kehikot/opencode/settings.json` the
 * page's toggle writes. A program's door like `/api/kehikot/place`, for a project the host holds.
 * "Resume conversations cut off by a restart" is the person's: a change is taken only with the
 * page's ticket or a pass the host vouches for, asked of the origins the host started this module
 * with (`KEHIKOT_ORIGINS`), never of an address a request names.
 */
const settings = settingsDoor({
  module: ID,
  fields: SETTINGS,
  ticket: TICKET,
  vouch: (pass, about) => hostVouches(pass, about, { env: process.env }),
  read: async (project) => {
    const root = projectRoot(project)
    if (!root.ok) return { values: {}, problem: root.error }
    if (!(await hostCheck.has(root.value))) return { values: {}, problem: `${root.value} is not a project open in Kehikot.` }
    return { values: { ...readSettings(root.value) }, file: SETTINGS_FILE }
  },
  write: async (project, key, value) => {
    const root = projectRoot(project)
    if (!root.ok) return root.error
    if (!(await hostCheck.has(root.value))) return `${root.value} is not a project open in Kehikot.`
    const issue = settingIssue(key, value)
    if (issue) return issue
    const written = writeSettings(root.value, { ...readSettings(root.value), [key]: value })
    if (written.ok) theRuns().settingsSaved(root.value)
    return written.ok ? null : written.error
  },
})

/* ------------------------------------------------------------------ *
 * The doors.
 * ------------------------------------------------------------------ */

export async function answer(
  method: string,
  path: string,
  query: URLSearchParams,
  body: Record<string, unknown> | null,
  ticket: string | null,
): Promise<Reply | null> {
  if (path === '/healthz') return ok({ ok: true, id: ID, version: VERSION, where: WHERE })

  if (path === '/mcp') {
    if (method !== 'POST') return bad('the MCP door takes POST', 405)
    if (!body || typeof body.method !== 'string') {
      return { status: 400, body: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'not a request' } } }
    }
    return mcp(body as Rpc, query.get('kehikot-place'))
  }

  /* The skills this module offers (protocol 2.5.0): each one's SKILL.md, as text. Public: it is
     what a host shows a person before they install it, and holds nothing of anybody's. */
  const skill = skillAt(path)
  if (skill) {
    if (method !== 'GET') return bad('this door takes GET', 405)
    return { status: 200, body: null, raw: { bytes: skill.text, type: 'text/markdown; charset=utf-8' } }
  }

  if (!path.startsWith('/api/')) return null

  /* Settings, for the host (protocol 2.15.0): before the page's ticket rule, which it keeps itself. */
  const said = await settings(method, path, query, body, ticket)
  if (said) return said

  /* A session's program saying what it is doing. Before the page's ticket is
     asked for, because it does not have one: see "One door is not the page's". */
  if (path === '/api/state') {
    if (method !== 'POST') return bad('this door takes POST', 405)
    /* `thread` is the conversation OpenCode says the plugin heard: a session id, or nothing. */
    const thread = query.get('thread') ?? ''
    /* A subagent's session, agent and task, on SubagentStart and SubagentStop only (research.ts): checked again in `heard`. */
    const agent = query.get('agent')
    const took = theRuns().heard(
      query.get('session') ?? '',
      ticket,
      query.get('event') ?? '',
      PROGRAM.isId(thread) ? thread : null,
      agent ? { id: agent.slice(0, 64), type: query.get('type')?.slice(0, 64) ?? null, task: query.get('task')?.slice(0, 300) ?? null } : null,
      query.get('event') === 'Usage' ? usageOf(query) : null,
      /* What it waits for, on PermissionRequest and AskUser only: a few words each (`waitingOf`). */
      waitingOf(query.get('event') ?? '', query),
    )
    return took ? { status: 204, body: null } : bad('that is not a running session’s own report', 403)
  }

  /* What a restart would end now (protocol 2.195.0): the host asks before it puts an update in, and does when none is busy. */
  if (path === HELD_PATH && method === 'GET') return ok({ ...theRuns().restartEnds() })

  /* What this module's record says about a place token (protocol 2.4.0): asked by the host, for
     a Kehikot door a session called with it. A program's door, like `/api/state`: the token is a
     pointer to a record, and grants nothing. With `facts=1`, what is known of the conversation
     beside its place (protocol 2.114.0), for the project's notice board. */
  if (path === '/api/kehikot/place' && method === 'GET') {
    const token = query.get('kehikot-place') ?? ''
    if (!PLACE_TOKEN.test(token)) return ok({ ok: true, place: null })
    return ok(await theRuns().recordedPlace(token, query.get('project'), query.get(PLACE_FACTS_PARAM) === '1'))
  }

  /* `agent.delivery` (protocol 2.96.0): the host knocks after it keeps a message in a project, and the
     module delivers to the conversations it runs there that have messages waiting (`messageDelivery`).
     The knock grants nothing: what a session may read is the host's to say when this module asks. */
  if (path === DELIVER_PATH)
    return deliveryReply(method, body, async (project, knock) => {
      /* A session in a turn asks at its next tool call (#558); one at its prompt is typed to, as before. */
      const root = projectRoot(project)
      theRuns().between.knocked(root.ok ? root.value : project)
      /* Only the sessions the knock names are asked about (protocol 2.162.0); none named, every one. */
      return (await theRuns().delivery?.tick(knock.sessions)) ?? 0
    })

  /* `/kehikot-here`, typed by a person in an OpenCode conversation (see here.ts): the session's
     plugin posts the conversation's own id, with its run's secret. Without that secret the id is
     a claim, believed only for a conversation an OpenCode process was started on in a project the
     host holds. The answer is plain text, which the skill repeats word for word. */
  if (path === '/api/here') {
    if (method !== 'POST') return bad('this door takes POST', 405)
    const runs = theRuns()
    const session = (query.get('session') ?? '').slice(0, 64)
    const said = await here(session, query.get('say') ?? '', {
      program: FOLDERED,
      vouched: runs.vouch(session, ticket),
      showingIn: (project) => runs.showingIn(project),
      knownProjects: () => runs.knownProjects(),
      hostHas: (folder) => hostCheck.says(folder),
      told: (project, assigned) => runs.told(project, assigned),
    })
    return { status: 200, body: null, raw: { bytes: `${said}\n`, type: 'text/plain; charset=utf-8' } }
  }

  /* A session's own plugin (see context.ts): at its start and at each prompt,
     what it is to be told of its place and the modules on its kehikko — and the filing of it under
     the place it was started at. A program's door like `/api/state`: what it must carry is the
     session's place token, which this module wrote into that session's own plugin. The answer is
     what OpenCode reads from a hook, or nothing (204). */
  if (path === '/api/context') {
    if (method !== 'POST') return bad('this door takes POST', 405)
    const said = await theRuns().context(query.get('event') ?? '', (query.get('session') ?? '').slice(0, 68), ticket, typeof body?.prompt === 'string' ? body.prompt : undefined)
    return said ? { status: 200, body: null, raw: { bytes: JSON.stringify(said), type: 'application/json' } } : { status: 204, body: null }
  }

  /* The plugin's `tool.execute.before` for a guarded tool (protocol 2.61.0; every tool the protocol's
     table holds since 2.80.0, see `guard` in context.ts): before each such call of the session or its
     subagents, whether a module placed on its kehikko guards it. Carries the session's place token
     like `/api/context`; the body is `{ tool, args, cwd }` with only the args the protocol reads (the
     command, the file path, the patch), or an older plugin's `{ command }`, and none of it is kept.
     The answer is the command to run instead or the refusal, or nothing (204): the call runs as
     written. */
  if (path === '/api/guard') {
    if (method !== 'POST') return bad('this door takes POST', 405)
    const said = await theRuns().guard((query.get('session') ?? '').slice(0, 64), ticket, body, query.get('direct') === '1', { sure: query.get('posts') === '1', vars: saidVars(query) })
    /* The session's guards cannot be known yet (Kehikot is restarting): the plugin asks again rather than let the command through unguarded. */
    if (said === 'unknown') return { status: 503, body: { ok: false, error: 'Kehikot is not answering yet; ask again in a moment.' } }
    return said ? { status: 200, body: null, raw: { bytes: JSON.stringify(said), type: 'application/json' } } : { status: 204, body: null }
  }

  /* Every other door under /api, the read included: see "Reads carry the ticket too". */
  const refused = refuseTicket(ticket, TICKET)
  if (refused) return refused

  /* A task's conversation on its own (`agent.tasks`' view, `/app?session=<id>`): where it runs, so the
     page can show it without a host's greeting. Only one this process runs. */
  if (path === '/api/tasks/view' && method === 'GET') {
    const id = (query.get('session') ?? '').slice(0, 64)
    if (!PROGRAM.isId(id)) return bad('that is not a session id')
    return ok({ ok: true, view: theRuns().taskView(id, query.get('projectPath') || null) })
  }

  if (path === '/api/place' && method === 'GET') {
    const id = query.get('projectId') ?? ''
    const said = await listing(query.get('projectPath') ?? '', query.get('key') ?? '', undefined, undefined, PROJECT_ID.test(id) ? id : null)
    return said.ok ? ok(said) : bad(said.error)
  }

  /* Bring the entries an older release filed under this kehikko's row number
     across to its key (see `rekey` in record.ts). A write, so a POST: the read
     above never moves anything. */
  if (path === '/api/rekey' && method === 'POST') {
    const said = (typeof body?.kehikko === 'object' && body.kehikko !== null ? body.kehikko : {}) as { key?: unknown; name?: unknown; id?: unknown }
    if (!isKehikkoKey(said.key)) return bad('that is not a kehikko’s key')
    const written = rekey(typeof body?.projectPath === 'string' ? body.projectPath : null, {
      key: said.key,
      name: typeof said.name === 'string' ? said.name.slice(0, 120) : '',
      id: typeof said.id === 'number' && Number.isSafeInteger(said.id) ? said.id : undefined,
    })
    return written.ok ? ok({ ok: true, moved: written.value.moved }) : bad(written.error)
  }

  /* "What this conversation was told" (context.ts): the last notes a conversation of this project was
     given by its hooks, and what was added at prompts since, as plain text for the page to show. A
     person's read, through the page's ticket; no MCP tool reads it. */
  if (path === '/api/told' && method === 'GET') {
    const said = theRuns().toldFor(query.get('projectPath'), (query.get('session') ?? '').slice(0, 64))
    return ok({ ok: true, told: said })
  }

  /* This project's settings for this module: "Resume conversations cut off by a restart". A
     person's, through the page's ticket; no MCP tool reads or changes them. */
  if (path === '/api/settings' && method === 'GET') {
    const root = projectRoot(query.get('projectPath'))
    if (!root.ok) return bad(root.error)
    return ok({ ok: true, settings: readSettings(root.value) })
  }
  if (path === '/api/settings' && method === 'POST') {
    const project = typeof body?.projectPath === 'string' ? body.projectPath : null
    const change = Object.entries(body ?? {}).filter(([key]) => key !== 'projectPath')
    if (!change.length) return bad('say which setting changes: resumeCutOff, model, agent or approvals')
    for (const [key, value] of change) {
      const issue = settingIssue(key, value)
      if (issue) return bad(issue)
    }
    const written = writeSettings(project, { ...readSettings(project), ...Object.fromEntries(change) })
    const root = projectRoot(project)
    if (written.ok && root.ok) theRuns().settingsSaved(root.value)
    return written.ok ? ok({ ok: true, settings: written.value }) : bad(written.error)
  }

  /* End a running session, because a person chose that one. Never asked OF a
     person: nothing is refused for want of one being ended (see live.ts). */
  if (path === '/api/end' && method === 'POST') {
    const id = typeof body?.session === 'string' ? body.session : ''
    if (!PROGRAM.isId(id)) return bad('that is not a session id')
    return ok({ ok: true, ended: theRuns().end(id) })
  }

  /* Resume a running session in its project's new folder, because a person pressed that: the
     folder was renamed while it ran. Refused while it is working (see `restartIn` in live.ts). */
  if (path === '/api/restart' && method === 'POST') {
    const id = typeof body?.session === 'string' ? body.session : ''
    if (!PROGRAM.isId(id)) return bad('that is not a session id')
    const done = theRuns().restartIn(id, body?.why === 'doors' ? 'doors' : body?.why === 'folders' ? 'folders' : 'moved')
    return done === true ? ok({ ok: true }) : bad(done, 409)
  }

  /* A person's say about where a conversation belongs: "Make this the kehikko's own" for the one on
     screen (`own`). `/kehikot-here` assigns through its own door below. */
  if (path === '/api/assign' && method === 'POST') {
    const id = typeof body?.session === 'string' ? body.session : ''
    const key = typeof body?.key === 'string' ? body.key : ''
    const place = readPlaceKey(key)
    if (!PROGRAM.isId(id)) return bad('that is not a session id')
    if (!place) return bad('that is not a place')
    const names = (typeof body?.names === 'object' && body.names !== null ? body.names : {}) as { kehikko?: unknown }
    const written = assign(typeof body?.projectPath === 'string' ? body.projectPath : null, { ...place, ...(typeof names.kehikko === 'string' ? { kehikkoName: names.kehikko.slice(0, 120) } : {}) }, id, { own: body?.own === true, ...(Array.isArray(body?.replace) ? { replace: body.replace } : {}) })
    if (written.ok) theRuns().recorded()
    return written.ok ? ok({ ok: true }) : bad(written.error)
  }

  /* What this page has on screen: its project, its place, and whether its kehikko has an OpenCode
     container — what `/kehikot-here` assigns to. Said by the page on every change and as its feed
     opens; kept only while that feed is open. */
  if (path === '/api/showing' && method === 'POST') {
    const page = typeof body?.page === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.page) ? body.page : null
    if (!page) return bad('that is not a page')
    const key = typeof body?.key === 'string' ? body.key : ''
    const place = readPlaceKey(key)
    const root = place ? projectRoot(typeof body?.projectPath === 'string' ? body.projectPath : null) : null
    if (!place || !root?.ok) {
      theRuns().show(page, null)
      return ok({ ok: true, showing: false })
    }
    const names = Array.isArray(body?.partNames) ? body.partNames.slice(0, place.parts.length).map((one) => (typeof one === 'string' ? one.slice(0, 120) : '')) : []
    const kept = theRuns().show(page, {
      projectPath: root.value,
      key,
      place: {
        ...place,
        ...(typeof body?.kehikkoName === 'string' ? { kehikkoName: body.kehikkoName.slice(0, 120) } : {}),
        ...(names.length === place.parts.length && names.every(Boolean) ? { partNames: names } : {}),
      },
      onScreen: body?.onScreen === true,
    })
    /* Not kept when the page's feed is not open: it says it again as the feed opens. */
    return ok({ ok: true, showing: kept })
  }

  /* Which doors a running session would be given now that it was not: the line offering a restart. */
  if (path === '/api/doors' && method === 'GET') {
    const id = query.get('session') ?? ''
    if (!PROGRAM.isId(id)) return bad('that is not a session id')
    return ok({ ok: true, changed: await theRuns().doorsChanged(id) })
  }

  /* Take a session off a place. The session is kept, and so is its transcript:
     it goes back among the ones that can be attached. */
  if (path === '/api/detach' && method === 'POST') {
    const id = typeof body?.session === 'string' ? body.session : ''
    const key = typeof body?.key === 'string' ? body.key : ''
    if (!PROGRAM.isId(id)) return bad('that is not a session id')
    const written = detach(typeof body?.projectPath === 'string' ? body.projectPath : null, key, id)
    return written.ok ? ok({ ok: true }) : bad(written.error)
  }

  /* Delete one of a place's other conversations (the agent kit's `deleteExtra`): asked once, then done. */
  if (path === '/api/delete-other' && method === 'POST') {
    const id = typeof body?.session === 'string' ? body.session : ''
    const key = typeof body?.key === 'string' ? body.key : ''
    if (!PROGRAM.isId(id)) return bad('that is not a session id')
    if (!readPlaceKey(key)) return bad('that is not a place this module wrote')
    const root = projectRoot(typeof body?.projectPath === 'string' ? body.projectPath : null)
    if (!root.ok) return bad(root.error)
    const answer = await deleteExtra(deletePort(), { projectPath: root.value, key, session: id, confirm: body?.confirm === true })
    if (answer.outcome === 'deleted') theRuns().told(root.value)
    return ok({ ok: true, ...answer })
  }

  return bad('not here', 404)
}

/**
 * `GET /api/feed`: what changes while a page is open, as server-sent events.
 *
 * Every change of a running session's state (an unnamed event), and — for a
 * page that says a host is framing it — the notices raised for a person who
 * is not looking (`notice`), which only a framed page can pass on, and the whole
 * activity list (`activity`: on arrival and on every change) that the page hands to
 * the host as `activity.set`. The page
 * opens it instead of asking on a clock.
 *
 * Ticketed like the read it sits beside, since a notice carries a session's
 * label. An `EventSource` cannot send a header, so the ticket is in the
 * query; the address is this module's own origin and is asked by its own
 * page, and nothing logs it.
 */
export const stream: Stream = (method, path, query, emit, ticket) => {
  if (path !== '/api/feed') return null
  if (method !== 'GET') return { reply: bad('this door takes GET', 405) }
  if (!sameTicket(ticket ?? query.get('ticket'), TICKET)) return { reply: refuseTicket(null, TICKET)! }
  /* The project the page is framed in: its activity list is that project's sessions only. */
  const asked = query.get('project')
  const project = asked ? projectRoot(asked) : null
  const page = query.get('page')
  /* What the page says it shows is kept while this stream is open: the page says it on every change
     and again whenever this stream (re)opens, and never on a clock. */
  const fed = page ? theRuns().feeds(page) : null
  const stop = theRuns().subscribe({
    notices: query.get('notices') === '1',
    project: project?.ok ? project.value : null,
    state: (stated) => emit(stated),
    notice: (notice) => emit(notice, 'notice'),
    activity: (items) => emit({ items }, 'activity'),
    sessions: (project, assigned) => emit({ project, ...(assigned ?? {}) }, 'sessions'),
    context: (said) => emit(said, 'context'),
  })
  /* A page that stops following has nothing on screen any more, as far as `/kehikot-here` knows. */
  const close = () => {
    stop()
    fed?.()
  }
  return { close }
}
