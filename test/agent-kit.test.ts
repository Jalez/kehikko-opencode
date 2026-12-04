import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * What this module takes from `kehikot-agent-kit`. The kit's own tests are the kit's; what it does here
 * is in `terminal-view.test.tsx` (the socket let go of, one resize for a box that moved, the emulator
 * moved and never refitted) and `page-builds.test.ts` (it is in the page). This is the rest.
 */

const ROOT = join(import.meta.dir, '..')
const json = (file: string) => JSON.parse(readFileSync(join(ROOT, file), 'utf8'))
const pkg = json('package.json')
const kit = json('node_modules/kehikot-agent-kit/package.json')

describe('the agent kit', () => {
  test('is pinned to an exact tag, and that is what is installed', () => {
    /* Or, until the kit's tag of that version is out, to the exact commit it is made from: repinned to the tag before a release. */
    const pinned = String(pkg.dependencies['kehikot-agent-kit'])
    const exactCommit = /^git\+https:\/\/github\.com\/Jalez\/kehikko-agent-kit\.git#[0-9a-f]{40}$/.test(pinned)
    if (!exactCommit) expect(pinned).toBe(`git+https://github.com/Jalez/kehikko-agent-kit.git#v${kit.version}`)
  })

  test('runs on the protocol this module pins', () => {
    /* The release order check reads only this module's own pin, so the kit's needs are held here. */
    const range = kit.peerDependencies['kehikot-module-protocol']
    const installed = json('node_modules/kehikot-module-protocol/package.json').version
    expect([range, installed, Bun.semver.satisfies(installed, range)]).toEqual([range, installed, true])
  })

  test('brings no copy of anything of its own', () => {
    expect(existsSync(join(ROOT, 'node_modules/kehikot-agent-kit/node_modules'))).toBe(false)
  })

  test('keeps frames coming before anything on the page asks for one', () => {
    const main = readFileSync(join(ROOT, 'src/main.tsx'), 'utf8')
    expect(main).toMatch(/^import \{ keepFramesComing \} from 'kehikot-agent-kit\/page\/frames'$/m)
    expect(main.indexOf('\nkeepFramesComing()')).toBeGreaterThan(0)
    expect(main.indexOf('\nkeepFramesComing()')).toBeLessThan(main.indexOf("\nmountPage('root'"))
  })
})
