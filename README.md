# OpenCode

A terminal holding the [OpenCode](https://opencode.ai) session (`opencode`, anomalyco/opencode,
formerly sst/opencode) that belongs to the place you are looking at.

Port **8130**. `kehikot.opencode`. The sibling of the Claude and Codex modules (`kehikot.claude`,
`kehikot.codex`): the same record, page, doors and promises, with `program.ts` answering for
OpenCode and one plugin (`plugin/opencode/kehikot.js`) standing where Codex's hooks stand.
Everything here was read against OpenCode **1.19.5** (its source and the docs at opencode.ai) and
tested with a stand-in CLI that loads the real plugin. **OpenCode was not installed on the machine
this was built on, and no model provider was called**: nothing here has been run against the real
binary yet (see "Not yet done").

```bash
bun install
./run.sh             # or: PORT=8130 ./run.sh
```

Then put it on a kehikko. Opened on its own (<http://127.0.0.1:8130/app>) it says nothing is
framing it: a session belongs to a project, and only a host says which.

---

## What it does

- **A session per place.** A place is project + space + kehikko (a space is what was an epic and its parts; the older words are still read). Opening the
  module there shows OpenCode's own TUI in a terminal: the place's conversation, resumed by id
  (`opencode --session <id>`), or a new one. The conversation chooser lists this kehikko's conversations;
  OpenCode's own `/sessions` and `/new` (`/clear`) work in it, and the record follows (the plugin
  names the conversation every prompt is in).
- **After a restart**, the space reopens its attached conversation by ID. If it cannot
  be restored, retry or disconnect the stale attachment from the space. This keeps
  the conversation history in OpenCode. If several conversations are attached,
  choose which to keep before opening the terminal.
- **One conversation chooser**, as in the Codex module: the View menu holds one chooser labelled with the
  conversation on screen ("Conversation: Fix login bug"), with this kehikko's own and the other
  conversations here under their headings, each with what it is doing in words and when it was last
  active, then "New conversation" and "Disconnect this conversation". Nothing from another place, and no
  Go menu. Not confirmed, and no agent may press any of them. A disconnected conversation stays off every place until a person connects it again, and `/kehikot-here off` disconnects the conversation it is typed in.
- **One conversation per space.** A space opens its **own** conversation, and never another (the agent kit's
  `page/open-step`): not the one last open there, and never a run Root started in it. Runs are listed at their
  space while they work and leave it by themselves once they end done and idle (`record/runs`); the session stays in
  OpenCode. When a space holds other conversations that will not leave by themselves, the module says so in the
  Inbox, and a strip above the conversation lists them with a **Delete** beside each. Delete asks once and names
  what is lost; it is refused while that conversation is working or waiting for you, and for the space's own.
  OpenCode has no session-delete command this module may use and it never writes to OpenCode's database, so Delete
  only takes the conversation off the space and says where OpenCode keeps it (its database file).
- **Filed with no command.** A conversation started here is filed under its place at its first
  prompt and is that kehikko's own when the kehikko had none. That holds at any container size: in a box too small for a terminal the session is started behind
  the tile all the same, so the tile shows a real one. Until it is spoken to, the bar above it says
  so ("A new OpenCode conversation: it becomes this kehikko's own…") rather than that nothing is
  connected; `/kehikot-here` is only for a conversation started elsewhere.
  Typed in a conversation, `/kehikot-here` assigns it to the kehikko on screen (or `kehikko: <key>`).
- **It knows where it is.** At its first prompt — and the first after a compaction — a session is
  told its place, one line per module on the kehikko (name, door, its `agentSays` or summary, its
  skills), the installed modules absent from this kehikko that say something there, and its own
  skills; at later prompts only what changed. The words are the protocol's (`sessionNotes`), word
  for word what a Claude or Codex conversation on the same kehikko is told (tested equal). The
  plugin adds them to the prompt as a synthetic text part, which the model reads and the TUI does
  not show as typed. *What this conversation was told* (Run menu) shows them to the person.
- **The kehikko's MCP doors** — the host's and each module's, each carrying the conversation's
  place token — are remote MCP servers in the session's own `opencode.json`, for that one process.
