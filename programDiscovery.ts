import { capabilityCache, helpProbe, machinePath, runnable, sessionEnvironment, npmDiscovery, packagePaths } from 'kehikot-agent-kit/record/program-discovery'
import { execFile, execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { type Able } from './programTypes.ts'

/* ------------------------------------------------------------------------ *
 * OpenCode
 * ------------------------------------------------------------------------ */

export const BINARY = 'opencode'

/** The home folder as the environment names it, which is what the program itself goes by. */
export function home(env: NodeJS.ProcessEnv = process.env): string {
  return env.HOME || homedir()
}

/**
 * Where OpenCode keeps its data: `$XDG_DATA_HOME/opencode`, else `~/.local/share/opencode`
 * (`xdg-basedir`, as OpenCode's `core/global.ts` uses it). Read, never written: its database, and
 * nothing else. `auth.json` beside it holds the person's provider keys and is never opened.
 */
export function dataDir(env: NodeJS.ProcessEnv = process.env): string {
  const xdg = env.XDG_DATA_HOME && env.XDG_DATA_HOME.startsWith('/') ? env.XDG_DATA_HOME : join(home(env), '.local', 'share')
  return join(xdg, 'opencode')
}

/**
 * OpenCode's database: `OPENCODE_DB` when it names one (absolute, or a name in the data folder —
 * the variable the program honours), else `opencode.db` in the data folder (a release from the
 * `latest`, `beta` or `prod` channel; a development build writes `opencode-<channel>.db`).
 */
export function databaseFile(env: NodeJS.ProcessEnv = process.env): string {
  const said = env.OPENCODE_DB
  if (said && said !== ':memory:') return said.startsWith('/') ? said : join(dataDir(env), said)
  return join(dataDir(env), 'opencode.db')
}

/**
 * The places an install usually lands that a thin PATH leaves out: the installer's own folder
 * (`~/.opencode/bin`), `~/.local/bin`, Homebrew's, npm's and Bun's global bins.
 */
/**
 * A place outside the home folder (Homebrew's prefixes). `KEHIKOT_OPENCODE_ROOT` puts them under a folder of
 * its own, so a test looks in places that are empty rather than in this machine's real Homebrew (the home
 * folder is already the test's own). Unset, as it is in the app, they are the real places.
 */
function onThisMachine(env: NodeJS.ProcessEnv, path: string): string {
  const root = env.KEHIKOT_OPENCODE_ROOT ?? process.env.KEHIKOT_OPENCODE_ROOT
  return machinePath(root, path)
}

function usualDirs(env: NodeJS.ProcessEnv): string[] {
  const at = home(env)
  return [
    join(at, '.opencode', 'bin'),
    join(at, '.local', 'bin'),
    onThisMachine(env, '/opt/homebrew/bin'),
    onThisMachine(env, '/usr/local/bin'),
    join(at, '.npm-global', 'bin'),
    join(at, '.bun', 'bin'),
  ]
}

/** PATH with the usual places added after it, so `curl`, `bash` and `brew` are found under the desktop app's thin one. */
export const { installPath, toolDirs } = packagePaths('KEHIKOT_OPENCODE_TOOL_DIRS', onThisMachine)

export { runnable }

/**
 * The native binary behind an npm launcher, when `file` is one.
 *
 * npm installs `opencode` (package `opencode-ai`) as a link to `opencode-ai/bin/opencode`, a Node
 * script (`#!/usr/bin/env node`) that only finds and runs the native binary of
 * `opencode-<platform>-<arch>` (and keeps a copy beside itself, `bin/.opencode`). Under the desktop
 * app's thin PATH there may be no `node` to run it with, so the binary is run directly: the same
 * program, without the hop — and the process this module holds is OpenCode's own. Anything else is
 * returned as it was.
 */
export function nativeOf(file: string): string {
  let real = file
  try {
    real = realpathSync(file)
  } catch {
    return file
  }
  if (!real.endsWith(join('opencode-ai', 'bin', 'opencode'))) return file
  let head = ''
  try {
    head = readFileSync(real, { encoding: 'utf8', flag: 'r' }).slice(0, 64)
  } catch {
    return file
  }
  if (!head.startsWith('#!')) return file
  const cached = join(dirname(real), '.opencode')
  if (runnable(cached)) return cached
  const platform = process.platform === 'win32' ? 'windows' : process.platform
  const base = `opencode-${platform}-${process.arch}`
  const pkg = dirname(dirname(real))
  for (const modules of [join(pkg, 'node_modules'), dirname(pkg)]) {
    for (const name of [base, `${base}-baseline`]) {
      const candidate = join(modules, name, 'bin', BINARY)
      if (runnable(candidate)) return candidate
    }
  }
  return file
}

/** npm's global prefix as `npm prefix -g` says it, asked at most every few seconds; null when npm cannot say. */
export const { npmPrefix, find } = npmDiscovery(
  BINARY, usualDirs, nativeOf, home, installPath,
  (args, options) => execFileSync('npm', args, options), () => process.env,
)

/**
 * The option a resumed session needs, checked against `opencode --help` (yargs, v1.19.5), not
 * written from memory:
 *
 *     -s, --session   session id to continue
 */
const NEEDS: readonly { said: string; test: RegExp }[] = [{ said: '--session', test: /--session\b/ }]

/** The release a version line names: `1.19.5` out of `1.19.5` or `opencode 1.19.5`. */
export function versionOf(text: string): [number, number, number] | null {
  const said = /(\d+)\.(\d+)\.(\d+)/.exec(text)
  return said ? [Number(said[1]), Number(said[2]), Number(said[3])] : null
}

const atLeast = (v: [number, number, number], floor: [number, number, number]): boolean => {
  for (let i = 0; i < 3; i += 1) if (v[i] !== floor[i]) return v[i]! > floor[i]!
  return true
}

/**
 * The release from which a per-run folder carries everything a session is given: `plugins/`,
 * `skills/` and `opencode.json` in `OPENCODE_CONFIG_DIR` (all read by 1.x). An older copy is
 * started as it would be in a terminal, with no doors, skills or state.
 */
const CONFIG_DIR_FROM: [number, number, number] = [1, 0, 0]
/** Plugin tools whose arguments are plain JSON Schema (`legacyJsonSchema`), from 1.14.49 (#27451). */
const TOOLS_FROM: [number, number, number] = [1, 14, 49]

const capabilities = capabilityCache<Able>()

/**
 * What the program prints for a command that only answers, read through a real pipe, whole.
 * Standard input closed; `''` for anything that went wrong.
 */
const answered = helpProbe((args, options, done) => execFile('/bin/sh', args, options, done), true)

/**
 * Whether this copy has what is used, asked once per binary per build. A copy whose help cannot be
 * read at all is NOT called too old: nothing was learned, and nothing extra is passed either.
 * `--version` and `--help` start no session and call no provider.
 */
export async function supports(file: string): Promise<Able> {
  const { known, remember } = capabilities(file)
  if (known) return known
  const env = environment()
  const [said, help] = await Promise.all([answered(file, ['--version'], env), answered(file, ['--help'], env)])
  const version = versionOf(said)
  let out: Able
  if (!help && !version) out = { ok: true, missing: null, tells: false, lists: false, names: false, configures: false, plugins: false, backgrounds: false, tools: false, version: null, reads: false }
  else {
    const missing = help ? (NEEDS.find((one) => !one.test.test(help))?.said ?? null) : null
    const configures = version !== null && atLeast(version, CONFIG_DIR_FROM)
    out = {
      ok: missing === null,
      missing,
      tells: configures,
      lists: true,
      names: false,
      configures,
      plugins: configures,
      backgrounds: false,
      tools: version !== null && atLeast(version, TOOLS_FROM),
      version: version ? version.join('.') : null,
      reads: configures && /--agent\b/.test(help),
    }
  }
  remember(out)
  return out
}

/**
 * The variables an OpenCode process sets for itself or a module started inside one would hand on: a
 * session opened here must not take the other one's configuration, server or client for its own.
 */
const NESTED = [
  'OPENCODE',
  'OPENCODE_CONFIG_DIR',
  'OPENCODE_CONFIG',
  'OPENCODE_CONFIG_CONTENT',
  'OPENCODE_SERVER_PASSWORD',
  'OPENCODE_SERVER_USERNAME',
  'OPENCODE_CLIENT',
  'OPENCODE_PID',
  'OPENCODE_TERMINAL',
  'OPENCODE_CALLER',
  'KEHIKOT_OPENCODE_SESSION',
]

/**
 * A session's environment: the person's (`personEnv`, without the host's own `bun` this module was
 * started with first on its PATH and `BUN_BE_BUN`), without the variables of an OpenCode it was
 * started inside. A session given the host's `bun` without `BUN_BE_BUN` boots the host on every
 * `bun` or `node` it calls.
 */
export function environment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return sessionEnvironment(env, NESTED)
}
