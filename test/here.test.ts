import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { skillPath, skillTextIssue } from 'kehikot-module-protocol'

import { MANIFEST, TICKET, answer, hostCheck, servingAt, stream } from '../doors.ts'
import { SAID, here, readSay, type HereNeeds } from '../here.ts'
import { Runs, headless, theRuns } from '../live.ts'
import { placeKey } from '../place.ts'
import { PROGRAM, type Active, type Program } from '../program.ts'
import { writeRollout } from './transcripts.ts'
import { assign, readPlaces, flushRecord } from '../record.ts'
import { ORIGIN_SLOT, VERSION_SLOT, fill, servedOrigin, skillDeclarations, skillTemplate, skillText } from '../skills.ts'
import { DATA, HOME } from './setup.ts'

/**
 * `/kehikot-here`: a conversation assigned from inside it. What the door believes (a conversation
 * OpenCode lists as running, in a project the host holds), what it assigns to (the place on
 * screen, never a guess), and what it says.
 */

const made: string[] = []
const dir = () => {
  const one = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-opencode-here-')))
  made.push(one)
  return one
}
afterAll(() => {
  for (const one of made) rmSync(one, { recursive: true, force: true })
})

const A = 'ses_11111111111141118111111111111111'
const B = 'ses_22222222222242228222222222222222'
const C = 'ses_33333333333343338333333333333333'
const WRITING = { epic: 'thesis', parts: ['methods'], kehikko: { key: 'k1a2b3c4' }, kehikkoName: 'writing' }
const REVIEW = { epic: 'thesis', parts: [], kehikko: { key: 'r9z8y7x6' }, kehikkoName: 'review' }
const none = new URLSearchParams()

const read = (project: string) => {
  const got = readPlaces(project)
  if (!got.ok) throw new Error(got.error)
  return got.value
}

/** A machine: what OpenCode says is running, the projects the host holds, and pages of this module. */
function machine(options: { lists?: boolean } = {}) {
  const running: Active[] = []
  const held = new Set<string>()
  /** The host is not answering (stalled, restarting): `hostHas` says `null`. */
  const host = { down: false }
  const known: string[] = []
  const program: Program = {
    ...PROGRAM,
    find: () => ({ file: '/fake/bin/claude', looked: ['/fake/bin'], usual: [] }),
    supports: async () => ({ ok: true, missing: null, tells: false, lists: options.lists ?? true, names: false, configures: false, plugins: false }),
    active: async () => (options.lists === false ? { known: false, why: 'too-old' } : { known: true, active: [...running] }),
  }
  const runs = new Runs({ program, spawn: () => { throw new Error('nothing is started here') }, screen: headless, every: null, watchEvery: null })
  const told: string[] = []
  const where: ({ key: string; session: string } | undefined)[] = []
  const needs: HereNeeds = {
    program,
    showingIn: (project) => runs.showingIn(project),
    knownProjects: () => known,
    hostHas: async (folder) => (host.down ? null : held.has(folder)),
    told: (project, assigned) => {
      told.push(project)
      where.push(assigned)
      runs.told(project, assigned)
    },
  }
  return {
    runs,
    needs,
    told,
    where,
    host,
    /** OpenCode runs conversation `id` in `cwd`, in a terminal of its own. */
    runsIn: (id: string, cwd: string) => running.push({ session: id, kind: 'interactive', called: 'interactive', handle: null, pid: 4242, cwd, startedAt: 1, name: '' }),
    hold: (project: string) => {
      held.add(project)
      known.push(project)
    },
    /** A page of this module, framed on `place` in `project`. */
    page: (page: string, project: string, place: typeof WRITING, onScreen = true) => {
      runs.feeds(page)
      runs.show(page, { projectPath: project, key: placeKey(place), place, onScreen })
    },
  }
}

describe('what /kehikot-here may be told after it', () => {
  test('“own”, “kehikko: <key>”, both, or nothing — and no other words', () => {
    expect(readSay('')).toEqual({ own: false, kehikko: null, off: false })
    expect(readSay('own')).toEqual({ own: true, kehikko: null, off: false })
    expect(readSay('kehikko: r9z8y7x6 own')).toEqual({ own: true, kehikko: 'r9z8y7x6', off: false })
    expect(readSay('kehikko:r9z8y7x6')).toEqual({ own: false, kehikko: 'r9z8y7x6', off: false })
    expect(readSay('please')).toBeNull()
    expect(readSay('kehikko: ../etc')).toBeNull()
  })

  test('“off” on its own disconnects, and is never mixed with an assignment', () => {
    expect(readSay('off')).toEqual({ own: false, kehikko: null, off: true })
    expect(readSay(' OFF ')).toEqual({ own: false, kehikko: null, off: true })
    expect(readSay('off own')).toBeNull()
    expect(readSay('kehikko: r9z8y7x6 off')).toBeNull()
  })
})

