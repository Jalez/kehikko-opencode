import { CLI_TOOLS } from 'kehikot-module-protocol'

/*
 * The tools this CLI's guards hold, from the protocol's table. Its own file so that the kit's writer (`skills.ts`) and
 * the guards' answer (`context.ts`) both read it, and neither imports the other.
 */

/** This CLI's name in the protocol's table of agent CLIs' tools. */
export const CLI = 'opencode'

/**
 * The tools the plugin asks about, and the only keys of their args it sends (`kehikot/tools.json` in
 * the session's kit): every OpenCode tool the protocol's table says a guard kind holds
 * (`CLI_TOOLS.opencode`: `bash`, and the file tools at protocol 2.80.0), each with the keys that table
 * reads — the command, the file path, the patch — and the folder a command names to run in (`workdir`). A tool or key the table gains later reaches the plugin
 * on the next protocol pin; nothing else of a tool's input leaves OpenCode.
 */
export const GUARDED_TOOLS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(CLI_TOOLS[CLI]).map(([tool, reading]) => [tool, reading.kind === 'shell' ? [reading.command, 'workdir', ...(reading.env ? [reading.env] : [])] : 'patch' in reading ? [reading.patch] : [...reading.paths]]),
)
