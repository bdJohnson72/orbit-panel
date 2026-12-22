// Stages test/fixtures/subagents in a temp folder with file times set relative to `now`, the way a live session's folder looks:
// a01 and a02 are running (written 30 s ago, no `finished`), a03 finished 20 s ago, a04 never finished and went silent 2 h ago
// (a crashed session), a05 finished 2 h ago.
//
// A subagent's start is its .jsonl's birth time, which utimes cannot set on Linux: there it is the moment of the copy. So the files are
// copied one by one in name order, never by a recursive copy, whose order is the folder's own: a01 then never starts after a02.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../fixtures/subagents', import.meta.url))
const AGES_S: Record<string, number> = { a01: 30, a02: 30, a03: 20, a04: 7200, a05: 7200 }

export function stageSubagents(now: number): { root: string; transcript: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'orbit-subagents-'))
  for (const f of readdirSync(SRC, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort()) {
    const to = join(root, relative(SRC, f))
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(f, to)
  }
  const dir = join(root, '-home-dev-work-desk', 'sess-desk', 'subagents')
  for (const [id, age] of Object.entries(AGES_S)) {
    const t = (now - age * 1000) / 1000
    for (const f of [`agent-${id}.jsonl`, `agent-${id}.meta.json`]) utimesSync(join(dir, f), t, t)
  }
  return { root, transcript: join(root, '-home-dev-work-desk', 'sess-desk.jsonl'), cleanup: () => rmSync(root, { recursive: true, force: true }) }
}
