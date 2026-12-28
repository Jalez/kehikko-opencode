import { resolve } from 'node:path'
import { devServer } from 'kehikot-agent-kit/serve/dev-server'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { beforeDoors } from 'kehikot-module-protocol/serve'
import { defineConfig, type PluginOption } from 'vite'
import { BUILD, HOST_DOOR, MANIFEST, MOST_READ, TICKET, answer, ours, servingAt, stream } from './doors.ts'
import { serveSessions } from './live.ts'
import { PREFERRED_PORT } from './manifest.ts'

export default defineConfig(devServer<PluginOption>(resolve(import.meta.dirname, 'src'), PREFERRED_PORT,
  { manifest: MANIFEST, answer, stream, build: BUILD, page: { title: 'OpenCode', ticket: TICKET }, maxBodyBytes: MOST_READ, ours },
  servingAt, serveSessions,
  { host: beforeDoors(HOST_DOOR, { name: 'opencode-host-door' }), page: [react(), tailwindcss()] },
))
