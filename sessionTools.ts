import { waitingWords } from 'kehikot-agent-kit/serve/needs-you'
import { doorContext, doorSpace, epicPartsOf, readTellFinished, tellFinishedTool } from 'kehikot-module-protocol'
import { answerMessageTool, callToken, messageToolsFor, hostPlace, type Reply } from 'kehikot-module-protocol/serve'
import { sameProject, theRuns } from './live.ts'
import { ADOPT, ID, VERSION } from './manifest.ts'
import { kehikkoOf, placeKey, readPlaceKey, type Place } from './place.ts'
import { PROGRAM } from './program.ts'
import { WHERE, isDetached, projectRoot, readPlaces, recordedIds, sessionsAt } from './record.ts'
import { FOLDERED, runOf, besides, DOING, contextSaid, ordered } from './sessionListing.ts'
import { ok, MANIFEST } from './doorProtocol.ts'

/* ------------------------------------------------------------------ *
 * The MCP door, for agents. One tool, and it reads.
 * ------------------------------------------------------------------ */

function tools() {
  return [
    {
      name: 'sessions',
      description:
        `The ${PROGRAM.name} sessions a person keeps in a project, by place. A place is a space (or, in older words, an epic and the set of parts picked `
        + 'out of it) and a kehikko; each lists its sessions with the first line of their first prompt, when each was '
        + 'last active, whether it is running now, and `missing: true` when OpenCode has no record of it on this '
        + 'computer (sessions stay on the computer they ran on). A running session that has said so also has `state` — '
        + '`working` (a turn is under way), `needs-you` (it has stopped at a question only its person can answer) or '
        + '`finished` (its turn is over and it is at its prompt) — and `since`. No `state` means it has not said, not that '
        + 'it is idle. `runningElsewhere` is on a session an OpenCode process this module did not start holds open (a '
        + 'terminal, an editor, the OpenCode app): its person is asked before it is opened here. '
        + '`context`, once the session has answered since it was opened here, is how full its context window is: `tokens` of `window` and '
        + '`percent`, as OpenCode itself counts them; about where OpenCode compacts it by itself and `compactsSoon` near '
        + 'there; the model; what it cost, as OpenCode priced it; and how often it was `compacted`. '
        + `Read from ${WHERE}. Give the absolute project directory as `
        + 'project, and a `space` (its top-level space’s id, or a path of ids) to see only that space’s places; `epic` is the older name for it, still accepted. Give `place` — the space and '
        + 'the kehikko — to be told in words what opening the module there will do: a place with sessions opens one at '
        + 'once (the one last open there, else its own, else the most recently active); a place with none starts a new '
        + 'one — at any container size, behind its tile too — which is filed under that place as its own by itself once '
        + 'its person first says something in it, with no /kehikot-here. /kehikot-here is only for a conversation started '
        + 'outside this module (a terminal, a background job). Nothing is offered from the rest of the project. Reads only: nothing here starts, ends, attaches '
        + 'or types into a session.',
      inputSchema: {
        type: 'object',
        properties: {
          project: { type: 'string', description: 'The absolute directory of the project.' },
          space: { type: 'string', description: 'A space’s id, or its path of ids (`auth/login`), to list only the places under its top-level space.' },
          epic: { type: 'string', description: 'The older name for the top-level space: an epic’s slug, to list only its places. `space` is read first.' },
          place: {
            type: 'object',
            description: 'One place, to be told what it holds and what opening the module there does.',
            properties: {
              space: { type: 'array', items: { type: 'string' }, description: 'The space as a path of ids, top-level first (`["auth", "login"]`). Read before `epic` and `parts`; a space deeper than two steps is its second step here.' },
              epic: { type: ['string', 'null'], description: 'The older name for the top-level space’s id, or null when none is open.' },
              parts: { type: 'array', items: { type: 'string' }, description: 'The older name for the picked sub-spaces’ ids. Empty, or left out, is the whole space.' },
              kehikko: { type: ['string', 'number', 'null'], description: 'The kehikko’s key (a string), or — for a host that has no keys — its row number.' },
            },
          },
        },
        required: ['project'],
      },
      annotations: { title: 'Sessions by place', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    /* How the turn ends (protocol 2.55.0): done, a decision for the person, or research. The protocol's words, the same on every agent door. */
    tellFinishedTool(),
  ]
}

/**
 * `tell_finished`: the session's agent (or one of its subagents) says how its turn ends (protocol
 * 2.55.0, `readTellFinished`): `done`, `needs-decision` with the one question for the person, or
 * `research-complete`. Known by the place token on this door's URL, which only the conversation's
 * own doors carry: nothing here can tag another conversation. A key neither a run nor a record here holds
 * is asked of the host, which keeps knowing a conversation through this module's restarts (`tellVouched`).
 */
async function tellFinished(args: Record<string, unknown>, urlToken: string | null): Promise<string> {
  const read = readTellFinished(args)
  if (!read.ok) throw new Error(read.error)
  /* The door's token, else the conversation's key given as `placeToken` (protocol 2.99.0): an adopted conversation's door carries none. */
  const token = callToken(urlToken, args)
  const runs = theRuns()
  const { kind, label, choices } = read.told
  const here = token ? (runs.tellFinished(token, kind, label, choices) ?? runs.tellAdopted(token, kind, label, choices)) : null
  const place = token && here === null ? await hostPlace(token) : null
  const said = here ?? (token && place ? runs.tellVouched(token, kind, label, place, choices) : null)
  if (said === null) {
    const other = place?.address !== undefined && place.address.module !== ID
    runs.toldNothing(token, !place ? 'no' : other ? 'another module’s' : 'this module’s')
    throw new Error(
      !token
        ? 'No key of a conversation came with this call, so Kehikot’s OpenCode module cannot tell which one it is. Nothing was told.'
        : other
          ? 'This conversation is another Kehikot module’s: call tell_finished on that module’s own server. Nothing was told.'
          : 'Kehikot’s OpenCode module could not find this conversation’s record. Nothing was told; say how the work ended in your reply.',
    )
  }
  return said
}

/** A place an agent named, or the sentence saying why it is not one. */
function placeAsked(raw: unknown): Place | string {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'place must be an object: { space, kehikko } (or, in the older words, { epic, parts, kehikko }).'
  const said = raw as { epic?: unknown; parts?: unknown; kehikko?: unknown; space?: unknown }
  /* A `space` (a path of ids) is the epic and parts it stands for; the older words are read when it is not given. */
  const space = Array.isArray(said.space) && said.space.length && said.space.every((one) => typeof one === 'string') ? epicPartsOf(said.space as string[]) : null
  if (said.space !== undefined && space === null) return 'place.space must be a path of space ids, top-level first.'
  const parts = space ? space.parts : (said.parts ?? [])
  if (!Array.isArray(parts) || parts.some((one) => typeof one !== 'string')) return 'place.parts must be a list of sub-space ids.'
  const kehikko = said.kehikko ?? null
  if (kehikko !== null && typeof kehikko !== 'string' && typeof kehikko !== 'number') return 'place.kehikko must be the kehikko’s key, or its row number.'
  const epic = space ? space.epic : (said.epic ?? null)
  if (epic !== null && typeof epic !== 'string') return 'place.epic must be a top-level space’s id, or null.'
  const which = kehikko === null ? null : kehikkoOf(typeof kehikko === 'string' ? { key: kehikko } : { id: kehikko })
  if (kehikko !== null && which === null) return 'place.kehikko is not a kehikko’s key or row number.'
  const place: Place = { epic, parts: parts as string[], kehikko: which }
  /* Round-tripped: an epic or a part that is not a slug does not name a place this module could have written. */
  return readPlaceKey(placeKey(place)) ? place : 'That is not a place: a space is named by the ids of its steps.'
}

async function sessionSnapshot(args: Record<string, unknown>) {
  /* `project` and `space` (or its older name `epic`), or `projectPath`, the name this door used before the protocol agreed one. */
  const asked = doorSpace(args)
  const named = doorContext(asked && 'ids' in asked ? { ...args, epic: asked.ids[0] } : asked && 'id' in asked ? { ...args, epic: asked.id } : args)
  const root = projectRoot(named.project)
  if (!root.ok) throw new Error(root.error)
  const read = readPlaces(root.value)
  if (!read.ok) throw new Error(read.error)
  const epic = named.epic
  const recorded = await FOLDERED.sessions(root.value, recordedIds(read.value))
  const held = new Map(recorded.map((one) => [one.id, one]))
  const runs = theRuns()
  const live = runs.sessions()
  const running = await runs.running()
  /* Each listed session's context, as its plugin reported it and its record prices it. */
  const ids = [...new Set([...recordedIds(read.value), ...recorded.map((one) => one.id), ...live.map((run) => run.settled ?? run.id)])].slice(0, 300)
  const contexts = new Map(await Promise.all(ids.map(async (id) => [id, await runs.contextOf(root.value, id).catch(() => null)] as const)))
  return { root, read, epic, recorded, held, runs, live, running, contexts }
}

async function call(name: string, args: Record<string, unknown>): Promise<string> {
  if (name !== 'sessions') throw new Error(`no tool "${name.slice(0, 60)}" here`)
  const { root, read, epic, recorded, held, runs, live, running, contexts } = await sessionSnapshot(args)
  const session = (id: string) => {
    const kept = Object.hasOwn(read.value.sessions, id) ? read.value.sessions[id] : undefined
    const at = held.get(id)?.lastActive
    const run = runOf(live, id)
    const { elsewhere } = besides(id, run, running, runs)
    return {
      id,
      firstPrompt: held.get(id)?.label || kept?.label || '',
      lastActive: at ? new Date(at).toISOString() : (kept?.lastActive ?? null),
      running: Boolean(run),
      ...(run?.state ? { state: run.state, doing: run.state === 'needs-you' ? `waiting for its person: ${waitingWords(run.waiting)}` : DOING[run.state], since: new Date(run.stateSince).toISOString() } : {}),
      ...(elsewhere ? { runningElsewhere: { kind: elsewhere.called || elsewhere.kind, since: elsewhere.since ? new Date(elsewhere.since).toISOString() : null, pid: elsewhere.pid, cwd: elsewhere.cwd } } : {}),
      ...(held.has(id) || run ? {} : { missing: true }),
      ...(contexts.get(id) ? { context: contextSaid(contexts.get(id)!) } : {}),
    }
  }
  /* The project's sessions that are not one place's, as that place would offer them. */
  const offered = (here: readonly string[], key: string) =>
    ordered(recorded, here, key, read.value).map(({ one, near }) => ({ ...session(one.id), ...(near.length ? { sameSpaceAt: near, sameEpicAt: near } : {}) }))
  const unasked = running.known
    ? ''
    : ` (${PROGRAM.name} ${running.why === 'too-old' ? 'here is too old to say' : 'could not be asked'} what is running elsewhere, so no session below says \`runningElsewhere\` — which is not the same as none being so.)`

  if (args.place !== undefined) {
    const place = placeAsked(args.place)
    if (typeof place === 'string') throw new Error(place)
    const key = placeKey(place)
    const all = sessionsAt(read.value, key)
    for (const run of live) {
      const id = run.settled ?? run.id
      if (sameProject(run, root.value) && run.key === key && !all.includes(id) && !isDetached(read.value, id)) all.push(id)
    }
    const here = all.map(session)
    const openable = here.filter((one) => !('missing' in one))
    const kept = here.length > openable.length ? ` It also lists ${here.length - openable.length} that ${PROGRAM.name} has no record of on this computer, which cannot be opened here.` : ''
    if (openable.length > 1) return `This place (${key}) has ${openable.length} sessions. Opening the module here opens one at once — the one last open there, else its own, else the most recently active — and its View menu lists the others.${kept}${unasked}\n${JSON.stringify(here, null, 2)}`
    if (openable.length === 1) {
      const one = openable[0]!
      const how = one.running
        ? 'which this module is already running'
        : one.runningElsewhere?.kind === 'background'
          ? 'which is running in the background: it is attached to, and no second process is started'
          : one.runningElsewhere
            ? 'which is open in another process that cannot be attached to: its person is asked whether to open a copy anyway or leave it, and nothing is started until they answer'
            : 'which is resumed'
      return `This place (${key}) has one session, and opening the module here opens it at once — ${how}.${kept}${unasked}\n${JSON.stringify(here, null, 2)}`
    }
    return (
      `This place (${key}) has no conversation connected. Opening the module here — at any size, behind its tile too — starts a new ${PROGRAM.name} conversation in the project’s folder, `
      + 'which is filed under this place as its own by itself once its person first says something in it: nobody types /kehikot-here for it. '
      + `/kehikot-here is for a conversation started outside this module, to connect that one instead. Nothing is offered from the project’s other sessions.${kept}`
    )
  }

  const places = Object.entries(read.value.places)
    .filter(([, place]) => epic === null || place.epic === epic)
    .map(([key, place]) => ({
      place: key,
      epic: place.epic,
      parts: place.parts,
      kehikko: place.kehikko,
      sessions: place.sessions.map(session),
    }))
  if (!places.length) {
    const said = epic ? `No session is recorded for the space "${epic}" in that project.` : 'No session is recorded for that project yet.'
    const loose = offered([], placeKey({ epic, parts: [], kehikko: null }))
    if (!loose.length) return said
    return (
      `${said} ${PROGRAM.name} has ${loose.length} session${loose.length === 1 ? '' : 's'} for the folder that ${epic ? 'no place of that space holds' : loose.length === 1 ? 'belongs to no place' : 'belong to no place'}: `
      + `none is connected to a place until /kehikot-here is typed in it.${unasked}\n${JSON.stringify(loose, null, 2)}`
    )
  }
  return JSON.stringify(places, null, 2)
}

export interface Rpc {
  id?: number | string
  method?: string
  params?: { name?: string; arguments?: Record<string, unknown> }
}

export async function mcp(rpc: Rpc, token: string | null = null): Promise<Reply> {
  const reply = (result: unknown) => ok({ jsonrpc: '2.0', id: rpc.id ?? null, result })
  const text = (s: string, isError = false) => reply({ content: [{ type: 'text', text: s }], ...(isError ? { isError } : {}) })

  if (rpc.method === 'initialize') {
    return reply({
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: ID, version: VERSION },
      instructions: MANIFEST.mcp?.about ?? '',
    })
  }
  /* A notification carries no id and is answered with nothing. */
  if (typeof rpc.method === 'string' && rpc.method.startsWith('notifications/')) return { status: 202, body: null }
  /* The message tools (protocol 2.41.0) only for a session the host keeps messages for. */
  /* (2.43.0) What a message is to this session — text to read, or a request it may act on — is the person's setting for its project. */
  const key = callToken(token, rpc.params?.arguments ?? {})
  if (key && theRuns().switchedToken(key)) {
    if (rpc.method === 'tools/list') return reply({ tools: [] })
    return text('This terminal switched conversations. Return to the original conversation to use its tools.', true)
  }
  const act = token ? theRuns().actsOnMessages(token) : false
  if (rpc.method === 'tools/list') return reply({ tools: [...tools(), ...(await messageToolsFor(token, { module: ID, act }))] })
  if (rpc.method === 'tools/call') {
    try {
      const name = String(rpc.params?.name ?? '')
      /* send_message and read_messages: a thin adapter over the host's messages (protocol 2.41.0). */
      const messaged = await answerMessageTool(name, rpc.params?.arguments ?? {}, { module: ID, token, act, adopt: ADOPT, onRead: (key, data) => theRuns().received(key, data.messages) })
      if (messaged) return text(messaged.text, messaged.isError)
      if (name === 'tell_finished') return text(await tellFinished(rpc.params?.arguments ?? {}, token))
      return text(await call(name, rpc.params?.arguments ?? {}))
    } catch (e) {
      /* A refusal is an answer the agent reads, not a transport failure it retries. */
      return text(e instanceof Error ? e.message : String(e), true)
    }
  }
  return { status: 404, body: { jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32601, message: String(rpc.method) } } }
}
