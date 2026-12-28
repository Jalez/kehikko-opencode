#!/usr/bin/env bun
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { registerModule } from 'kehikot-agent-kit/serve/module-start'
import * as manifest from './manifest.ts'

/**
 * Tell a host on this machine where this app answers.
 *
 *   bun run register            # or: PORT=7991 bun run register
 *
 * Separate from `run.sh` because registering puts the module on somebody's
 * canvas, and that is a decision a person makes once. After that, `serves()`
 * keeps the address in the file true on every start. `dir` is this file's own
 * directory, so it works from anywhere and from any clone.
 */
registerModule(manifest, dirname(fileURLToPath(import.meta.url)), process.env.PORT)
