import { AttachmentConflict } from 'kehikot-agent-kit/record/belong'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { kehikotDir, moduleDir, moduleFile, within } from 'kehikot-module-protocol'
import { DEFAULTS, settingsOf, type Settings } from './settings.ts'
import { refusedFolders } from './folders.ts'
import { ID } from './manifest.ts'
import { writtenPlaces } from 'kehikot-agent-kit/record/places'
import { HeldWrites, writeWhenChanged, type TextFiles } from 'kehikot-agent-kit/record/quiet'
import { RecordReads } from 'kehikot-agent-kit/record/reads'
import { sweepRuns } from 'kehikot-agent-kit/record/runs'
import { type Result, type Places, tidy, FILE, empty, NO_PROJECT } from './recordModel.ts'

/**
 * Everything recorded for one project. Empty when nothing has been yet.
 *
 * Read once per event and parsed once per version of the file (`reads`, the agent kit's `record/reads`): a listing
 * asks it for every conversation the project has, and in a project with hundreds of spaces reading the whole file
 * each time held this process's one thread for most of a second. What is answered is shared and frozen: nothing may
 * change it (`change` edits a copy of its own).
 */
export function readPlaces(projectPath: string | null | undefined): Result<Places> {
  return reads.event(typeof projectPath === 'string' ? projectPath : '', () => {
    const file = fileFor(projectPath, false)
    return file.ok ? load(file.value) : file
  })
}

const SETTINGS = 'settings'

/** How this module's files in the project are read and written: to a temporary file and renamed, so a crash never leaves half a file. */
const FILES: TextFiles = {
  read: (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null),
  write: (file, text) => {
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, text)
    renameSync(temporary, file)
  },
}

/** A project's settings for this module, the defaults where the file says nothing (`settingsOf`). */
export function readSettings(projectPath: string | null | undefined): Settings {
  const file = fileFor(projectPath, false, SETTINGS)
  if (!file.ok || !existsSync(file.value)) return { ...DEFAULTS, folders: [] }
  try {
    return settingsOf(JSON.parse(readFileSync(file.value, 'utf8')))
  } catch {
    return { ...DEFAULTS, folders: [] }
  }
}

/** Why each folder on the project's list that is refused is refused (folders.ts): what a session started now is told it was not given. */
export function readRefusedFolders(projectPath: string | null | undefined): string[] {
  const file = fileFor(projectPath, false, SETTINGS)
  if (!file.ok || !existsSync(file.value)) return []
  try {
    const said = JSON.parse(readFileSync(file.value, 'utf8')) as { folders?: unknown } | null
    return refusedFolders(said?.folders)
  } catch {
    return []
  }
}

/**
 * Write a project's settings, whole: a key not given is kept as the file says it. A person's press — in the page, or
 * the host's Settings with its pass — is the only caller.
 */
export function writeSettings(projectPath: string | null | undefined, settings: Partial<Settings>): Result<Settings> {
  const file = fileFor(projectPath, true, SETTINGS)
  if (!file.ok) return file
  const whole = settingsOf({ ...readSettings(projectPath), ...settings })
  /* A press that changes nothing writes nothing. */
  writeWhenChanged(FILES, file.value, `${JSON.stringify(whole, null, 2)}\n`)
  return { ok: true, value: whole }
}

/** How the record is read and written: as every file here (`FILES`), with the `.gitignore` put beside it first. */
const RECORD_FILES: TextFiles = {
  read: (file) => FILES.read(file),
  write: (file, text) => {
    unshared(file)
    FILES.write(file, text)
  },
}

/**
 * What the record is changed to, written once the event being handled is over, and only when its bytes
 * differ from what the file holds (`kehikot-agent-kit/record/quiet`): a turn that marks a conversation
 * working and says since when it is working is one write, and a change to what the file already says is
 * none. A work machine's antivirus scans every file that changes. Everything read here sees what was
 * changed, held or not; what is held is written before the process exits.
 */
const held = new HeldWrites(RECORD_FILES, (file, error) => console.error(`%s: %s could not be written: %s`, ID, file, error instanceof Error ? error.message : String(error)))
process.on('exit', () => held.flush())
export function flushRecord(): void { held.flush() }

/** The record read once per event and parsed once per version, shared frozen (the agent kit's `record/reads`). */
const reads = new RecordReads<Places>((text) => tidy(JSON.parse(text)))

/**
 * Read, change, write — with no `await` anywhere between, on purpose (see the
 * essay above). What is written is held until the event is over (`held`).
 */