describe('which conversation the door believes', () => {
  test('a post carrying the secret of a run this module holds is believed at once, in that run’s project', async () => {
    const m = machine({ lists: false })
    const p = dir()
    m.hold(p)
    m.page('page-vvvvvvvv', p, WRITING)
    const said = await here(A, '', { ...m.needs, vouched: p })
    expect(said).toStartWith(`${SAID} Assigned to writing · space thesis`)
    expect(read(p).sessions[A]).toBeDefined()
    /* Without it, and with nothing to ask, the id is only a claim. */
    expect(await here(B, '', m.needs)).toContain('nothing was assigned')
  })

  test('an id OpenCode does not list as running is refused, and nothing is written', async () => {
    const m = machine()
    const p = dir()
    m.hold(p)
    m.page('page-aaaaaaaa', p, WRITING)
    const said = await here(A, '', m.needs)
    expect(said).toBe(`${SAID} OpenCode does not list this conversation as running, and no Kehikot project has its record, so nothing was assigned.`)
    flushRecord()
    expect(existsSync(join(p, '.kehikot', 'opencode', 'places.json'))).toBe(false)
  })

  test('a string that is not an id is refused before anything is asked', async () => {
    const m = machine()
    expect(await here('not-an-id', '', m.needs)).toStartWith(`${SAID} That is not an OpenCode conversation’s id`)
  })

  test('a conversation running in a folder the host does not hold as a project is refused', async () => {
    const m = machine()
    const elsewhere = dir()
    m.runsIn(A, elsewhere)
    expect(await here(A, '', m.needs)).toBe(
      `${SAID} This conversation runs in ${elsewhere}, which is not a project in Kehikot, so nothing was assigned. Open that folder as a project, or type /kehikot-here in a conversation started in one. To message a project from here, use the kehikko door: set_my_place with project and a space, then send_message.`,
    )
  })

  /*
   * Jalez/kehikko#629: the same folder was "not a project in Kehikot", then a moment later "already assigned". The
   * host was stalled past the time a module gives it, and no answer was said as "not a project".
   */
  test('a host that does not answer is said as that, never as “not a project”; asked again, the same folder is assigned', async () => {
    const m = machine()
    const p = dir()
    m.hold(p)
    m.runsIn(A, join(p))
    m.page('page-eeeeeeee', p, WRITING)
    m.host.down = true
    const said = await here(A, '', m.needs)
    expect(said).toBe(`${SAID} Kehikot did not answer in time (it may be busy or restarting), so it could not say whether ${p} is a project, and nothing was assigned. Type /kehikot-here again in a moment.`)
    expect(said).not.toContain('not a project in Kehikot')
    expect(m.told).toEqual([])
    expect(await here(A, 'off', m.needs)).toEndWith('and nothing was disconnected. Type /kehikot-here again in a moment.')
    m.host.down = false
    expect(await here(A, '', m.needs)).toStartWith(`${SAID} Assigned to writing · space thesis`)
  })

  test('a conversation in one project is not assigned to a kehikko on screen in another', async () => {
    const m = machine()
    const mine = dir()
    const theirs = dir()
    m.hold(mine)
    m.hold(theirs)
    m.runsIn(A, mine)
    m.page('page-bbbbbbbb', theirs, WRITING)
    const said = await here(A, '', m.needs)
    expect(said).toStartWith(`${SAID} No kehikko with an OpenCode container is on screen in `)
    flushRecord()
    expect(existsSync(join(theirs, '.kehikot', 'opencode', 'places.json'))).toBe(false)
    flushRecord()
    expect(existsSync(join(mine, '.kehikot', 'opencode', 'places.json'))).toBe(false)
  })

  test('when OpenCode cannot be asked, its record in exactly one known project is the evidence', async () => {
    const m = machine({ lists: false })
    const p = dir()
    m.hold(p)
    m.page('page-cccccccc', p, WRITING)
    expect(await here(A, '', m.needs)).toStartWith(`${SAID} OpenCode does not list this conversation as running`)
    writeRollout(A, p)
    expect(await here(A, '', m.needs)).toStartWith(`${SAID} Assigned to writing · space thesis › methods.`)
  })
})

