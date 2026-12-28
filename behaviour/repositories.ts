import { moduleFixture } from 'kehikot-agent-kit/behaviour/conformance'
import { answer } from '../doors.ts'
import { freshToken } from '../doorConfig.ts'
import { here } from '../here.ts'
import { Runs, deliveryOf, headless } from '../live.ts'
import { ID, MANIFEST } from '../manifest.ts'
import { placeKey } from '../place.ts'
import { PROGRAM, type Program } from '../program.ts'
import { assign, tokenFor } from '../record.ts'
import { tmpdir } from 'node:os'
import { chmodSync, readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'

export const fixtureModule = moduleFixture<Program, ReturnType<Runs['showingIn']>, Runs, typeof headless>({
  files: { chmodSync, readFileSync, writeFileSync, mkdirSync, existsSync },
  git: { env: process.env, run: (command, options) => Bun.spawnSync(command, options) },
  folders: { name: 'opencode', tmpdir, mkdtempSync, realpathSync, rmSync, join },
  program: PROGRAM, executable: '/fake/bin/claude', Runs, screen: headless, here, placeKey,
  manifest: MANIFEST, module: ID, answer, assign, freshToken, tokenFor, deliveryOf,
})
