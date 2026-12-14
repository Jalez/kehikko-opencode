import { MANIFEST_KIND, PROTOCOL, manifestSchema, type Manifest } from 'kehikot-module-protocol'
import pkg from './package.json'
import { SETTINGS } from './settings.ts'
import { EVENTS } from './events.ts'
import { ID, NOTICES } from './ids.ts'
/* This module's introduction (protocol 2.57.0): slides the host shows in its introduction dialog. Also
   read as a file from the repository, so a person can watch it before the module runs or is installed. */
import intro from './intro.json'

/** "How to use" (protocol 2.52.0). Each string one line of plain text. */
export const HELP = {
  summary: 'A terminal holding the OpenCode session that belongs to the place you are on: this project, the space you are in and this kehikko.',
  sections: [
    {
      title: 'What it shows',
      points: [
        'OpenCode itself, in a terminal, for the place on screen: the project, the space picked in the bar and this kehikko.',
        'The footer says what the conversation is doing (Working, Needs you or Finished), how full its context is, and holds Compact and Clear.',
        'In a container too small for a terminal, a tile: a ring for what the session is doing, and its title. Press it to see the session large; Answer replies to a waiting question in your words.',
        'A new conversation it starts for a place becomes that place’s own by itself once you say something in it, at any size, the tile included. A bar says so while nothing is connected yet.',
      ],
    },
    {
      title: 'How to use it',
      points: [
        'Type in the session as you would anywhere. Pick another space or another kehikko, and the session kept for that place opens.',
        'The Conversation chooser in the View menu lists this kehikko’s own conversation and the others here, with what each is doing; choose one to resume it, or New conversation, or Disconnect this conversation.',
        'Type /kehikot-here only in a conversation started elsewhere (a terminal, a background job) to connect it to the kehikko on screen. Copy /kehikot-here, in the footer, copies it for you.',
        'When a session asks you something, or a turn ended, Kehikot’s Inbox tells you. Go to it there brings you to the conversation, at the question where it can; answer it in the session.',
        'The module’s settings in Kehikot hold its choices, such as resuming conversations that a restart cut off.',
      ],
    },
    {
      title: 'What agents can do',
      points: [
        'sessions lists which sessions belong to which place, and whether each is working, waiting for you or finished.',
        'tell_finished says how a turn ended: done, research, or a decision for you, asked in its reply; the Inbox tells you, and you answer in the session.',
        'send_message and read_messages let the sessions in a project write to each other. A message is typed into the receiving session, quoted as its sender’s.',
      ],
    },
    {
      title: 'Rules',
      points: [
        'The session is yours. No agent can type into it as you, start one or end one; another session’s message is typed in marked as theirs.',
        'A message is never typed into a session waiting for your answer, or with something typed and not sent: it waits.',
        'OpenCode keeps its own conversations. Which place each belongs to is kept in the project’s .kehikot folder.',
      ],
    },
  ],
}

/* Written in ids.ts, which the page imports instead of this file; said here for everything else. */
export { ID, NOTICES }

/** Where the host knocks when it has kept a message for a project (`agent.delivery`, protocol 2.96.0). */
export const DELIVER_PATH = '/api/delivery/deliver'

/** How a conversation started outside Kehikot is placed with this module, said to one the host does not know (`agent.delivery`'s `adopt`). */
export const ADOPT = 'Type /kehikot-here in it, when it runs in the folder of a project in Kehikot; from any other folder call set_my_place on the kehikko door.'
/** The module's version: package.json's, the one place it is written. A release is tagged with it. */
export const VERSION: string = pkg.version

/**
 * Where this module would like to answer. Said once, here, and read by `vite.config.ts` and
 * `register.ts`. Modules on this machine sit ten apart; 8130 is past every number Kehikot's
 * official list and this machine's registry give out (8100 is Codex's preference, 8110 and 8120
 * taken or spoken for), and was free when it was chosen.
 *
 * A preference and not a promise: `live.ts` checks a handshake's `Origin` and `Host` against the
 * port this server actually bound, which `vite.config.ts` reads off the listening socket.
 */
export const PREFERRED_PORT = 8130