describe('what it assigns to', () => {
  test('the place on screen; it becomes that kehikko’s own when it had none, with a token', async () => {
    const m = machine()
    const p = dir()
    m.hold(p)
    m.runsIn(A, join(p))
    m.runs.feeds('page-dddddddd')
    m.runs.show('page-dddddddd', { projectPath: p, key: placeKey(WRITING), place: { ...WRITING, partNames: ['Methods'] }, onScreen: true })
    expect(await here(A, '', m.needs)).toBe(`${SAID} Assigned to writing · space thesis › Methods. It’s now this kehikko’s own (it had none).`)
    const record = read(p)
    expect(record.sessions[A]?.home).toBe(placeKey(WRITING))
    expect(record.places[placeKey(WRITING)]?.own).toBe(A)
    expect(record.sessions[A]?.token).toMatch(/^[A-Za-z0-9_-]{22,64}$/)
    /* The lists are said again, with where it went: the page on that place puts it on screen. */
    expect(m.told).toEqual([p])
    expect(m.where).toEqual([{ key: placeKey(WRITING), session: A }])
    expect(await here(A, '', m.needs)).toBe(`${SAID} This conversation is already this kehikko’s own (writing · space thesis › Methods). Nothing changed.`)
  })

  test('a kehikko with an own conversation keeps it; with “own” this one replaces it', async () => {
    const m = machine()
    const p = dir()
    m.hold(p)
    assign(p, WRITING, C, { own: true, label: 'tighten the methods' })
    m.page('page-eeeeeeee', p, WRITING)
    m.runsIn(A, p)
    m.runsIn(B, p)
    expect(await here(A, '', m.needs)).toBe(
      `${SAID} Assigned to writing · space thesis › methods. “tighten the methods” stays this kehikko’s own conversation; type /kehikot-here own to make this one its own instead.`,
    )
    expect(read(p).places[placeKey(WRITING)]?.own).toBe(C)
    expect(read(p).sessions[A]?.home).toBe(placeKey(WRITING))
    expect(await here(B, 'own', m.needs)).toBe(`${SAID} Assigned to writing · space thesis › methods, as this kehikko’s own: it replaced “tighten the methods”.`)
    expect(read(p).places[placeKey(WRITING)]?.own).toBe(B)
  })

  test('nothing on screen: nothing is written, and the kehikot it could go to are listed', async () => {
    const m = machine()
    const p = dir()
    m.hold(p)
    assign(p, REVIEW, C, { own: true })
    flushRecord()
    const before = readFileSync(join(p, '.kehikot', 'opencode', 'places.json'), 'utf8')
    m.runsIn(A, p)
    const said = await here(A, '', m.needs)
    expect(said).toContain('No kehikko with an OpenCode container is on screen in')
    expect(said).toContain('/kehikot-here kehikko: r9z8y7x6  (review)')
    flushRecord()
    expect(readFileSync(join(p, '.kehikot', 'opencode', 'places.json'), 'utf8')).toBe(before)
    /* Named, it goes there. */
    expect(await here(A, 'kehikko: r9z8y7x6', m.needs)).toStartWith(`${SAID} Assigned to review · space thesis.`)
  })

  test('a framed page whose open kehikko has no OpenCode container is not “on screen”', async () => {
    const m = machine()
    const p = dir()
    m.hold(p)
    m.runsIn(A, p)
    m.page('page-ffffffff', p, WRITING, false)
    expect(await here(A, '', m.needs)).toContain('No kehikko with an OpenCode container is on screen in')
  })

  test('two kehikot on screen: it asks which, and “kehikko: <key>” answers', async () => {
    const m = machine()
    const p = dir()
    m.hold(p)
    m.runsIn(A, p)
    m.page('page-gggggggg', p, WRITING)
    m.page('page-hhhhhhhh', p, REVIEW)
    const said = await here(A, '', m.needs)
    expect(said).toStartWith(`${SAID} 2 kehikot with an OpenCode container are on screen in`)
    expect(said).toContain('/kehikot-here kehikko: k1a2b3c4  (writing · space thesis › methods, on screen)')
    expect(said).toContain('/kehikot-here kehikko: r9z8y7x6  (review · space thesis, on screen)')
    flushRecord()
    expect(existsSync(join(p, '.kehikot', 'opencode', 'places.json'))).toBe(false)
    expect(await here(A, 'kehikko: k1a2b3c4 own', m.needs)).toStartWith(`${SAID} Assigned to writing · space thesis › methods.`)
    /* A page that stops following is forgotten. */
    m.runs.unshow('page-gggggggg')
    expect(m.runs.showingIn(p).map((one) => one.key)).toEqual([placeKey(REVIEW)])
  })
})

