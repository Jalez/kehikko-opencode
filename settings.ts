import { AGENT_DEFAULTS, agentSettingFields, agentSettingIssue, agentSettingsOf, type AgentSettings } from 'kehikot-agent-kit/serve/settings'
import { KEHIKOT_DIR, settingsDeclarationSchema, type SettingField } from 'kehikot-module-protocol'

import { foldersIssue, foldersOf } from './folders.ts'

/**
 * OpenCode's settings as a host shows them (protocol 2.15.0, `declares.settings`), kept in the
 * project's `.kehikot/opencode/settings.json` — the same file the page's toggle writes, in the same
 * format. Pure; the door is in `doors.ts`, the arguments a setting becomes are `sessionFlags`, the
 * configuration `permissionOf`.
 *
 * Each is the person's (`personOnly`): an agent is refused. Resuming a conversation a restart cut
 * off sends a sentence on the person's account; the model and the agent change what a session does
 * and costs; how often OpenCode asks before it acts is theirs to say.
 *
 * What is NOT a setting here, on purpose: anything that lets OpenCode act without asking where the
 * person's own configuration asks (`--auto`, `permission: "allow"`). The approval choice can only
 * make OpenCode ask more. The one exception is the person's own choice for conversations Kehikot
 * starts for a space ("Permission mode for runs that spaces start", `spaceRunMode`): nobody watches
 * those, so a question stops one for good. Even then nothing is written into the configuration and
 * `--auto` is never passed: the session's plugin answers "once" to a question of the kinds the
 * choice names (`spaceRunRule`), never to a command on `RISKY_COMMANDS`, and a `deny` of the
 * person's is never reached (OpenCode refuses those without asking).
 */

/**
 * "Permission mode for runs that spaces start": the person's own default. No rule: every question is
 * asked as their configuration and the approvals setting say. A conversation the person opens is
 * always run so.
 */
export const SPACE_RUN_YOURS = 'yours'

/**
 * The shell commands a run for a space is never let through without the person, whatever the choice
 * says: they stay a question (the run waits, and its Inbox item says for what). Each is matched against
 * every command OpenCode asks about (its `patterns`: one per command of a line, as it parses them),
 * from the start. Destroying work or history, acting for the person outside the project, and
 * anything with more rights than the person's own.
 */
export const RISKY_COMMANDS: readonly string[] = [
  /* More rights than the person's own. */
  '^(sudo|doas|su)\\b',
  /* Removing a tree by force. */
  '^rm\\b(?=.*\\s-(-recursive|[A-Za-z]*[rR]))(?=.*\\s-(-force|[A-Za-z]*f))',
  /* History rewritten or thrown away. */
  '^git\\s+push\\b.*(\\s--force|\\s-f\\b|\\s--delete\\b|\\s-d\\b|\\s\\+|\\s--mirror\\b)',
  '^git\\s+reset\\b.*\\s--hard\\b',
  '^git\\s+clean\\b',
  '^git\\s+branch\\b.*\\s(-D|--delete\\s+--force|-d\\s+-f)\\b',
  '^git\\s+(filter-branch|filter-repo|update-ref\\s+-d)\\b',
  '^git\\s+checkout\\b.*\\s(--\\s+\\.|\\.)$',
  /* Acting for the person in the world: merging, deleting, publishing. */
  '^(gh|glab)\\s+(pr|mr)\\s+merge\\b',
  '^(gh|glab)\\s+(repo|release)\\s+delete\\b',
  '^(npm|bun|pnpm|yarn)\\s+publish\\b',
  /* The machine itself. */
  '^(chmod|chown)\\s+(-[A-Za-z]*R|--recursive)\\b',
  '^(dd|mkfs(\\.\\w+)?|diskutil|shutdown|reboot|halt|launchctl|crontab)\\b',
  '^(kill|killall|pkill)\\b',
]

/**
 * What a run for a space may be let through without asking, for a choice: the kinds of question
 * (OpenCode's permission names) answered "once", and the commands that stay a question. Null for the
 * person's own default, and for anything else (`settingsOf` reads a value that is no choice as the
 * default before it gets here). `external_directory`, `doom_loop`, a web fetch and every other kind
 * stay a question in every choice.
 */
export function spaceRunRule(mode: string): { mode: string; approve: string[]; risky: string[] } | null {
  if (mode === 'auto') return { mode, approve: ['edit', 'bash'], risky: [...RISKY_COMMANDS] }
  if (mode === 'edits') return { mode, approve: ['edit'], risky: [] }
  return null
}

export type SpaceRunRule = NonNullable<ReturnType<typeof spaceRunRule>>

export const SETTINGS_FILE = `${KEHIKOT_DIR}/opencode/settings.json`

/*
 * The common ones — resume, the model, other folders, the protocol's three — are the agent kit's
 * (`agentSettingFields`), in the one order every agent module uses; the agent and the approvals are
 * OpenCode's own, after the model.
 */
