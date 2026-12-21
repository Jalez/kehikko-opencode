import { settledTop, type Lineage } from 'kehikot-agent-kit/serve/top'
import { execFile } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { runnable, databaseFile } from './programDiscovery.ts'
import { type Recorded } from './programTypes.ts'

/* ------------------------------------------------------------------------ *
 * Its records: one SQLite database, read with the system's sqlite3
 * ------------------------------------------------------------------------ */

/**
 * A session id as OpenCode spells one: `ses_` and its identifier (12 hex digits of time and 14 of
 * base62, `core/id/id.ts`). Ids this module mints for a run before OpenCode names its session use
 * the same spelling (`newId`), and never reach the database.
 */
export const SESSION_ID = /^ses_[0-9A-Za-z]{10,64}$/

/** The system's sqlite3, by its full path, so that nothing a project puts on PATH is run in its place. `KEHIKOT_OPENCODE_SQLITE` replaces it for a test. */
function sqlite(env: NodeJS.ProcessEnv): string | null {
  const said = env.KEHIKOT_OPENCODE_SQLITE
  if (said !== undefined) return said && runnable(said) ? said : null
  return ['/usr/bin/sqlite3', '/opt/homebrew/bin/sqlite3', '/usr/local/bin/sqlite3'].find(runnable) ?? null
}

/** A string as an SQL literal. */
const literal = (text: string): string => `'${text.replace(/'/g, "''")}'`

/** One row of the sessions query. */
interface Row {
  id: string
  title: string | null
  directory: string | null
  updated: number | null
  cost: number | null
  first: string | null
  last: string | null
}

/**
 * Ask the database, read-only, and read its JSON answer: `[]` for no rows, null for a failure
 * (no sqlite3, no database, a schema this reads differently). Never writes: `-readonly`.
 */
function ask(sql: string, env: NodeJS.ProcessEnv = process.env): Promise<Row[] | null> {
  const bin = sqlite(env)
  if (!bin) return Promise.resolve(null)
  return new Promise((done) => {
    execFile(bin, ['-readonly', '-json', databaseFile(env), sql], { timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      if (error) return done(null)
      const text = String(stdout ?? '').trim()
      if (!text) return done([])
      try {
        const rows = JSON.parse(text) as unknown
        done(Array.isArray(rows) ? (rows as Row[]) : null)
      } catch {
        done(null)
      }
    })
  })
}

export const LABEL_CHARS = 80
const TITLE_CHARS = 120

const line = (text: unknown, most: number): string => {
  const first = typeof text === 'string' ? (text.split('\n').map((one) => one.trim()).find(Boolean) ?? '') : ''
  return first.length > most ? `${first.slice(0, most - 1).trimEnd()}…` : first
}

/** OpenCode's own title for a session nobody named yet (`isDefaultTitle` in session.ts). */
export const isDefaultTitle = (title: string): boolean => /^(New session|Child session) - \d{4}-\d{2}-\d{2}T/.test(title)

/**
 * The first and last thing a person typed in a session, as text parts of its user messages that
 * OpenCode did not add itself (`synthetic`, which is also how this module's notes are added): the
 * ONLY content of a conversation read, for a label.
 */
const PROMPT = (session: string, order: 'asc' | 'desc') =>
  `(select json_extract(p.data,'$.text') from message m join part p on p.message_id = m.id where m.session_id = ${session} and json_extract(m.data,'$.role') = 'user' and json_extract(p.data,'$.type') = 'text' and coalesce(json_extract(p.data,'$.synthetic'),0) = 0 order by m.time_created ${order}, p.id ${order} limit 1)`

/** The sessions query: a project's top-level, unarchived sessions, and any named. */
export function sessionsQuery(folders: readonly string[], also: readonly string[]): string {
  const ids = also.filter((id) => SESSION_ID.test(id))
  const where = [
    folders.length ? `(s.parent_id is null and s.time_archived is null and s.directory in (${folders.map(literal).join(',')}))` : '',
    ids.length ? `s.id in (${ids.map(literal).join(',')})` : '',
  ].filter(Boolean)
  if (!where.length) return 'select 1 where 0'
  return `select s.id as id, s.title as title, s.directory as directory, s.time_updated as updated, s.cost as cost, ${PROMPT('s.id', 'asc')} as first, ${PROMPT('s.id', 'desc')} as last from session s where ${where.join(' or ')} order by s.time_updated desc limit 500`
}

/** A folder as the program would name it: OpenCode writes the path it finds itself in (`/tmp` is `/private/tmp`). */
function spellings(path: string): Set<string> {
  const out = new Set([path])
  try {
    out.add(realpathSync(path))
  } catch {
    /* Not there. */
  }
  return out
}

/** What was last read, by the query, kept while the database and its write-ahead log are unchanged. */
const kept = new Map<string, { stamp: string; rows: Row[] }>()

async function dbStamp(env: NodeJS.ProcessEnv): Promise<string> {
  const db = databaseFile(env)
  const parts: string[] = []
  for (const file of [db, `${db}-wal`]) {
    try {
      const said = await stat(file)
      parts.push(`${said.size}@${said.mtimeMs}`)
    } catch {
      parts.push('-')
    }
  }
  return parts.join('/')
}