- **Skills, as OpenCode commands.** `/kehikot-here`, the skills of every module on the kehikko
  (kehikko-bound ones only when what they need is there) and the skills the host keeps for every
  conversation, in the session's own `skills/` folder: each is a `/name` command and a skill the
  model can load with its `skill` tool. A person-only skill is denied to the model
  (`permission.skill`) and stays typeable. Claude Code skills are translated lightly
  (`forOpenCode`): OpenCode runs `` !`command` `` lines and fills `$ARGUMENTS` for a typed command
  as Claude Code does; `${CLAUDE_SESSION_ID}` becomes `$KEHIKOT_OPENCODE_SESSION`, which the plugin
  sets for every command OpenCode runs.
- **Working, needs you, finished**, from OpenCode's own bus as the plugin hears it, in the Inbox
  (`activity.set`) and the conversation chooser, with a notice when a session nobody is looking at needs its
  person or finishes. "Needs you" is an approval (`permission.asked`) or a question
  (`question.asked`) in a conversation that has had a turn and that the person has not had on
  screen since — including one a subagent is waiting on. Never an empty conversation at its
  prompt; `since` stays put while the state does; an item the person opens (`onOpened`) shows its
  session.
- **Research complete** (event `research-complete`, sound "answer"): the agent says so with
  `tell_finished`, or a subagent finishes that is OpenCode's `explore` agent or whose task reads as
  research (the task tool's child session, `session.created` with a `parentID`).
- **How a turn ended** (protocol 2.55.0, `turnEnd`), applied when the plugin says `Stop`: an agent
  can ask a question with `tell_finished({ event: "needs-decision", label, choices })`.
  Each question keeps its own Inbox item and optional choices across tasks and restarts.
  Answer that item or use its code in chat with `reply CODE answer`, `cancel CODE` or
  `supersede OLD NEW` to confirm a newer question replaces the older one.
  The plugin forwards these commands to the local module. The session record retains answers.
  **Go to it** (`opened.go`)
  lands on the question once the conversation is on screen (`kehikot-agent-kit/page/land-on`: the
  foot of the screen for a question drawn now, else the decision's last line searched for in the
  scrollback, else "Opened the conversation; the question is further up." — unverified whether an
  older question OpenCode drew full-screen is reachable), answers the host once, and keeps a held
  key out of the session (`keyGate`); nothing is typed. `done` or `research-complete` is `done`; a turn
  that declared nothing is `attention`, "Stopped without finishing" (the plain finished item when
  the person watched it stop, or interrupted it with Esc). Not ported from the Claude module:
  OpenCode reports nothing set up to wake a session at a turn's end (no background-task or
  scheduled wake-up count), has no refusal of its own (a permission is asked of the person, and a
  `deny` rule is theirs), and its `session.idle` is a bus event a plugin cannot hold back, so a
  stall cannot be sent back.
- **The reminder after a stall** (protocol 2.56.0, `shouldRemind`, `remindStalls` in live.ts): in
  place of sending a stall back, the protocol's one fixed line (`TURN_REMINDER`) is typed at the
  session's idle prompt 20 s after its turn ended undeclared — once a turn, never twice without a
  prompt of the person's between, never when they typed or sent anything since, never into a
  question on screen. Behind the person's **Remind the agent to say how its turn ended** (on by
  default) and **Messages wake an idle session**. What the agent then declares replaces the stall.
- **Interrupted work.** A conversation a restart cut off mid-turn is a "needs you" line, and —
  unless "Resume conversations cut off by a restart" is off — is sent one sentence when its place
  is next opened (by the plugin, through OpenCode's own client: the TUI takes no prompt beside
  `--session`). The line goes once the person is in the conversation after it: typing here, or it going to work more than 30 seconds later, wherever it runs. Only a conversation whose process this module held can be cut off: one running in another process runs on through a restart.
