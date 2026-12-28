import { securityStepsFor } from 'kehikot-agent-kit/behaviour/security-steps'
import type { SecurityWorld } from './security-world.ts'

export const securitySteps = securityStepsFor<SecurityWorld>('/kehikot-here', define => {
  define('the module writes the doors Kehikot hands a conversation', (w) => w.writesDoors())
  define('every door names the launch key for OpenCode to fill in, and the file holds no key', (w) => w.doorsNameKey())
  define('only the person can read the file they are written in', (w) => w.doorsOnlyThePersons())

  define('OpenCode runs {string} in the project', (w, title) => w.runsIn(String(title)))
  define('a conversation {string} that OpenCode does not list, and no project has a record of', (w, title) => w.stranger(String(title)))
  define('{string} uses {word} on {string} in the main checkout', (w, title, tool, file) => w.edits(String(title), String(tool), String(file), 'the main checkout'))
  define('{string} uses {word} on {string} by a path relative to the main checkout', (w, title, tool, file) => w.edits(String(title), String(tool), String(file), 'the main checkout', true))
  define('{string} uses {word} on {string} in the worktree {string}', (w, title, tool, file, worktree) => w.edits(String(title), String(tool), String(file), `the worktree ${worktree}`))
  define('{string} uses {word} on {string} outside any checkout', (w, title, tool, file) => w.edits(String(title), String(tool), String(file), 'outside any checkout'))
})
