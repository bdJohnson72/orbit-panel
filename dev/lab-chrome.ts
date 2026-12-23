// The real panel/index.html in one headless Chrome (CDP, no Orca): a stub `orca` that answers from a fixed snapshot, a held clock, and
// Orca's own theme colours. dev/sky-lab.ts and dev/store.ts drive it. Development only. Needs Google Chrome and node 22 or newer (WebSocket).
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { NOW } from '../test/helpers/layout-sky.ts'
import { withNeeds } from '../test/helpers/panel-vm.ts'

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

export type Sky = 'light' | 'dark'
/** script: run once the first snapshot is drawn. now: what the held clock says (default: the test skies' NOW). scale: the device pixel ratio. before: run before the panel's own scripts. panel: another panel folder than the lab's, for a before and after in one Chrome. */
export type Page = { name: string; w: number; h: number; theme: Sky; snap: any; script?: string; motion?: 'reduced' | 'full'; away?: unknown; answer?: unknown; now?: number; scale?: number; before?: string; panel?: string }

export const THEMES = {
  light: '--orca-card:#ffffff;--orca-card-foreground:#0a0a0a;--orca-foreground:#0a0a0a;--orca-muted:#f5f5f5;--orca-muted-foreground:#666666;--orca-border:#e5e5e5;--orca-input:#e5e5e5;--orca-secondary:#f5f5f5;--orca-primary:#171717;--orca-ring:#a1a1a1;--orca-destructive:#c4291c',
  dark: '--orca-card:#171717;--orca-card-foreground:#fafafa;--orca-foreground:#fafafa;--orca-muted:#262626;--orca-muted-foreground:#a1a1a1;--orca-border:#2e2e2e;--orca-input:#383838;--orca-secondary:#262626;--orca-primary:#e5e5e5;--orca-ring:#737373;--orca-destructive:#ff6467'
}
function html(p: Page, panel: string): string {
  const hold = p.motion !== 'full'
  const now = p.now ?? NOW
  const stub = `<script>
document.documentElement.className = ${JSON.stringify(p.theme)}; document.documentElement.style.cssText = ${JSON.stringify(THEMES[p.theme])}
window.LAB = { on: {}, err: [], answer: ${JSON.stringify(p.answer ?? null)} }
addEventListener('error', (e) => LAB.err.push(String(e.message)))
${hold ? `Date.now = () => ${now}` : `{ const d0 = Date.now(), n0 = Date.now; Date.now = () => ${now} + n0.call(Date) - d0 }`}
window.orca = { on(n, f) { LAB.on[n] = f; return { dispose() {} } }, plugin: { on(n, f) { LAB.on[n] = f }, async request(n) {
  if (n === 'orbit.snapshot') return ${JSON.stringify(withNeeds(p.snap))}
  if (n === 'orbit.motion.get') return { motion: ${JSON.stringify(p.motion ?? 'reduced')} }
  if (n === 'orbit.hover.get') return { hold: null }
  if (n === 'orbit.seen') return { away: ${JSON.stringify(p.away ?? null)} }
  if (LAB.answer && LAB.answer[n]) return LAB.answer[n]
  return { ok: true } } } }
${p.before ?? ''}
</script>`
  return readFileSync(join(panel, 'index.html'), 'utf8').replace('<head>', '<head><base href="' + pathToFileURL(panel).href + '/">' + stub)
}

export async function chrome(panel: string, flags: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-lab-'))
  const proc = spawn(CHROME, ['--headless=new', '--hide-scrollbars', '--allow-file-access-from-files', '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + dir, ...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  // it ends with this script, also when the script throws or is stopped
  process.once('exit', () => proc.kill())
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(s, () => process.exit(1))
  const url = await new Promise<string>((ok, no) => {
    let buf = ''
    proc.stderr.on('data', (d) => ((buf += d), /ws:\/\/\S+/.test(buf) && ok(/ws:\/\/\S+/.exec(buf)![0])))
    proc.on('exit', () => no(new Error('Chrome ended: ' + buf)))
  })
  const ws = new WebSocket(url)
  await new Promise((r) => (ws.onopen = r))
  let id = 0
  const wait = new Map<number, [(v: any) => void, (e: Error) => void]>()
  ws.onmessage = (m) => {
    const d = JSON.parse(String(m.data))
    const w = wait.get(d.id)
    if (w) (wait.delete(d.id), d.error ? w[1](new Error(JSON.stringify(d.error))) : w[0](d.result))
  }
  const send = (method: string, params = {}, sessionId?: string): Promise<any> => new Promise((ok, no) => (wait.set(++id, [ok, no]), ws.send(JSON.stringify({ id, method, params, sessionId }))))
  return {
    browser: send,
    async tab() {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: true })
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
      const cdp = (m: string, p = {}) => send(m, p, sessionId)
      const run = async (code: string) => {
        const r = await cdp('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true })
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
        return r.result.value
      }
      return {
        cdp,
        run,
        close: () => send('Target.closeTarget', { targetId }),
        async open(p: Page) {
          const file = join(dir, p.name + '.html')
          writeFileSync(file, html(p, p.panel ?? panel))
          await cdp('Emulation.setDeviceMetricsOverride', { width: p.w, height: p.h, deviceScaleFactor: p.scale ?? 1, mobile: false })
          await cdp('Page.navigate', { url: pathToFileURL(file).href })
          for (let i = 0; i < 100; i++) {
            if (await run("typeof S !== 'undefined' && !!S.snap && !!S.w && document.readyState === 'complete'").catch(() => false)) break
            await new Promise((r) => setTimeout(r, 30))
          }
          if (p.script) await run(p.script + '; 0')
          if (p.motion !== 'full') await run(`(async () => { for (let i = 0; i < 6; i++) { await new Promise((r) => setTimeout(r, 15)); S.lastDraw = 0; S.last = 0; S.raf = 0; frame(performance.now()) } })()`)
        }
      }
    },
    close() {
      ws.close()
      proc.kill()
      return new Promise<void>((r) => setTimeout(() => ((() => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) } catch {} })(), r()), 400))
    }
  }
}