describe('“off”: disconnecting a conversation no container has on screen', () => {
  test('taken off every place and marked, said with where it was; then said to be disconnected already', async () => {
    const m = machine()
    const p = dir()
    m.hold(p)
    m.runsIn(A, p)
    /* Assigned to one place, and still listed at an older one. */
    assign(p, REVIEW, A)
    assign(p, WRITING, A, { own: true })
    expect(await here(A, 'off', m.needs)).toBe(
      `${SAID} Disconnected from writing · space thesis › methods. It belongs to no kehikko now, and nothing connects it again on its own; type /kehikot-here in it to connect it to the kehikko on screen.`,
    )
    const record = read(p)
    expect(record.sessions[A]?.home).toBeUndefined()
    expect(record.sessions[A]?.detached).toMatch(/^\d{4}-/)
    expect(record.places[placeKey(WRITING)]?.sessions).toEqual([])
    expect(record.places[placeKey(REVIEW)]?.sessions).toEqual([])
    expect(record.places[placeKey(WRITING)]?.own).toBeUndefined()
    expect(m.told).toEqual([p])
    expect(await here(A, 'off', m.needs)).toStartWith(`${SAID} This conversation is already disconnected from every kehikko. Nothing changed`)
    /* /kehikot-here again is the person's say: connected, and the mark goes. */
    m.page('page-iiiiiiii', p, WRITING)
    expect(await here(A, '', m.needs)).toStartWith(`${SAID} Assigned to writing · space thesis › methods.`)
    expect(read(p).sessions[A]?.detached).toBeUndefined()
  })

  test('one connected nowhere is said so, and nothing is written; one not running is refused', async () => {
    const m = machine()
    const p = dir()
    m.hold(p)
    m.runsIn(A, p)
    expect(await here(A, 'off', m.needs)).toBe(`${SAID} This conversation is not connected to any kehikko. Nothing changed.`)
    flushRecord()
    expect(existsSync(join(p, '.kehikot', 'opencode', 'places.json'))).toBe(false)
    expect(await here(B, 'off', m.needs)).toEndWith('so nothing was disconnected.')
  })
})