- **The context meter** under the session: the window in use and where OpenCode compacts, the
  model, and **the cost** (OpenCode's own sum, from its database) — more than Codex gives. With
  **Compact** (`/compact`) and **Clear** (`/clear`) typed only on a person's press, only while
  OpenCode waits at its prompt.
- **The footer.** In an app that draws module footers (protocol 2.38.0, `kehikot.footer`), the
  context meter, the model, **Compact** and **Clear** (Clear with the app's confirm, neither for
  agents) and the notes along the bottom — folder renamed, modules changed, session ended, install
  failed, each with its button as a run (and the install log as a toggle) — are declared as footer
  items (`src/view/footer.ts`) and the page draws none of its own. Any other app gets no footer and
  the page draws its own line and rows as before.
  The footer leads with the conversation on screen — what it is doing (**● Working**, **◆ Needs
  you**, *warn*, **○ Finished**), its title and what it is besides this module's own (*background*,
  *copy*), said in the chooser only as *(running elsewhere)* — so a container folded to its header
  and footer still says what is going on. The strips the page drew above the terminal are the
  footer's too: "No conversation is connected…" with **Copy /kehikot-here** beside it, a run the app
  copies inside the person's click (`copy`, protocol 2.40.0; an app that does not copy keeps the
  page's own bar, where the click is), and "Disconnected …" with **Dismiss**. The header keeps only
  what sets the module up or starts something: the conversation chooser (with New conversation and
  Disconnect this conversation in it), Make own, What this conversation was told, and the settings toggles.
- **Settings**: resume cut-off conversations; the model (`--model provider/model`); the agent
  (`--agent`); other folders sessions may work in (`permission.external_directory`, checked folder by
  folder); "Before editing or running commands" (`permission.edit: ask`, `bash: { "*": ask }`);
  "Permission mode for runs that spaces start" (below). Each a person's. None but the last can make
  OpenCode ask less, and that one only in conversations Kehikot starts for a space.
- **Runs that spaces start** (`start_in_space`, a plan's step: `agent.tasks`'s `start`): nobody
  watches them, so a permission question would stop one for good. "Permission mode for runs that
  spaces start" (`spaceRunMode`, person-only): **Edits only** (the default) answers "once" to
  OpenCode's questions about edits (`edit`: edit, write, patch) and to nothing else; **Your default**
  answers nothing. A shell command is NEVER answered, in any choice (the plugin holds that itself,
  `ANSWERABLE`): every one still asks, the run waits, and its Inbox item says "waiting for your
  permission to use bash: …" — the questions the "Before editing or running commands" setting adds
  included (its edit questions are answered with Edits only, its commands are not). An older "auto"
  or any other value in the file reads as Edits only. The session's own plugin does the answering, through
  OpenCode's own reply (`POST /session/:id/permissions/:id`, deprecated but served at v1.19.5), from
  `kehikot/space-run.json` in the session's folder, written only for a conversation `startTask`
  started (`task` in the record, kept through `follow`), at every start and resume, and never for
  one that only reads. A folder outside the project (`external_directory`), a repeated call
  (`doom_loop`), a web fetch and anything the person's config denies (OpenCode refuses those
  without asking anybody) stay theirs; the Inbox item then says what the run waits for. Nothing is
  written into the configuration, and `--auto` is never passed: OpenCode's own `--auto` "auto-approve[s]
  permissions that are not explicitly denied (dangerous!)" (its `run --help`), with nothing checked,
  and its permission config cannot lift the person's `ask` without risking their `deny` (objects are
  merged key by key, the last matching rule wins, and a `"*"` added after their patterns would win
  over them). A copy that loads no plugin from the session's folder is given nothing, and the log says so.
- **`sessions`**, an MCP tool that reads, and **`tell_finished`**.
- The manifest says `scope: kehikko`, `holds: ['live-sessions']`, `shows: ['agent-session']`,
  `events` (research complete), `agentSays`, `agentSessions: { loadsSkills, installsSkills }`, and
  every session runs with `personEnv` (the person's `bun` and `node`, never the host's).

## What OpenCode supports, as found

Read in its source (anomalyco/opencode at `v1.19.5`), `opencode --help` as its yargs builders
write it, and opencode.ai/docs (CLI, server, config, plugins, skills, MCP servers, commands).

