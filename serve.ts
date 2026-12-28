#!/usr/bin/env bun
import { serveModule } from 'kehikot-agent-kit/serve/module-start'
import { run } from 'kehikot-module-protocol/run'
import * as doors from './doors.ts'
import * as live from './live.ts'
import * as manifest from './manifest.ts'

await serveModule(run, import.meta.dirname, manifest, doors, live,
  () => doors.HOST_DOOR,
)