describe('its doors', () => {
  test('/api/here takes no ticket, answers in plain text, and takes only POST', async () => {
    const reply = await answer('POST', '/api/here', new URLSearchParams({ session: 'nope', say: '' }), null, null)
    expect(reply?.status).toBe(200)
    expect(reply?.raw?.type).toStartWith('text/plain')
    expect(String(reply?.raw?.bytes)).toStartWith(SAID)
    expect((await answer('GET', '/api/here', none, null, null))?.status).toBe(405)
  })

  test('/api/here through the module’s own Runs: on screen, running, held → assigned', async () => {
    const p = dir()
    const was = hostCheck.has
    hostCheck.has = async (folder) => folder === p
    try {
      expect((await answer('POST', '/api/showing', none, { page: 'page-iiiiiiii', projectPath: p, key: placeKey(WRITING), kehikkoName: 'writing', onScreen: true }, null))?.status).toBe(403)
      const said = { page: 'page-iiiiiiii', projectPath: p, key: placeKey(WRITING), kehikkoName: 'writing', partNames: ['Methods'], onScreen: true }
      /* Not kept while the page has no feed open: it says it again as its feed opens. */
      expect((await answer('POST', '/api/showing', none, said, TICKET))?.body).toEqual({ ok: true, showing: false })
      expect(theRuns().showingIn(p)).toHaveLength(0)
      const opened = stream('GET', '/api/feed', new URLSearchParams({ ticket: TICKET, page: 'page-iiiiiiii' }), () => {}, null) as { close: () => void }
      expect(opened && 'close' in opened).toBe(true)
      expect((await answer('POST', '/api/showing', none, said, TICKET))?.body).toEqual({ ok: true, showing: true })
      expect(theRuns().showingIn(p)).toHaveLength(1)
      /* A second feed of the same page (a reconnect whose old close arrives late): the late close forgets nothing. */
      const again = stream('GET', '/api/feed', new URLSearchParams({ ticket: TICKET, page: 'page-iiiiiiii' }), () => {}, null) as { close: () => void }
      opened.close()
      opened.close()
      expect(theRuns().showingIn(p)).toHaveLength(1)
      /* The page's last feed closing forgets what it had on screen, with no clock involved. */
      again.close()
      expect(theRuns().showingIn(p)).toHaveLength(0)
      expect((await answer('POST', '/api/showing', none, said, TICKET))?.body).toEqual({ ok: true, showing: false })
    } finally {
      hostCheck.has = was
    }
  })

  test('the skill is served as text, declared for a host that leaves it to this module (installsSkills), and says what it must', async () => {
    const reply = await answer('GET', skillPath('kehikot-here'), none, null, null)
    expect(reply?.status).toBe(200)
    expect(reply?.raw?.type).toBe('text/markdown; charset=utf-8')
    const text = String(reply?.raw?.bytes)
    expect(text).toBe(skillText('kehikot-here')!)
    expect(skillTextIssue(text, 'kehikot-here')).toBeNull()
    const version = skillDeclarations()[0]!.version
    expect(MANIFEST.declares?.skills).toEqual([{ name: 'kehikot-here', summary: expect.any(String), version }])
    expect(MANIFEST.declares?.agentSessions).toEqual({ loadsSkills: true, installsSkills: true, skillPrefix: '/' })
    expect(version).toMatch(/^[0-9a-f]{12}$/)
    /* The conversation is the plugin's tool's to name: no shell, no curl, no id typed by the model. */
    expect(text).toContain('`kehikot_here` tool')
    expect(text).toContain('$ARGUMENTS')
    expect(text).not.toContain('curl')
    expect(text).not.toContain('CLAUDE_SESSION_ID')
    /* Filled in: the origin this process serves on, and its own version for a person to paste back. */
    expect(text).not.toContain(ORIGIN_SLOT)
    expect(text).not.toContain(VERSION_SLOT)
    expect(text).toContain(servedOrigin())
    expect(text).toContain(`[skill ${version}]`)
    expect((await answer('POST', skillPath('kehikot-here'), none, null, null))?.status).toBe(405)
    expect(await answer('GET', '/kehikot/skills/other.md', none, null, null)).toBeNull()
  })

  test('the skill never dead-ends: with no tool it says where /kehikot-here works, and it never runs on its own', () => {
    const text = skillText('kehikot-here')!
    expect(text.startsWith('---\nname: kehikot-here\ndescription: ')).toBe(true)
    expect(text).toContain('If there is no `kehikot_here` tool')
    expect(text).toContain('Never call the tool again on your own')
  })

  test('the template names no port; the text and its version follow the origin the module is on', () => {
    const template = skillTemplate('kehikot-here')!
    expect(template).not.toMatch(/127\.0\.0\.1:\d/)
    expect(template).toContain(ORIGIN_SLOT)
    const usual = fill(template, 'http://127.0.0.1:8130')
    const moved = fill(template, 'http://127.0.0.1:8101')
    expect(moved.version).not.toBe(usual.version)
    expect(moved.text).toContain('http://127.0.0.1:8101')
    expect(moved.text).not.toContain(':8130')
    expect(skillTextIssue(moved.text, 'kehikot-here')).toBeNull()
    const was = servedOrigin()
    try {
      servingAt('http://127.0.0.1:8101')
      expect(skillText('kehikot-here')).toBe(moved.text)
      expect(skillDeclarations()[0]?.version).toBe(moved.version)
    } finally {
      servingAt(was)
    }
    expect(() => servingAt('http://example.com:80')).toThrow()
  })

  test('nothing here installs a skill: no door, no tool, and nothing written to the person’s OpenCode config', async () => {
    for (const path of ['/api/skills', '/api/skill', '/api/install-skill', '/api/skills/install']) {
      expect((await answer('POST', path, none, { name: 'kehikot-here' }, TICKET))?.status).toBe(404)
    }
    const listed = (await answer('POST', '/mcp', none, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, null))?.body as { result: { tools: { name: string }[] } }
    expect(listed.result.tools.map((one) => one.name).filter((name) => /skill|install|assign/.test(name))).toEqual([])
    flushRecord()
    expect(existsSync(join(HOME, '.config', 'opencode'))).toBe(false)
    flushRecord()
    expect(existsSync(join(DATA, 'opencode', 'skills'))).toBe(false)
    flushRecord()
    expect(existsSync(join(HOME, '.claude', 'skills'))).toBe(false)
  })
})