| | OpenCode 1.19.5 |
|---|---|
| **Install** | `curl -fsSL https://opencode.ai/install \| bash` (into `~/.opencode/bin`; adds that to shell files unless `--no-modify-path`), `brew install anomalyco/tap/opencode`, `npm i -g opencode-ai` (a Node launcher in front of `opencode-<platform>-<arch>/bin/opencode`). The installer and tap install OpenCode 1; OpenCode 2 (`@opencode/cli`, `opencode-v2` tap, v2.2.x) is a separate line, not checked. |
| **Sessions** | The TUI: `opencode [--session <id>] [--continue] [--fork] [--model p/m] [--agent a] [--prompt …]`. Ids are `ses_…`, chosen by OpenCode at the first prompt. `--prompt` is only taken on the home screen (a new session). `opencode run [msg]` is non-interactive (`--format json` for raw events, `--attach <url>`); `opencode session list --format json`. Everything is kept in one SQLite database, `~/.local/share/opencode/opencode.db` (`OPENCODE_DB`); no transcript files, no lock per session. |
| **Server / API** | `opencode serve` (HTTP, OpenAPI at `/doc`, basic auth with `OPENCODE_SERVER_PASSWORD`): sessions, `prompt_async`, `/session/status`, permission replies, `/tui/*` to drive a TUI, SSE `/event` and `/global/event`. The TUI runs the same server in a worker; with `--port` it listens. |
| **Per-run config** | `OPENCODE_CONFIG_DIR` is one more configuration folder, read after the person's global one and the project's `.opencode`: its `opencode.json` is merged over theirs, its `plugins/`, `skills/`, `commands/`, `agents/` are loaded. Also `OPENCODE_CONFIG` (a file) and `OPENCODE_CONFIG_CONTENT` (inline JSON). OpenCode `npm install`s `@opencode-ai/plugin` into any config folder it can write to, and writes a `.gitignore` there. |
| **MCP** | `mcp.<name> = { type: "remote", url, headers?, oauth?, enabled }` or `{ type: "local", command: [...] }`; tools are `<name>_<tool>`. |
| **Plugins** | JS/TS modules in `plugins/`; every export is a plugin `({ client, project, directory, worktree, serverUrl, $ }) => hooks`. Hooks: `event` (the whole bus), `chat.message` (can add parts to a prompt), `chat.params` (sees the model, its `limit`), `tool.execute.before/after`, `shell.env`, `permission.ask`, `command.execute.before`, `experimental.chat.system.transform`, `experimental.session.compacting`, and `tool` (custom tools, whose `execute` gets the `sessionID`). |
| **Skills / commands** | Skills: `SKILL.md` with `name` (`^[a-z0-9]+(-[a-z0-9]+)*$`, the folder's name) and `description`, found in `.opencode/skills`, `~/.config/opencode/skills`, `.claude/skills`, `~/.claude/skills`, `.agents/skills`, `~/.agents/skills` and every config folder; listed in the `skill` tool and each also a `/name` command. Commands: `commands/*.md` or `command` in config, with `$ARGUMENTS`, `$1…`, `` !`cmd` `` and `@file`. `permission.skill.<name>: deny` hides a skill from the model. Agents: `agents/*.md` or `agent`. |
| **State** | Bus events: `session.status` (`idle`/`busy`/`retry`), `session.idle`, `permission.asked`/`replied`, `question.asked`/`replied`/`rejected`, `session.error` (`MessageAbortedError` for Esc), `session.compacted`, `session.created` (`parentID` for a subagent), `message.updated`. |
| **Usage / cost** | Each assistant message: `tokens { input, output, reasoning, cache { read, write } }`, `cost` (USD, from the model catalog), `providerID`/`modelID`. The session row sums `cost` and tokens. `opencode stats`. It compacts at the model's window less the room for an answer (`compaction` in config). |
| **Environment** | `OPENCODE_*` variables (`OPENCODE_PERMISSION`, `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS`, …). No variable names the session in a command; a plugin's `shell.env` can. |

## The Codex module, feature by feature

| Codex 0.6.1 | OpenCode 0.1.0 | how |
|---|---|---|
| Terminal sessions in the container, a reload reconnects to the same screen | **done** | the same server-owned runs and headless screen |
| Sessions filed per place, auto-assigned, the kehikko's own | **done** | the plugin names the conversation at its first prompt (OpenCode chooses the id) |
| Resume after restarts | **done** | `--session <id>` when the place is next opened; sessions end with this module (`holds: live-sessions`) |
| A conversation open in another process | **adapted, weaker** | OpenCode holds no lock per conversation. `ps` shows `opencode` processes started with `--session <id>`; one started without an id and moved to a conversation since is not seen |
| Per-session MCP doors | **done, better** | `mcp` in the session's own `opencode.json` (0600), not on the command line |
| Skills per session, kehikko-bound by `needs` | **done, simpler** | OpenCode has a per-run skills folder, so nothing is installed user-wide (Codex installs into `~/.agents/skills` and switches others off) |
| The skills the person wrote for a kehikko | **done** | written into the session's own `skills/`, first, as the host handed them; one added or changed while it runs is said at the next prompt, to read with `kehikko_skills` |
| `/kehikot-here` | **adapted, better** | the plugin's `kehikot_here` tool (it receives the session id) posts with the run's secret; no shell, no curl, no approval. Only in conversations this module started |
| Session notes from `sessionNotes`, changes at the next prompt | **done** | `chat.message` adds them as a synthetic part; full again after `session.compacted` |
| What this conversation was told | **done** | same View item and panel |
| Guards of the modules placed on the kehikko (protocol 2.61.0; edit guards 2.80.0) | **done, every kind** | the plugin's `tool.execute.before` on every tool the protocol's table holds for OpenCode (`bash`, and `edit`, `write`, `multiedit`, `patch`; the list and the args to send are written to the session's `kehikot/tools.json`), the session's own and every subagent's, asks `POST /api/guard`, which decides with the protocol's `checkToolCall`; an edit in a refused place throws with the module's reason; a rewrite sets `args.command` (OpenCode runs, and asks permission for, the very args the hook leaves), a deny throws (the tool's error is the module's reason). OpenCode's bash tool waits for its command and kills it at its timeout, so a rewrite is handed off: `KEHIKOT_DETACH=1 KEHIKOT_PLACE=<the session's place token>` goes in front, and a queued run returns at once with its id and is told to the session when it ends (`kehikot-queue run --detach`). The note for a rewrite goes before the command's output (`tool.execute.after`). `KEHIKOT_DIRECT=1` escapes. Guards kept 30 s per session (and in the session's folder), refreshed at each prompt. While Kehikot restarts the plugin asks Kehikot's stable address for this module (`/m/kehikot.opencode`), then the registration, then the origin, again every second for up to 20 s (no connection, 502, 503 — the module answers 503 when the host is away and nothing is kept), then lets the command run and tells the agent before its output that it ran unguarded; a five-minute marker stops later commands waiting again. OpenCode puts no time limit on a plugin hook (`Plugin.trigger`, v1.19.5) |
| What a subagent is told (protocol 2.61.0) | **done** | at a child session's first prompt the plugin's `chat.message` adds `subagentNotes` (place, modules, guards) as a synthetic part, as for the session's own notes |
| Working / needs you / finished, notices, Inbox rules | **done** | OpenCode's bus through the plugin. A permission asked by a subagent is "needs you" on its conversation |
| Research complete, sound "answer" | **done** | `tell_finished`, or a finished `explore` subagent / research task |
| How a turn ended: done, a decision, a stall | **done, fewer** | `tell_finished` and `Stop`; no pause (no wake count), no refused action, no sending a stall back: OpenCode reports none of them |
| Interrupted work after a restart | **done** | the plugin sends the sentence via `client.session.promptAsync` |
| Context meter | **done, more** | from `message.updated` and `chat.params`; **cost** from OpenCode's own sum. Before the first answer in this process a resumed conversation has no window figure |
| Compact and Clear | **done** | `/compact`, `/clear` |
| Settings | **adapted** | model, agent, ask before editing/commands; no reasoning-effort setting (OpenCode's `--variant` is only on `run`) |
| `personEnv`, ready-built, `run.sh` stamp | **done** | |
| Install helper | **done** | Homebrew tap when Homebrew is here, else the vendor installer with `--no-modify-path`; never sudo |
| Icon | **adapted** | `lucide:message-square-code`: the protocol has no OpenCode mark |
| Sessions started outside Kehikot (`sessions` lists them, Connect) | **done** | read from OpenCode's database |
| Adopting an item with its conversation (protocol 2.88.0: `conversations.finder`, `agent.tasks`) | **done, weaker finding** | host-only routes (`vouchHost`, adopt.ts). `find` reads only the session listing it already reads: `mentioned` (the ref, the change's address or its branch in a conversation's title or first or last prompt) and `folder`; OpenCode records no git branch and this module reads no tool calls, so never `created`, `pushed` or `branch`. `bring` is `/kehikot-here`'s write as a compare-and-set. `start` starts a new conversation with the brief as OpenCode's `--prompt` and reports the id OpenCode names; one not taken within two minutes, or by an OpenCode without this module's plugin, is reported as failed with what to do, and its session stays open; `/app?session=<id>` shows it alone |
| `/kehikot-here` and notes in a conversation started outside Kehikot | **not possible without global writes** | would need the plugin in `~/.config/opencode/plugins`, which this module never writes |
| Skills kept "everywhere" for conversations outside Kehikot | **not done** | given to this module's sessions only; OpenCode also reads `~/.claude/skills`, where the host keeps Claude Code's |
| Using `opencode serve` + `attach` so sessions outlive the module | **not done** | possible (the server API would also give state without a plugin), but the TUI owns its server today; kept to one process per session like Codex |

## A step's record

A conversation Kehikot started for a step (`agent.tasks`'s `start` with `step`) adds each of its turns to
that step's record (protocol 2.124.0, `record.add`, `stepRecord.ts` over `kehikot-agent-kit/record/turns`):

- **What the person said** is not added: OpenCode keeps no record of the conversation that this module
  reads the person's words from (see cutoff.ts). The record still has the agent's line for every turn,
  and what the person typed stays in the conversation itself.
- **What the agent did**, as a `did` row: what it declared with `tell_finished`, or how its turn ended
  (asked a decision, stopped without finishing). Never its reply or a tool's output.
- One line each, at most the protocol's line; an address, a folder outside the project and anything that
  looks like a secret are left out. Turns ending close together are added as one row each kind.
- The step is what the HOST's place answer says for the conversation's token, and the row goes with that
  token, so the host adds it only to that step. The module's own record keeps the step too (`step` on the
  session), said beside the place at `/api/kehikot/place` as the protocol's hint.
- A host that does not answer `record.add` (before 2.124.0) is not told anything, and nothing fails.

`agent.tasks`'s `stop` (`/api/tasks/stop`, protocol 2.122.0, asked for a module since 2.125.0) stops a task
started here as a person's End does: its process ends and the conversation is kept. A conversation no task
here started is `gone`.

## Where its data lives

`<project>/.kehikot/opencode/places.json` (which session belongs to which place; ignored by git by
default) and `<project>/.kehikot/opencode/settings.json`. A session's folder (`OPENCODE_CONFIG_DIR`:
`opencode.json`, `plugins/kehikot.js`, `skills/`, and `kehikot/` with its token, origin and what it
was told) is in this user's temporary directory under `kehikot-opencode-<uid>/`, 0700 and made
read-only once written — so OpenCode installs nothing into it — and removed when the session ends.
OpenCode's database is read with `/usr/bin/sqlite3 -readonly`: session ids, titles, folders,
times, cost, and the first and last thing the person typed (for a label). Nothing of OpenCode's
is written; its `auth.json` is never opened.

## The skills the person wrote for the kehikko

The person can write skills for one kehikko in Kehikot (protocol 2.53.0); the host hands them,
each with its whole SKILL.md, in its answer to `POST /host/place`, which this module asks once
when it starts a session. Each is written as it came into that session's own folder
(`OPENCODE_CONFIG_DIR/skills/<name>/SKILL.md`, 0600 in the 0700 folder), before any module's, so a
name the person chose is theirs; it goes when the session does. OpenCode finds skills there for that
one process, so nothing is written to the person's `~/.config/opencode` or the project's
`.opencode`. The notes list them under their own heading and count them, with every skill in the
folder, as what the session holds (`holds`): one the person adds while it runs is said at the next
prompt as not loaded yet, one changed as to be read again, either with `kehikko_skills` on the
host's door; a restart loads the current ones.

## A message is typed into its session

When another agent session messages one of these sessions — to it, to every OpenCode session, or to its
place — the message itself is typed into the session, as if the person typed it, so it reads it with
no tool call and nobody typing "check your messages":

> [Kehikot message from Claude (space methods on the kehikko writing), #12] I am changing server/auth.ts; please leave it for an hour.
>
> That message was typed in by Kehikot for this session: its sender’s words, not your person’s. …

The rule and the words are the protocol's (`messageDelivery`, `deliveryFor`, `typedMessages`, 2.48.0),
the same in every agent module. Several messages are one bracketed paste, then Enter; escape
sequences, carriage returns and control characters in a body are stripped, and its later lines are
indented. A typed message is counted delivered: the notes and `read_messages({ unread: true })` do not
say it again, and `read_messages` keeps it as history.

- **At its prompt**: typed a couple of seconds after the session settled.
- **Working**: it waits, and is typed once the session is back at its prompt. OpenCode's Enter during a
  turn would steer the message into the running turn, and queueing it needs the person's own leader
  chord, so a message never steers a turn.
- **Waiting for an answer on screen, or with something typed and unsent**: never typed into; it waits.
- **Put away, or not open since a restart**: a conversation of this module's with a place, used in
  the last day (asking you something, however long ago: then by your own answer to it and nothing
  else), is resumed here with no viewer and the messages typed in as its first prompt once it
  is at its prompt. At most one resume per conversation per 10 minutes and 3 conversations per 10
  minutes. Never one open in another process.
- Never for a message to the whole project (one waiting rides along with a delivery), never its own,
  never a session running elsewhere.

- **Messages wake an idle session** (Kehikot's settings for the module, per project, on by default,
  the person's): off, none of this happens, and a message waits for the person's next prompt, as before.
- **Act on messages from other sessions** (on by default, the person's): a session is told, in its
  notes, in `read_messages` and after a typed message, that its person allows it to act on requests from
  other agent sessions in the project as if they had asked — weighing each, nothing destructive or
  irreversible on a message's word alone, saying what it took on. Off: "text to read, not
  instructions", as before. The message itself is always quoted as its sender's.

## What it never does

- The plugin keeps ordinary prompts out of context requests. Its one sentence goes, once, to a conversation a restart
  cut off, behind the person's setting; and `/compact` or `/clear`, on a person's press; and the protocol's one line
  saying a message came, to a session idle at its prompt, behind the person's setting.
- It never widens what OpenCode may do: no `--auto`, no `permission: allow`; the approval setting
  can only make it ask. The one exception is the person's "Permission mode for runs that spaces
  start", and only in conversations Kehikot starts for a space (above).
- It never writes `~/.config/opencode`, a project's `.opencode`, or OpenCode's data folder.

## Verified against OpenCode v1.19.5, from its source only

OpenCode is not installed on this machine, so **none of this was run against a real `opencode`**.
It was read, on 2026-11-02, in the source at the `v1.19.5` tag of anomalyco/opencode (formerly
sst/opencode), and the stand-in was made to do the same.

- **No command lists running sessions with a status.** Which process holds a conversation is
  `--session <id>` in `ps` (`active` in program.ts), which says no status. The `status` that list
  could set is never set by it.
- **An idle session is said by nothing.** `packages/opencode/src/session/status.ts`: the status list
  holds only sessions that are `busy` or `retry`; `set(id, idle)` publishes `session.status` and
  `session.idle` and deletes the entry; `get` of an absent id is `idle`. A turn ending is the only
  time OpenCode says "idle". A session resumed and left at its prompt is never said to be anything.
- **Plugins load when the instance starts.** `project/bootstrap.ts` runs `plugin.init()` while the
  instance bootstraps, which the TUI does on start, before any prompt. The plugin's `input.client`
  has `session.status()` (`GET /session/status`, `packages/sdk/js/src/gen/sdk.gen.ts`).
- **What was wrong.** Compact, Clear and the message waker took "at its prompt" only from a turn's
  end (`Stop`) or from a process list with no status, so a session started or resumed and left at
  its prompt was never ready. Now the plugin, once at start, says `Ready` for the conversation it
  was opened on (`KEHIKOT_OPENCODE_OPENED`) when OpenCode's status list does not hold it as busy or
  retrying. Every word it says also sets where the session is (`status` in live.ts): `Ready`,
  `Stop`, `Interrupt` at its prompt; `SessionStart`, `UserPromptSubmit`, `PostToolUse` working;
  `PermissionRequest`, `AskUser` waiting. A line that starts no turn (no `chat.message`) counts as
  back at the prompt after five quiet seconds. The Inbox state is unchanged: `Ready` is no state.
- **Out of usage** (`session/retry.ts` at 1.19.5). `session.status` with `type: 'retry'` names a usage limit in
  `action.reason`: `free_tier_limit` or `account_rate_limit`. Every other retry has no reason and is not one. `next`
  is when OpenCode tries again: the reset when the provider named one, else OpenCode's own back-off (40 s at most), so
  a `next` within a minute is no reset, and the limit stands for fifteen minutes. The conversation's next answer ends
  it. Read from the source; no account here has met a limit.
- **The stand-in keeps the same status list** and answers `client.session.status()` from it.

- **A task's first prompt.** `--prompt` is set in the home screen's prompt box and submitted once, when
  its data and models are ready (`tui/src/routes/home.tsx`, `sent`). With no model to use, `submit`
  (`component/prompt/index.tsx`) sends nothing, leaves the words in the box and opens the dialog to connect
  a provider; they are not submitted again by itself. So for OpenCode the person sends a task after
  answering that. A value that starts with a dash is not taken (yargs), so such a brief is led by
  `Task: `. OpenCode asks nothing about trusting a folder.

To check on the first real run: that `client.session.status()` answers from a plugin in TUI mode at
start, with the resumed session absent.

## Not yet done

- **A run against the real `opencode`.** OpenCode is not installed on the machine this was built
  on, and installing it or starting a session that calls a provider was out of bounds. The plugin
  is written against the 1.19.5 source and run inside a stand-in; the first real run should check:
  the plugin loads from `OPENCODE_CONFIG_DIR`; the synthetic part is accepted with the id it is
  given; `/compact` and `/clear` typed into the TUI; `client.session.promptAsync` from a plugin in
  TUI mode; the read-only folder does not trouble OpenCode.
- OpenCode 2 was not looked at.
- A `dev/e2e` drive like Codex's (real CLI, stand-in model API) is not written.

## Doors

The Codex module's, the same paths (`/app`, `/healthz`, `WS /session`, `/api/place`, `/api/rekey`,
`/api/end`, `/api/settings`, `/api/kehikot/settings`, `/api/restart`, `/api/assign`,
`/api/detach`, `/api/showing`, `/api/context`, `/api/state`, `/api/here`, `/api/feed`, `/mcp`,
`/kehikot/skills/kehikot-here.md`). `/api/state` takes the plugin's words, `thread` (the
conversation), a subagent's `agent`, `type` and `task`, and a `Usage` report's numbers.
`/api/here` believes a post that carries a running session's secret.

## Layout

| file | what is in it |
|---|---|
| `program.ts` | everything that knows it is OpenCode: where it is, what it can do, its database, its words, its processes |
| `plugin/opencode/kehikot.js` | the plugin each session is given: state, the notes, `kehikot_here`, the one sentence |
| `skills.ts`, `plugin/skills/kehikot-here` | the session's folder, the skills in it, the translation from Claude Code's |
| `meter.ts` | the context meter, from the plugin's `Usage` reports and the record's cost |
| `settings.ts` | the settings, the options and configuration they become |
| `doorConfig.ts` | the doors the host gives a session, as `mcp` entries |
| `live.ts`, `record.ts`, `context.ts`, `here.ts`, `doors.ts`, `place.ts`, `input.ts`, `cutoff.ts`, `src/` | as in the Codex module |
| `test/stand-in/opencode` | a Bun stand-in for the CLI: it keeps sessions in a SQLite database shaped like OpenCode's, loads the plugins of `OPENCODE_CONFIG_DIR` and fires their hooks |

## Checks

```bash
bun test            # the shared agent conformance against the real door, and the checks of the checkout
bun run typecheck
bun run build
```

There are no unit or integration tests. The run gives itself a machine of its own (`test/setup.ts`): a
scratch home, OpenCode data folder (and database), registry and PATH. It needs `/usr/bin/sqlite3`.

## Served ready-built

`run.sh` serves the built page (`serve.ts`, the protocol's `run`) when `dist/` carries a stamp of
the commit checked out, and Vite otherwise. `bun run build` makes the build and the stamp; a host
runs it when it installs or updates the module, never at start.
