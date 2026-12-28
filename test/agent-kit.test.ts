import { installedPackages, packageCases } from 'kehikot-agent-kit/behaviour/module-checks'
import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * What this module takes from `kehikot-agent-kit`: its pin, the protocol it runs on, and no copy of its own.
 */

const kit = installedPackages(join(import.meta.dir, '..'), join, readFileSync, existsSync)
describe('the agent kit', () => {
  test(packageCases.pin, () => expect(kit.pin).toBe(`git+https://github.com/Jalez/kehikko-agent-kit.git#v${kit.version}`))
  test(packageCases.peer, () => expect(kit.compatibility(Bun.semver.satisfies)).toEqual([expect.any(String), expect.any(String), true]))
  test(packageCases.nested, () => expect(kit.nested()).toBe(false))
})
