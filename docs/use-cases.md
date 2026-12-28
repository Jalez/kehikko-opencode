# OpenCode use cases

The README and module help describe these journeys. behaviour/features.test.ts discovers the features and checks step coverage. The conversation and placement scenarios use the module with a stand-in CLI. program-steps.ts checks the adapter and the header and footer produced by dev/rows.ts. It needs no account.

The same suite runs the pinned protocol’s testing/agent-conformance.feature through behaviour/conformance.ts for keyed messaging, completion reports, host task starts and failures, worktree isolation, resume, read-only runs and idle host traffic.

Run `bun test` as in module CI. Each scenario below names a journey in its linked feature.

## UC-OPENCODE-1 [One conversation per space](../behaviour/one-conversation.feature)

- A space opens its own conversation, not the run Root started there
- A space opens its own conversation, whatever an older release left as its last open
- A run that ends done leaves the space by itself, and is not said in the Inbox
- A run waiting for the person stays until it is answered
- Another conversation of the space is said in the Inbox, and deleted after one question
- Delete is refused while the conversation is working

## UC-OPENCODE-2 [Keep edits in the right checkout](../behaviour/edit-guards.feature)

- An edit in the project's main checkout is refused with the module's words
- Edits in a worktree, or outside any checkout, go through

## UC-OPENCODE-3 [Authenticate Kehikot and protect its launch key](../behaviour/launch-key.feature)

- The module answers a program only with Kehikot's launch key
- A conversation's doors carry the launch key, in a file only the person can read

## UC-OPENCODE-4 [Control who can place or identify a conversation](../behaviour/placement.feature)

- Only Kehikot may file a conversation through the module
- Only Kehikot may ask which conversations worked on a change
- Kehikot never takes a conversation filed under another space
- /kehikot-here refuses a conversation nothing has seen
- /kehikot-here refuses a conversation in a folder Kehikot does not hold
- A conversation cannot send a message as another by giving its key

## UC-OPENCODE-5 [Disconnect and reconnect a conversation](../behaviour/connections.feature)

- Recover the same session after disconnecting it

## UC-OPENCODE-6 [Prepare, start and resume a session](../behaviour/program.feature)

- Start and resume the selected conversation
- Prepare without changing the project

## UC-OPENCODE-7 [Follow a turn and respond to interruptions](../behaviour/program.feature)

- Follow the turn through a request for help
- Recognise an active terminal without following a session in its brief

## UC-OPENCODE-8 [Choose settings and permissions for a session](../behaviour/program.feature)

- Apply the project model and agent
- Ask before editing or running commands

## UC-OPENCODE-9 [Discover and invoke a skill](../behaviour/program.feature)

- Read the invocation rule for a manual skill

## UC-OPENCODE-10 [Find conversations and manage context](../behaviour/program.feature)

- Choose another conversation and control context
- Read the meter after a cached response

## UC-OPENCODE-11 [Connect a session to its project](../behaviour/program.feature)

- Connect an unplaced conversation
- Recover after the project moves

## UC-OPENCODE-12 [Retry a failed installation](../behaviour/program.feature)

- Inspect a failed installation and retry

## UC-OPENCODE-13 [Keep questions until explicitly resolved](../behaviour/decisions.feature)

- Two identical questions survive an unrelated task and a wake
- Only the person can retire an earlier question
- A question sent through the agent door keeps its choices
- A legacy question keeps its choices and identity

## UC-OPENCODE-14 [See when a conversation is out of usage](../behaviour/usage.feature)

- Only the conversation at its limit is out of usage, until the reset OpenCode names
- A limit with no reset is tried again after fifteen minutes
- The next answer ends the limit
- An ordinary retry is not a usage limit