export function change(projectPath: string | null | undefined, edit: (places: Places) => void | boolean, durable = false): Result<Places> {
  const file = fileFor(projectPath, true)
  if (!file.ok) return file
  const read = load(file.value, true)
  if (!read.ok) return read
  /* An edit that answers false found nothing to do, and nothing is written — unless runs that ended done leave
     their places now (the agent kit's `sweepRuns`: a run is never a place's own or last open, and goes once done). */
  let declined: boolean
  try {
    declined = edit(read.value) === false
  } catch (error) {
    if (error instanceof AttachmentConflict) return { ok: false, error: error.message }
    throw error
  }
  const swept = sweepRuns(read.value)
  if (declined && !swept) return read
  const text = `${JSON.stringify(writtenPlaces(read.value), null, 2)}\n`
  try {
    if (durable) {
      held.flush()
      writeWhenChanged(RECORD_FILES, file.value, text)
    } else held.write(file.value, text)
  } catch {
    reads.changed()
    return { ok: false, error: 'Could not save the attachment. Check the project folder and retry.' }
  }
  /* What this event read before the change is not what the record holds now. */
  reads.changed()
  return read
}

/**
 * What the `.gitignore` beside the record says, when this module writes it.
 * See "What travels with the project" at the top.
 */
export const IGNORE = `# Which OpenCode session belongs to which place in this project.
#
# Not shared by default. The sessions themselves are on the computer where
# they ran (OpenCode's own database), so the list means little
# anywhere else, and it holds the first line of what was asked in each.
#
# To share it anyway, delete the two lines below and keep this file: it is
# only written when there is none.
${FILE}.json
${FILE}.json.*.tmp
`

/** Put the `.gitignore` beside the record if the folder has none. A courtesy: failing to is not a reason to lose a write. */
function unshared(file: string): void {
  const ignore = join(dirname(file), '.gitignore')
  try {
    /* `wx`: only ever a new file. One that is there — a link included — is somebody's, and is left. */
    writeFileSync(ignore, IGNORE, { flag: 'wx' })
  } catch {
    /* There already, or the folder cannot be written to — in which case the write below says so. */
  }
}

/** The record in `file`: shared and frozen, parsed once per version of its text (`reads`); `mine`, a copy of the caller's own to change (`change`). */
function load(file: string, mine = false): Result<Places> {
  try {
    const text = held.read(file)
    if (text === null) return { ok: true, value: empty() }
    return { ok: true, value: reads.parsed(file, text, mine) }
  } catch {
    return { ok: false, error: `${file} is not readable JSON. Nothing was changed; fix or remove the file.` }
  }
}

/** The record's path, checked to resolve inside the project. `make` creates the folder first. */
function fileFor(projectPath: string | null | undefined, make: boolean, name: string = FILE): Result<string> {
  const root = projectRoot(projectPath)
  if (!root.ok) return root

  const dir = moduleDir(root.value, ID)!
  const levels = [kehikotDir(root.value)!, dir]
  /* Checked before making anything, so a folder that escapes is never written
     into, and again after, for what mkdir just made. */
  const escaped = escapesAny(root.value, levels)
  if (escaped) return { ok: false, error: escaped }
  // A file in either directory position is a storage error even for a
  // reader. Treating the record as empty would allow another launch.
  try {
    if (levels.some((level) => existsSync(level) && !statSync(level).isDirectory())) {
      return { ok: false, error: 'The project’s agent record folder is blocked by a file.' }
    }
  } catch {
    return { ok: false, error: 'Could not check the project’s agent record folder.' }
  }
  if (make) {
    try {
      mkdirSync(dir, { recursive: true })
    } catch {
      return { ok: false, error: 'Could not save the attachment. Check the project’s .kehikot folder and retry.' }
    }
    const after = escapesAny(root.value, levels)
    if (after) return { ok: false, error: after }
  }
  const file = moduleFile(root.value, ID, name)!
  if (existsSync(file)) {
    const out = escapes(root.value, file)
    if (out) return { ok: false, error: out }
  }
  return { ok: true, value: file }
}

/** The project's folder, resolved, or the sentence saying why it is not one. */
export function projectRoot(projectPath: string | null | undefined): Result<string> {
  const raw = typeof projectPath === 'string' ? projectPath.trim() : ''
  if (!raw) return { ok: false, error: NO_PROJECT }
  if (!isAbsolute(raw)) return { ok: false, error: `"${raw}" is not an absolute path.` }
  try {
    const real = realpathSync(raw)
    if (!statSync(real).isDirectory()) return { ok: false, error: `"${raw}" is not a folder.` }
    return { ok: true, value: real }
  } catch {
    return { ok: false, error: `there is no folder at "${raw}" on this machine.` }
  }
}

function escapesAny(root: string, paths: string[]): string | null {
  for (const path of paths) {
    if (!existsSync(path)) continue
    const escaped = escapes(root, path)
    if (escaped) return escaped
  }
  return null
}

function escapes(root: string, child: string): string | null {
  let real: string
  try {
    real = realpathSync(child)
  } catch {
    return `${child} could not be resolved, so nothing is read or written through it.`
  }
  return within(root, real) ? null : `${child} resolves to ${real}, outside the project. Refused rather than followed.`
}
