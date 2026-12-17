import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * What this module takes from `kehikot-agent-kit`: its pin, the protocol it runs on, and no copy of its own.
 */

const ROOT = join(import.meta.dir, '..')
const json = (file: string) => JSON.parse(readFileSync(join(ROOT, file), 'utf8'))
const pkg = json('package.json')
const kit = json('node_modules/kehikot-agent-kit/package.json')

describe('the agent kit', () => {
  test('is pinned to an exact tag, and that is what is installed', () => {
    expect(pkg.dependencies['kehikot-agent-kit']).toBe(`git+https://github.com/Jalez/kehikko-agent-kit.git#v${kit.version}`)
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
})
