import { defineSteps } from 'kehikot-agent-kit/behaviour/gherkin'

import type { SecurityWorld } from './security-world.ts'

/**
 * The steps of the security features (`launch-key`, `placement`, `edit-guards`), played in `SecurityWorld`. What
 * they held was the unit tests deleted in #112: `launch-secret`, `host-services`, `here`, `door-agrees` and
 * `edit-guards`.
 */

const has = (text: string, part: string, what: string) => {
  if (!text.includes(part)) throw new Error(`${what}: expected it to say ${JSON.stringify(part)}, it says ${JSON.stringify(text.slice(0, 400))}`)
}
const status = (w: SecurityWorld, want: number, what: string) => {
  if (w.said?.status !== want) throw new Error(`${what}: expected ${want}, got ${w.said?.status} ${JSON.stringify(w.said?.text.slice(0, 300))}`)
}

export const securitySteps = defineSteps<SecurityWorld>((define) => {
  /* The launch key */
  define('Kehikot started the module with a launch key', (w) => w.kehikotStartsWithKey())
  define('a program on this computer asks the module for its tools without the key', (w) => w.asksForTools(false))
  define('it asks again with the key', (w) => w.asksForTools(true))
  define('it is refused for want of the key: {string}', (w, words) => {
    status(w, 401, 'the ask without the key')
    has(w.said!.text, String(words), 'the refusal')
  })
  define('the module’s tools are listed', (w) => {
    status(w, 200, 'the ask with the key')
    has(w.said!.text, '"tools"', 'the answer')
  })
  define('the module writes the doors Kehikot hands a conversation', (w) => w.writesDoors())
  define('every door names the launch key for OpenCode to fill in, and the file holds no key', (w) => w.doorsNameKey())
  define('only the person can read the file they are written in', (w) => w.doorsOnlyThePersons())

  /* Kehikot's services */
  define('a conversation {string} filed under no space', (w, title) => w.unplaced(String(title)))
  define('a conversation {string} filed under {string}', (w, title, space) => w.placedIn(String(title), String(space)))
  define('a caller with no pass from Kehikot asks the module to file {string} under {string}', (w, title, space) => w.brings(String(title), String(space), 'nobody'))
  define('another module asks the module to file {string} under {string}', (w, title, space) => w.brings(String(title), String(space), 'another module'))
  define('a caller with a pass Kehikot did not mint asks the module to file {string} under {string}', (w, title, space) => w.brings(String(title), String(space), 'an unminted pass'))
  define('Kehikot asks the module to file {string} under {string}', (w, title, space) => w.brings(String(title), String(space), 'Kehikot'))
  define('a caller with no pass from Kehikot asks the module which conversations worked on a change', (w) => w.finds('nobody'))
  define('it is refused as forbidden', (w) => status(w, 403, 'the call'))
  define('{string} is filed under {string}', async (w, title, space) => {
    const filed = w.filedUnder(String(title))
    if (filed !== String(space)) throw new Error(`${title} is filed under ${JSON.stringify(filed)}, not ${space}`)
  })
  define('{string} is filed under no space', async (w, title) => {
    const filed = w.filedUnder(String(title))
    if (filed !== null) throw new Error(`${title} is filed under ${filed}`)
  })
  define('the module answers that it is elsewhere', (w) => {
    status(w, 200, 'bring')
    const outcome = (JSON.parse(w.said!.text) as { outcome?: string }).outcome
    if (outcome !== 'elsewhere') throw new Error(`bring answered ${JSON.stringify(outcome)}: ${w.said!.text}`)
  })

  /* /kehikot-here */
  define('the person has {string} on screen', (w, space) => w.onScreen(String(space)))
  define('OpenCode runs {string} in the project', (w, title) => w.runsIn(String(title)))
  define('a conversation {string} that OpenCode does not list, and no project has a record of', (w, title) => w.stranger(String(title)))
  define('{string} types /kehikot-here', (w, title) => w.typesHere(String(title)))
  define('{string} types /kehikot-here in a folder Kehikot does not hold as a project', (w, title) => w.typesHere(String(title), false))
  define('it is told: {string}', (w, words) => has(w.said!.text, String(words), 'what /kehikot-here said'))

  /* Messaging */
  define('{string} and {string}, two conversations the module launched in {string} and {string}', async (w, one, two, space, other) => {
    await w.launchedIn(String(one), String(space))
    await w.launchedIn(String(two), String(other))
  })
  define('{string} sends a message giving the key of {string}', (w, title, other) => w.sendsWithKeyOf(String(title), String(other)))
  define('the message is sent as {string}', (w, title) => {
    const as = w.sentAs()
    if (as !== String(title)) throw new Error(`the message was sent as ${JSON.stringify(as)}: ${w.said?.text}`)
  })

  /* Edit guards */
  define('the project is a git repository with a worktree {string}', (w, name) => w.repository(String(name)))
  define('a module on the kehikko refuses edits in a main checkout: {string}', (w, why) => w.guardedBy(String(why)))
  define('the module started {string} in {string}', (w, title, space) => w.startedIn(String(title), String(space)))
  define('{string} uses {word} on {string} in the main checkout', (w, title, tool, file) => w.edits(String(title), String(tool), String(file), 'the main checkout'))
  define('{string} uses {word} on {string} by a path relative to the main checkout', (w, title, tool, file) => w.edits(String(title), String(tool), String(file), 'the main checkout', true))
  define('{string} uses {word} on {string} in the worktree {string}', (w, title, tool, file, worktree) => w.edits(String(title), String(tool), String(file), `the worktree ${worktree}`))
  define('{string} uses {word} on {string} outside any checkout', (w, title, tool, file) => w.edits(String(title), String(tool), String(file), 'outside any checkout'))
  define('the edit is refused: {string}', (w, words) => {
    status(w, 403, 'the edit')
    has(w.said!.text, String(words), 'the refusal')
  })
  define('the edit goes through', (w) => status(w, 200, 'the edit'))
})
