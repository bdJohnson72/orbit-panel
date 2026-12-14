// Which projects Orbit draws. Pure: no Orca calls, so test/filter.test.ts runs it under node.
// A project the person unchecked in the control panel is treated as if it did not exist: it gets no planet, its workspaces are not
// listed for agents (so they are never fetched), and nothing from it reaches the header count or the "need you" count.
import { sunRootOf } from './mapping.ts'
import type { ProjectRow, SunRoot } from './mapping.ts'

export type Visibility<P, W> = { projects: P[]; workspaces: W[]; centerHidden: boolean }

/**
 * `sunProjectId` is the center project (see center.ts), null for none. If it is unchecked, `centerHidden` is true and the scratch runs
 * matching `roots` (they orbit the center by path) are dropped too: left alone they would turn into a pile of planets. A project-less
 * folder workspace has no project to uncheck and stays.
 */
export function applyVisibility<P extends ProjectRow, W extends { projectId?: string | null }>(
  projects: P[],
  workspaces: W[],
  o: { hidden: readonly string[]; sunProjectId: string | null; roots: SunRoot[] }
): Visibility<P, W> {
  const gone = new Set(o.hidden)
  const centerHidden = !!o.sunProjectId && projects.some((p) => p.id === o.sunProjectId) && gone.has(o.sunProjectId)
  if (centerHidden) for (const p of projects) if (sunRootOf(p.path, o.roots)) gone.add(p.id)
  return {
    projects: projects.filter((p) => !gone.has(p.id)),
    workspaces: workspaces.filter((w) => !(w.projectId && gone.has(w.projectId))),
    centerHidden
  }
}

export type ProjectChoice = { id: string; name: string; shown: boolean; run: boolean }

/** One checkbox per sidebar project for the control panel, by name. `run` marks a scratch run (they get a folded group). */
export function projectChoices(projects: ProjectRow[], hidden: readonly string[], runRoots: SunRoot[]): ProjectChoice[] {
  const gone = new Set(hidden)
  return projects
    .map((p) => ({ id: p.id, name: p.name, shown: !gone.has(p.id), run: !!sunRootOf(p.path, runRoots) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}
