/* The shared test preload (protocol 2.104.0): the running app's environment never reaches a test. */
import 'kehikot-module-protocol/testing/setup'
import { isolatedMachine } from 'kehikot-agent-kit/behaviour/module-checks'

import { existsSync, mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * A machine of its own, for the run.
 *
 * Everything this module reads outside a project is pointed at a scratch
 * folder HERE, before any test file is imported, so that no test can read
 * somebody's real OpenCode sessions, find their real binary, or write a
 * registration into their real host: the home folder, OpenCode's data folder
 * (and so its database), the module registry and PATH are all the test's own.
 * A test that wants an `opencode` puts the stand-in (`test/stand-in/opencode`)
 * on its PATH. No test reaches a model provider: the stand-in has none.
 */
const SCRATCH = mkdtempSync(join(tmpdir(), 'kehikko-opencode-test-'))
const HOME = join(SCRATCH, 'home')
const DATA = join(SCRATCH, 'data')
mkdirSync(HOME, { recursive: true })
mkdirSync(join(DATA, 'opencode'), { recursive: true })
process.env.HOME = HOME
process.env.XDG_DATA_HOME = DATA
delete process.env.OPENCODE_DB
delete process.env.OPENCODE_CONFIG_DIR
/* The Bun these tests run on, for the stand-in `opencode` (test/stand-in/opencode runs opencode.ts with it). */
isolatedMachine(SCRATCH, process.env, join, mkdirSync, 'KEHIKOT_OPENCODE', process.execPath)
process.env.KEHIKOT_OPENCODE_TOOL_DIRS = ''
/* The system's sqlite3 reads the scratch database (program.ts); `ps` is the system's. */
if (!existsSync('/usr/bin/sqlite3')) throw new Error('these tests read a scratch OpenCode database with /usr/bin/sqlite3, which this machine does not have')
