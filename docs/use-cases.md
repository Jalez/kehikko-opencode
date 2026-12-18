# What the OpenCode module is for

> **Draft for the person to review.** An agent wrote this list from the README and the code; nothing in it has been
> decided yet. Reword, merge, split or strike a line. Every use case gets an end-to-end Gherkin scenario in
> `behaviour/`, tagged `@UC-OPENCODE-…`; until a use case has one it is listed as uncovered, and that list only shrinks.

The use cases, in the person's words, and the ones an agent has. An id is for good: reword a line freely, never reuse or
rename its id. "Covered" means a scenario walks the use case, not that every word of the line is tested.

## A space's conversation

- **UC-OPENCODE-1** Opening a space opens its one conversation; its other conversations are said and can be deleted, and runs leave by themselves.
- **UC-OPENCODE-2** A space with no conversation yet starts a new one in the project's folder, and it becomes that space's own at its first prompt.
- **UC-OPENCODE-3** I move a conversation to this space with `/kehikot-here`, make it the space's own, or disconnect it; a disconnected one stays off every space until I connect it again.
- **UC-OPENCODE-4** A conversation I switch to with OpenCode's `/sessions` or start with `/new` (`/clear`) stays the space's conversation.
- **UC-OPENCODE-5** A conversation running in another process is marked "(running elsewhere)" in the conversation chooser, as far as OpenCode lets this be seen.

## The terminal

- **UC-OPENCODE-6** I use OpenCode's own terminal in the container: type, answer its permission questions, and see what it is doing.
- **UC-OPENCODE-7** My conversation keeps running when I reload the page, and I come back to the same screen; after a restart of Kehikot it is resumed by id when I open its space.
- **UC-OPENCODE-8** A small container shows what the conversation is doing at a glance: working, needs me, finished.
- **UC-OPENCODE-9** If OpenCode is not installed I am told, and one press installs it with Homebrew or the vendor's installer, never with sudo.

## What the conversation is doing

- **UC-OPENCODE-10** I see how full the context is, the model and the cost, and I compact or clear the conversation with a press, only while OpenCode waits at its prompt.
- **UC-OPENCODE-11** I am told in the Inbox when a conversation needs me (a permission or a question, a subagent's too), asks a decision, or finished, and opening the item lands on the question.
- **UC-OPENCODE-12** A conversation cut off by a restart is told what happened when I next open its space, or said once in the Inbox, never silently lost.

## Settings

- **UC-OPENCODE-13** I choose the model, the agent, whether OpenCode asks before editing or running commands, the permission mode for runs that spaces start, and the other folders sessions may work in.
- **UC-OPENCODE-14** I turn resuming after a restart, waking on messages, acting on messages and the reminder to say how a turn ended on or off, and no agent can press them.

## Agents

- **UC-OPENCODE-15** A conversation is told its place and the modules on its kehikko from its first turn, and again when they change.
- **UC-OPENCODE-16** Another agent session's message is typed into mine when it is safe to, and waits when I am busy or mid-answer; an idle one is resumed with it.
- **UC-OPENCODE-17** An agent lists the places and conversations of a project, with their state and context, through the module's door.
- **UC-OPENCODE-18** An agent says how its turn ended (done, research complete, needs a decision) and the person is told accordingly; a turn that said nothing is reminded once, not sent back.
- **UC-OPENCODE-19** A space started for a step or a task opens its conversation with the brief, adds each turn to the step's record, and I can stop it.
- **UC-OPENCODE-20** I place a module on the kehikko and the shell commands and file edits it guards are run through it or refused with its reason, in the conversation and its subagents; the skills of the modules there, and the ones I wrote for the kehikko, are in that conversation's `/` commands and nowhere else.

## Writing a test

- A new test is a scenario in `behaviour/` that names the use cases it covers as `@UC-OPENCODE-…` tags.
- One happy path through the use case, plus at most one failure: the one that matters to the person.
- Nothing about layout: steps say what the person or the agent can tell.