export const SETTINGS: SettingField[] = agentSettingFields(
  {
    resume: 'A conversation a restart stopped mid-turn is told what happened when you open it again, and carries on. Off: it waits for you.',
    model: 'as OpenCode names it: provider/model (for example anthropic/claude-sonnet-5-5). Empty: what your OpenCode config says.',
    folders:
      'Folders outside this project that sessions here may also work in, one absolute path a line: OpenCode is told they are allowed (`permission.external_directory`), so it does not ask before touching them. Edits and commands there still ask as the approvals setting and your config say. Applies when a session starts or restarts.',
  },
  settingsDeclarationSchema.parse([
    {
      key: 'agent',
      label: 'Agent',
      description: 'The OpenCode agent a session starts with (build, plan, or one of yours). Empty: OpenCode’s default.',
      type: 'string',
      default: '',
      personOnly: true,
    },
    {
      key: 'approvals',
      label: 'When OpenCode asks before acting',
      description: 'Your OpenCode config: as it says. Before editing or running commands: OpenCode asks before it edits a file or runs a command, for sessions started here. Neither lets it do anything your config would ask about.',
      type: 'choice',
      choices: [
        { value: 'default', label: 'OpenCode config' },
        { value: 'ask', label: 'Before editing or running commands' },
      ],
      default: 'default',
      personOnly: true,
    },
    {
      key: 'spaceRunMode',
      label: 'Permission mode for runs that spaces start',
      description:
        'For conversations Kehikot starts for a space, never ones you open: nobody watches those, so a question stops one. Auto answers questions about edits and commands, never a risky command (force-push, rm -rf, sudo, merging…), a folder outside the project or what your config denies. A run that only reads stays read-only. Applies when a run starts or resumes.',
      type: 'choice',
      choices: [
        { value: 'auto', label: 'Auto: edits and runs commands without asking; risky ones still ask' },
        { value: 'edits', label: 'Edits only: commands ask as your config says, so it may stall' },
        { value: SPACE_RUN_YOURS, label: 'Your default: asks as your config says, so it may stall' },
      ],
      default: 'auto',
      personOnly: true,
    },
  ]),
)

/** A project's settings for this module: the agent kit's shape, and OpenCode's agent and approvals. */
export interface Settings extends AgentSettings {
  agent: string
  approvals: string
  /** "Permission mode for runs that spaces start" (`spaceRunRule`). */
  spaceRunMode: string
}

export const DEFAULTS: Settings = { resumeCutOff: AGENT_DEFAULTS.resumeCutOff, model: AGENT_DEFAULTS.model, agent: '', approvals: 'default', spaceRunMode: 'auto', folders: [], wakeOnMessages: AGENT_DEFAULTS.wakeOnMessages, actOnMessages: AGENT_DEFAULTS.actOnMessages, remindTurnEnd: AGENT_DEFAULTS.remindTurnEnd }

/**
 * A model as OpenCode takes one: `provider/model`, no spaces, no quotes. Narrower than the kit's model rule
 * (which it is also checked against), since OpenCode names every model by its provider.
 */
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}\/[A-Za-z0-9][A-Za-z0-9._:@/-]{0,79}$/
/** An agent's name: one word. */
const AGENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/** Why `value` cannot be setting `key`, or null: a model is provider/model, an agent one word; then the kit's one check, the folders by `foldersIssue`. */
export function settingIssue(key: string, value: unknown): string | null {
  if (key === 'model' && value !== '' && (typeof value !== 'string' || !MODEL.test(value))) return 'A model is provider/model, as OpenCode names it (for example anthropic/claude-sonnet-5-5).'
  if (key === 'agent' && value !== '' && (typeof value !== 'string' || !AGENT.test(value))) return 'An agent is one word, as OpenCode names it (for example build or plan).'
  return agentSettingIssue(SETTINGS, key, value, foldersIssue)
}

/** Settings off a file, each value the default where the file says nothing it could be; folders by spelling only. */
export function settingsOf(raw: unknown): Settings {
  const out = agentSettingsOf(raw, SETTINGS, foldersOf, DEFAULTS)
  if (settingIssue('model', out.model)) out.model = DEFAULTS.model
  if (settingIssue('agent', out.agent)) out.agent = DEFAULTS.agent
  return out
}

/**
 * The arguments a project's settings give a session started or resumed here: `--model` and
 * `--agent`, OpenCode's own options. Nothing for a setting left at its default — the person's own
 * OpenCode config then decides, as in any terminal.
 */
export function sessionFlags(settings: Settings): string[] {
  const out: string[] = []
  if (settings.model && MODEL.test(settings.model)) out.push('--model', settings.model)
  if (settings.agent && AGENT.test(settings.agent)) out.push('--agent', settings.agent)
  return out
}

/**
 * What of the settings is configuration, for the session's own `opencode.json` (skills.ts): with
 * "Before editing or running commands", `permission.edit` is `ask` and `permission.bash` asks for
 * every command (`{ "*": "ask" }`). Nothing otherwise. OpenCode merges objects key by key, so a
 * command pattern of the person's own (`"git status": "allow"`, `"rm *": "deny"`) is kept beside it.
 * Where the person's config says one word for all of `bash` or `edit` (`"deny"`), this replaces it
 * with asking: the person is asked, never skipped. The project's other folders are allowed as
 * `external_directory` patterns (`<folder>/**`, OpenCode 1's permissions page).
 */
export function permissionOf(settings: Settings): Record<string, string | Record<string, string>> {
  /* The project's other folders (already held to `extraFolders` by whoever passes them): everything under each is allowed. */
  const outside: Record<string, Record<string, string>> = settings.folders.length ? { external_directory: Object.fromEntries(settings.folders.map((folder) => [`${folder}/**`, 'allow'])) } : {}
  return { ...outside, ...(settings.approvals === 'ask' ? { edit: 'ask', bash: { '*': 'ask' } } : {}) }
}