async function rowsOf(sql: string, env: NodeJS.ProcessEnv = process.env): Promise<Row[] | null> {
  const stamp = `${databaseFile(env)}#${await dbStamp(env)}`
  const known = kept.get(sql)
  if (known && known.stamp === stamp) return known.rows
  const rows = await ask(sql, env)
  if (rows === null) return null
  kept.set(sql, { stamp, rows })
  while (kept.size > 256) kept.delete(kept.keys().next().value!)
  return rows
}

function recordedOf(row: Row): Recorded | null {
  if (typeof row.id !== 'string' || !SESSION_ID.test(row.id)) return null
  const title = typeof row.title === 'string' ? row.title : ''
  const first = line(row.first, LABEL_CHARS)
  const label = title && !isDefaultTitle(title) ? line(title, LABEL_CHARS) : first
  return { id: row.id, label, firstPrompt: first, lastPrompt: line(row.last, TITLE_CHARS), prs: [], next: [], lastActive: typeof row.updated === 'number' ? row.updated : 0, cost: typeof row.cost === 'number' && Number.isFinite(row.cost) && row.cost >= 0 ? row.cost : 0, ...(typeof row.directory === 'string' && row.directory.startsWith('/') ? { folder: row.directory } : {}) }
}

export async function sessions(projectPath: string, also: readonly string[] = []): Promise<Recorded[]> {
  const rows = await rowsOf(sessionsQuery([...spellings(projectPath)], also))
  return (rows ?? []).flatMap((row) => recordedOf(row) ?? []).sort((a, b) => b.lastActive - a.lastActive)
}

/** The folder a recorded session ran in: what its record names. */
export async function folderOfRecord(id: string, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  if (!SESSION_ID.test(id)) return null
  const rows = await rowsOf(sessionsQuery([], [id]), env)
  const dir = rows?.[0]?.directory
  return typeof dir === 'string' && dir.startsWith('/') ? dir : null
}

/**
 * No transcript file: OpenCode keeps a conversation in its database. What the Codex module reads
 * a transcript for — the context meter, turns cut off — this module is told by the session's plugin
 * instead (meter.ts, live.ts). Null always; kept for the shape the rest of the module shares.
 */
export async function recordFile(_projectPath: string, _id: string, _env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  return null
}

/** Where a conversation is now, from an id it was once under. OpenCode keeps one id per conversation, so it is that id. */
export function headOf(id: string, _held?: ReadonlyMap<string, Recorded>, _live?: ReadonlySet<string>): string {
  return id
}

/* ------------------------------------------------------------------------ *
 * A new session's id, which OpenCode chooses
 * ------------------------------------------------------------------------ */

/**
 * The id OpenCode gave each new session this module started, by the id this module opened it under.
 *
 * OpenCode takes no session id for a new session and creates it when the person first sends
 * something. The plugin then names it — every hook it hears carries `sessionID` — beside the run's
 * own id, which only this module and the session's environment know (`learnSession`). `/new` (or
 * `/clear`) and `/sessions` in the TUI are another session in the same process, said the same way.
 */
const LEARNED = new Map<string, string>()

export function learnSession(opened: string, session: string): void {
  if (!SESSION_ID.test(opened) || !SESSION_ID.test(session)) return
  LEARNED.delete(opened)
  LEARNED.set(opened, session)
  while (LEARNED.size > 1024) LEARNED.delete(LEARNED.keys().next().value!)
}

/** The conversation a run's own id was said to be (`learnSession`), or null. */
export const learnedSession = (opened: string): string | null => LEARNED.get(opened) ?? null

/** Whether OpenCode's database holds a session by this id (any folder). */
async function exists(id: string): Promise<boolean> {
  if (!SESSION_ID.test(id)) return false
  const rows = await rowsOf(sessionsQuery([], [id]))
  return Boolean(rows?.some((row) => row.id === id))
}

/** A recorded conversation's parent: the session that spawned it (`session.parent_id`, the task tool's child session). */
const LINEAGE = async (_projectPath: string, id: string): Promise<Lineage | null> => {
  if (!SESSION_ID.test(id)) return null
  const rows = (await rowsOf(`select s.id as id, s.parent_id as parent from session s where s.id = ${literal(id)}`)) as unknown as { id: string; parent: unknown }[] | null
  const parent = rows?.find((row) => row.id === id)?.parent
  return typeof parent === 'string' && SESSION_ID.test(parent) && parent !== id ? { parent, root: null } : null
}

/**
 * Whose a recorded conversation is, for the kit's sub-agent rule: `undefined` when there is no record of it,
 * `null` for a top-level conversation, its parent for a sub-agent's (`LINEAGE`).
 */
export async function lineageOf(projectPath: string, id: string): Promise<Lineage | null | undefined> {
  const one = id
  if (!((await exists(one)))) return undefined
  return LINEAGE(projectPath, one)
}

/** The conversation `id` is, once there is a record of it: its top-level conversation (the kit's rule), never a sub-agent's. */
export async function settled(projectPath: string, id: string): Promise<string | null> {
  return settledTop(LEARNED.get(id) ?? id, (one) => lineageOf(projectPath, one))
}