/**
 * What this app says about itself when a host asks.
 *
 * ## What it is
 *
 * A terminal with one program in it: the OpenCode session (the `opencode` TUI) that belongs to the
 * place the person is looking at. The sibling of the Claude and Codex modules (`kehikot.claude`,
 * `kehikot.codex`), with the same promises: a session belongs to the epic, the parts picked out of
 * it and the kehikko, and moves when any of them does.
 *
 * ## What is declared
 *
 * - **`partless`**, **modes `epic` and `project`** (2.29.0): a conversation is kept for its space —
 *   the open space at any depth, the project itself being the root space — never the kehikko, and
 *   picking sub-spaces makes no other place (protocol 2.133.0, the agent kit's `page/place`). The
 *   same in every agent module.
 * - **`uses: ['activity:report']`** (1.5.0): the whole list of its sessions' states, for the Inbox;
 *   **`uses: ['events:emit']`, `emits: [NOTICES]`** for a host that does not answer the list.
 * - **`uses: ['content:report']`** (protocol 2.179.0): `content.changed` with `topic: 'facts'` and a session's token,
 *   when that session's place or facts move (`FactsPush`, the agent kit's `serve/facts-push`), so the host reads it
 *   once instead of asking every session each minute. A host before 2.179.0 drops both and asks on its clock.
 * - **`uses: ['steps:record']`** (protocol 2.124.0): a conversation started for a step adds each turn to
 *   the step's record with `record.add` (stepRecord.ts): what the agent did, and what the person said where
 *   the module can read it, one summary line each. A host before 2.124.0 does not answer it; nothing is
 *   said and nothing fails.
 * - **`uses: ['view:expand']`** (protocol 2.58.0): in a container too small for a terminal the page
 *   is a tile, and pressing it asks the host to show the container large over the canvas. A host
 *   that does not answer the method is not asked: the tile shows the conversation in place.
 * - **`uses: ['agents:message']`** (protocol 2.41.0): `send_message` and `read_messages` on its door, a thin
 *   adapter over the host's messages between agent sessions, and a session's unread ones in its notes.
 *   A host before 2.41.0 keeps none: the door lists neither tool and the notes say nothing.
 * - **`agentSessions: { loadsSkills: true, installsSkills: true }`** (2.21.0, 2.23.0): it runs
 *   agent sessions and loads the kehikko-bound skills of the modules on a session's kehikko into
 *   them, and it gives its sessions skills itself, where OpenCode reads them: the session's own
 *   configuration folder (`OPENCODE_CONFIG_DIR`, skills.ts). A host routes the kehikko-bound skills
 *   here, tells it which skills it keeps for every conversation (`everywhere`), and installs none of
 *   this module's own skills (written for OpenCode) for Claude Code.
 * - **`skills`**: its own `/kehikot-here`, written for OpenCode (doors.ts adds the list, whose versions
 *   follow the origin it serves on).
 * - **`mcp.as: 'kehikko-opencode'`**: the id would derive `opencode`, the name of the program an
 *   agent is likely to be, and a door called that reads as the agent's own.
 * - **`prompt: false`**: nothing here sends a prompt to anything. The person types.
 * - **`storage: true`**: the page opens a WebSocket to its own origin.
 * - **An MCP door with one tool that reads**: which sessions belong to which place.
 * - **`settings`** (2.15.0): resuming conversations a restart cut off, the model, the agent and
 *   when OpenCode asks before acting — each a person's (settings.ts).
 */
