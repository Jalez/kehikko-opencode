import { describe, expect, test } from 'bun:test'
import { resolve } from 'node:path'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { build, type Rollup } from 'vite'

/**
 * The page compiles for a browser: what `bun run build` makes, from `src/main.tsx`, written nowhere.
 *
 * Why this is a test. The page reached `manifest.ts` → `settings.ts`, the server's files: in the
 * Codex and Antigravity modules one of those came to import `node:path`, the build refused the page, an
 * installed copy was served through Vite instead, where `node:path` throws on first use, and the host's
 * greeting went unanswered with every script served. Every other test runs under Bun, where
 * `node:path` is the real one.
 */

const ROOT = resolve(import.meta.dirname, '..')

describe('the page', () => {
  test('builds for a browser, and nothing it imports is a node built-in', async () => {
    const out = (await build({
      root: ROOT,
      configFile: false,
      logLevel: 'silent',
      mode: 'production',
      plugins: [react(), tailwindcss()],
      resolve: { alias: { '@': resolve(ROOT, 'src') } },
      build: { write: false, rollupOptions: { input: resolve(ROOT, 'src/main.tsx') } },
    })) as Rollup.RollupOutput | Rollup.RollupOutput[]
    const outputs = Array.isArray(out) ? out : [out]
    const modules = outputs.flatMap((one) => one.output.flatMap((chunk) => (chunk.type === 'chunk' ? Object.keys(chunk.modules) : [])))
    expect(modules.length).toBeGreaterThan(0)
    const nodeOnes = modules.filter((id) => id.includes('__vite-browser-external') || /^node:/.test(id))
    expect(nodeOnes).toEqual([])
    /* The server's files are the server's: the page takes types from them, and names from ids.ts. */
    const server = modules.filter((id) => /\/(folders|settings|manifest|live|doors|program|record)\.ts$/.test(id) && !id.includes('node_modules'))
    expect(server).toEqual([])
    /* What this page shares with the other agent modules is in it, from the package, and compiled
       against this module's own protocol: a second copy would be a second mailbox. */
    const kit = modules.filter((id) => id.includes('/node_modules/kehikot-agent-kit/'))
    expect(kit.map((id) => id.split('/node_modules/kehikot-agent-kit/')[1]).sort()).toEqual([
      'dist/page/answers.js',
      'dist/page/elsewhere.js',
      'dist/page/frames.js',
      'dist/page/held-output.js',
      'dist/page/input.js',
      'dist/page/keep-last.js',
      'dist/page/land-on.js',
      'dist/page/let-go.js',
      'dist/page/no-conversation.js',
      'dist/page/place.js',
      'dist/page/session-view.js',
      'dist/page/sessions-core.js',
      'dist/page/settle-size.js',
      'dist/page/terminal-view.js',
      'dist/page/told.js',
      'dist/page/working-elsewhere.js',
    ])
    expect(modules.filter((id) => id.endsWith('/kehikot-module-protocol/dist/client/mailbox.js')).length).toBe(1)
    /* The kit's components carry their own classes (`@source` in index.css): the told panel's are in the stylesheet. */
    const css = outputs.flatMap((one) => one.output.flatMap((chunk) => (chunk.type === 'asset' && chunk.fileName.endsWith('.css') ? [String(chunk.source)] : []))).join('\n')
    for (const name of ['z-20', 'whitespace-pre-wrap', 'leading-snug']) expect([name, css.includes(`.${name}`)]).toEqual([name, true])
  }, 60_000)
})
