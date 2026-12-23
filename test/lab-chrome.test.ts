// The lab's Chrome (dev/lab-chrome.ts) ends with the script that started it, also when that script throws or is stopped: one left behind
// keeps a processor busy and spoils the next measurement (2026-12-22). A stand-in for Chrome: a process that says it listens, and waits.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const alive = (pid: number) => { try { return process.kill(pid, 0) } catch { return false } }
for (const [how, end] of [['throws', "throw new Error('planted')"], ['exits', 'process.exit(3)'], ['is stopped', "process.kill(process.pid, 'SIGTERM')"]]) test(`the lab's Chrome does not outlive a script that ${how}`, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orbit-lab-test-'))
  const fake = join(dir, 'chrome')
  writeFileSync(fake, `#!/bin/sh\necho $$ > '${dir}/pid'\necho 'DevTools listening on ws://127.0.0.1:9/x' >&2\nexec sleep 60\n`)
  chmodSync(fake, 0o755)
  const script = join(dir, 'script.mts')
  writeFileSync(script, `import { existsSync } from 'node:fs'
import { chrome } from ${JSON.stringify(new URL('../dev/lab-chrome.ts', import.meta.url).href)}
chrome('/').catch(() => {})
setInterval(() => { if (existsSync('${dir}/pid')) setTimeout(() => { ${end} }, 100) }, 20)
`)
  let pid = 0
  try {
    const p = spawn(process.execPath, ['--experimental-strip-types', script], { env: { ...process.env, CHROME: fake }, stdio: 'ignore' })
    await new Promise((r) => p.on('exit', r))
    pid = Number(readFileSync(join(dir, 'pid'), 'utf8'))
    assert.ok(pid > 0)
    for (let i = 0; i < 40 && alive(pid); i++) await new Promise((r) => setTimeout(r, 50))
    assert.ok(!alive(pid), 'Chrome is still running')
  } finally {
    if (pid && alive(pid)) process.kill(pid)
    rmSync(dir, { recursive: true, force: true })
  }
})
