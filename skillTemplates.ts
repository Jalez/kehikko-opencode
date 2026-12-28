import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { hereSkill, type ConvertedSkill, frontOf, formatSkill } from 'kehikot-agent-kit/serve/skill-templates'
import { join } from 'node:path'
import { PREFERRED_PORT } from './manifest.ts'

/**
 * A session's own folder — everything an OpenCode session started here is given for its one
 * process — and the skills in it, in OpenCode's own format.
 *
 * ## One folder per session: `OPENCODE_CONFIG_DIR`
 *
 * OpenCode reads the folder `OPENCODE_CONFIG_DIR` names as one more configuration folder, after the
 * person's global one and the project's `.opencode` folders (anomalyco/opencode
 * `config/paths.ts`, `config/config.ts`, read at v1.19.5): its `opencode.json` is merged over
 * theirs, its `plugins/*.js` are loaded, its `skills/<name>/SKILL.md` are found. So a session is
 * started with a folder of its own (`sessionKit`), 0700 in this user's temporary folder, holding:
 *
 *     opencode.json          the kehikko's MCP doors (`mcp`), and the skills only the person runs (`permission.skill`)
 *     plugins/kehikot.js     the plugin: state, the told notes, `kehikot_here` (plugin/opencode/kehikot.js)
 *     skills/<name>/SKILL.md the skills of the session's kehikko, and the ones the person wrote for it
 *     kehikot/               what the plugin reads: the place token, this module's origin and registration, Kehikot's stable address for it
 *     .gitignore             written here so that OpenCode does not
 *
 * The folder itself is made read-only (0500) once written: OpenCode installs `@opencode-ai/plugin`
 * into every configuration folder it can write to, which would fetch from npm; one it cannot write
 * to it leaves alone (`Npm.install`, `canWrite`). The plugin needs nothing installed. `kehikot/`
 * inside stays the module's to write (what the session was told). The folder is removed when the
 * session ends (`removeKit`). Nothing in the person's own OpenCode configuration is written, and no
 * skill is installed anywhere another session reads: unlike Codex, OpenCode has a per-run skills
 * folder.
 *
 * ## OpenCode's skills, as found (v1.19.5, its docs and its source)
 *
 * A skill is a folder with a `SKILL.md` whose front matter has `name` (lowercase words joined by
 * dashes, the folder's name) and `description` — the open agent-skills format, the same as Claude
 * Code's. OpenCode lists every skill it finds in the description of its `skill` tool, which the
 * model calls to load one, AND makes each a slash command (`/name`, `command/index.ts`): typed by
 * the person, the skill's text is the prompt, with `$ARGUMENTS` and `` !`command` `` lines filled in
 * exactly as Claude Code fills them. A skill found later in the folder order wins a name, so this
 * folder's skills win over the person's `~/.claude/skills` of the same name (OpenCode reads that
 * folder too) for this one session. `permission.skill: { <name>: "deny" }` hides a skill from the
 * model's `skill` tool; its `/name` command still works for the person.
 *
 * ## Which skills
 *
 * First the skills the person wrote for the session's kehikko (protocol 2.53.0, `kehikkoSkills` in
 * the host's answer), written as the host handed them: a name the person chose is theirs. Then this module's own (`kehikot-here`), every skill of every module on the session's kehikko (those
 * whose door the host gave it), read at that module's origin, and the skills the host keeps for
 * every conversation (`everywhere`, protocol 2.23.0). A kehikko-bound skill (protocol 2.12.0,
 * `needs`) only when every need is met by a module on the kehikko — judged on their manifests
 * (protocol 2.21.0). The first to offer a name keeps it.
 *
 * ## Written for Claude Code, given to OpenCode
 *
 * The modules' skills are written for Claude Code. What differs (`forOpenCode`):
 * `${CLAUDE_SESSION_ID}` becomes `$KEHIKOT_OPENCODE_SESSION`, which the plugin puts in the
 * environment of every command OpenCode runs (`shell.env`, and the process's own for a skill's
 * `` !`command` `` lines); `disable-model-invocation: true` becomes a `deny` for the model; and the
 * text gets one note for when the model loads it itself, which fills in neither `$ARGUMENTS` nor
 * `` !`command` ``. Claude Code's own front matter (`allowed-tools`, `argument-hint`, …) goes.
 */

/** This module's own skill templates: `plugin/skills/<name>/SKILL.md`, with the origin filled in. */
export const PLUGIN_DIR = join(import.meta.dirname, 'plugin')
/** The plugin a session is given (`plugins/kehikot.js` in its folder). */
export const PLUGIN_FILE = join(PLUGIN_DIR, 'opencode', 'kehikot.js')

export { ORIGIN_SLOT, VERSION_SLOT } from 'kehikot-agent-kit/serve/skill-templates'

const templates = hereSkill(PREFERRED_PORT, 'Type /kehikot-here in an OpenCode conversation to assign that conversation to the kehikko on screen in Kehikot.', {
  read: name => readFileSync(join(PLUGIN_DIR, 'skills', name, 'SKILL.md'), 'utf8'),
  sha256: text => createHash('sha256').update(text).digest('hex'),
  onOrigin: origin => { served = origin },
})
export const { serveFrom, skillTemplate, fill, skillText, skillDeclarations, skillAt, isSkillPath } = templates
export let served = templates.servedOrigin()

export type OpenCodeSkill = ConvertedSkill

const LOADED_COMMAND = /^!`([^`]+)`\s*$/m

/** The variable the plugin sets to the conversation's own id, for every command OpenCode runs. */
export const SESSION_VARIABLE = 'KEHIKOT_OPENCODE_SESSION'

/**
 * A skill written for Claude Code, as OpenCode is given it (see "Written for Claude Code, given to
 * OpenCode" above). Pure. A text that has none of Claude Code's own syntax is the same text with
 * OpenCode's front matter.
 */
export function forOpenCode(text: string, name: string): OpenCodeSkill {
  const { fields, body } = frontOf(text)
  const implicit = fields.get('disable-model-invocation')?.toLowerCase() !== 'true'
  const description = (fields.get('description') ?? '').slice(0, 1000) || `The ${name} skill.`
  const said = body.replaceAll('${CLAUDE_SESSION_ID}', `$${SESSION_VARIABLE}`)
  const notes: string[] = []
  if (LOADED_COMMAND.test(said)) notes.push(`A line \`!\`command\`\` is run by OpenCode when the person types \`/${name}\`, and its output stands in its place. If you loaded this skill yourself and see such a line, run that command first with your shell tool and read its output as what stands there.`)
  if (said.includes('$ARGUMENTS')) notes.push(`\`$ARGUMENTS\` is whatever the person wrote after \`/${name}\` (OpenCode fills it in when they type the command; nothing, when they wrote nothing).`)
  if (!implicit) notes.push(`Only the person runs this skill, by typing \`/${name}\`. Never use it on your own.`)
  return formatSkill({ name, description, implicit }, 'OpenCode', said, notes)
}