export const MANIFEST: Manifest = manifestSchema.parse({
  kind: MANIFEST_KIND,
  protocol: PROTOCOL,
  id: ID,
  name: 'OpenCode',
  /* The icon a host draws beside the name: a key of the protocol's module icons, the mark of the
     tool this module fronts (`BRAND_MODULE_ICONS`). */
  icon: 'brand:opencode',
  version: VERSION,
  /* The format of `.kehikot/opencode/places.json`. Raise it only in the release
     that first writes data an older release cannot read. */
  dataVersion: 1,
  summary: 'A terminal holding the OpenCode session that belongs to this space and this kehikko.',
  tags: ['agents', 'code'],
  guidance:
    'A person on this canvas has an OpenCode CLI session open in a terminal, kept for exactly the space and the '
    + 'kehikko in front of them. It is theirs: they type in it, and nothing here lets you type into it, '
    + 'start one or end one. Call `sessions` with the project path to see which sessions belong to which place — '
    + 'their first prompt, when each was last active, and whether a running one is working, waiting for its person '
    + 'or finished — before starting work that one of them may already hold. Call `sessions` with `place` to be told '
    + 'in words what a place holds.',
  /* What every agent session on a kehikko with this module is told beside its name and door (protocol
     2.36.0, `sessionNotes`): one line, at most 200 characters, read as the module's words. */
  agentSays: 'The person keeps an OpenCode session for each place here. Call `sessions` before starting work one of them may already hold; you cannot type into one.',
  /* "How to use" (protocol 2.52.0), and the introduction (protocol 2.57.0). */
  help: HELP,
  intro,
  entry: '/app',
  /* What its content belongs to (protocol 2.29.0): one mode per scope, the default first. */
  modes: [
    { id: 'opencode', label: 'OpenCode', scope: 'epic', scopeSays: 'the OpenCode sessions kept for the open space, at any depth' },
    { id: 'opencode-project', label: 'OpenCode (project)', scope: 'project', scopeSays: 'the OpenCode sessions kept for the project itself, its root space' },
  ],
  mcp: {
    url: '/mcp',
    transport: 'http',
    as: 'kehikko-opencode',
    about:
      'Which OpenCode sessions a person keeps for which place, and whether one is working, waiting or finished;'
      + ' tell_finished says how a turn ends: done, a decision, or research.',
  },
  extensions: { emits: [NOTICES], consumes: [] },
  partless: 'A conversation belongs to the space it was started in, at any depth; picking sub-spaces does not make another place.',
  /* Another module may ask for one of a place's conversations to be shown (`view.goto { show }`,
     protocol 2.28.0): a work queue, going to the session that queued a run. See `showStep`. */
  shows: ['agent-session'],
  /* "Research complete" (protocol 2.31.0): a finished turn or subagent that was research names it,
     and the host may give it a sound of its own. A case of `done`; an older host ignores it. See research.ts. */
  events: EVENTS,
  /* Its sessions run in its own process, so a restart of it ends them (protocol 2.33.0): a host does
     not restart it on its own account — an automatic update waits for them to end. */
  holds: ['live-sessions'],
  /* A terminal must not be resized by a hover (protocol 2.42.0): a resize is a SIGWINCH and OpenCode
     redraws its whole screen. The host's focus-mode header and footer come OVER the page instead, and
     the view keeps its last line above them (`kehikot-agent-kit/page/keep-last`). An older host ignores this. */
  reveal: 'over',
  declares: {
    protocol: `>=${PROTOCOL} <${PROTOCOL + 1}`,
    uses: ['events:emit', 'activity:report', 'agents:message', 'view:expand', 'state:keep', 'services:read', 'steps:record', 'spaces:read', 'content:report'],
    /* skillPrefix (protocol 2.149.0): a person runs a skill in OpenCode as `/name`, so an empty module says that command. */
    agentSessions: { loadsSkills: true, installsSkills: true, skillPrefix: '/' },
    storage: true,
    prompt: false,
    settings: SETTINGS,
  },
  health: '/healthz',
  /* Adopting an item with the conversation that worked on it (protocol 2.88.0), called by the host
     only (adopt.ts): which OpenCode conversations worked on a ref, filing one under a place, and a new
     conversation for one of Kehikot's tasks, shown on its own at `view`. */
  services: {
    'conversations.finder': { name: 'OpenCode', program: 'OpenCode', find: '/api/conversations/find', bring: '/api/conversations/bring' },
    /* `stop` (protocol 2.122.0, asked for a module since 2.125.0): a task's conversation is stopped as on a person's End. */
    /* `prepare` (protocol 2.126.0): a conversation that only reads, held to it by OpenCode's own plan agent and denied permissions (`READ_ONLY_PERMISSION` in skills.ts). */
    'agent.tasks': {
      name: 'OpenCode',
      program: 'OpenCode',
      start: '/api/tasks/start',
      view: '/app?session={session}',
      stop: '/api/tasks/stop',
      /* `folder` (protocol 2.117.0): a task runs in the space's worktree it was sent, and is resumed there (the kit's `serve/folder`). */
      takes: ['folder', 'prepare'],
      reads: 'OpenCode runs the plan agent with editing and every shell command denied in its own session configuration, for its subagents too, on every start and resume; its Kehikot doors list it only tools that read.',
    },
    /* Messaging is the host's (protocol 2.96.0); this module delivers to its conversations and places an outside one (`/kehikot-here`). */
    'agent.delivery': { name: 'OpenCode', program: 'OpenCode', deliver: DELIVER_PATH, adopt: ADOPT },
  },
})
