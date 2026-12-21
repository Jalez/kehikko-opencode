# OpenCode use cases

The README and module help describe these journeys. behaviour/features.test.ts discovers the features and checks step coverage. The conversation and placement scenarios use the module with a stand-in CLI. program-steps.ts checks the adapter and the header and footer produced by dev/rows.ts. It needs no account.

The same suite runs the pinned protocol’s testing/agent-conformance.feature through behaviour/conformance.ts for keyed messaging, completion reports, host task starts and failures, worktree isolation, resume, read-only runs and idle host traffic.

Run `bun test` as in module CI. Each scenario below names a journey in its linked feature.

## [A module's edit guard holds a conversation's edits](../behaviour/edit-guards.feature)

- An edit in the project's main checkout is refused with the module's words
- Edits in a worktree, or outside any checkout, go through

## [Only the person's own Kehikot is answered](../behaviour/launch-key.feature)

- The module answers a program only with Kehikot's launch key
- A conversation's doors carry the launch key, in a file only the person can read

## [One conversation per space](../behaviour/one-conversation.feature)

- A space opens its own conversation, not the run Root started there
- A space opens its own conversation, whatever an older release left as its last open
- A run that ends done leaves the space by itself, and is not said in the Inbox
- A run waiting for the person stays until it is answered
- Another conversation of the space is said in the Inbox, and deleted after one question
- Delete is refused while the conversation is working

## [A conversation is placed only by the person or by Kehikot](../behaviour/placement.feature)

- Only Kehikot may file a conversation through the module
- Only Kehikot may ask which conversations worked on a change
- Kehikot never takes a conversation filed under another space
- /kehikot-here refuses a conversation nothing has seen
- /kehikot-here refuses a conversation in a folder Kehikot does not hold
- A conversation cannot send a message as another by giving its key

## [Work with OpenCode](../behaviour/program.feature)

- Start and resume the selected conversation
- Prepare without changing the project
- Follow the turn through a request for help
- Read the invocation rule for a manual skill
- Recognise an active terminal without following a session in its brief
- Choose another conversation and control context
- Connect an unplaced conversation
- Recover after the project moves
- Inspect a failed installation and retry

## [Disconnect and reconnect a conversation](../behaviour/connections.feature)

- Disconnect without losing the underlying conversation, then make it the space’s own again.

## [More session journeys](../behaviour/program.feature)

- Apply the project model and agent
- Ask before editing or running commands
- Read the meter after a cached response
