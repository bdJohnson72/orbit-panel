// Which project a workspace belongs to, as the Orca sidebar shows it. Pure: no Orca calls, no file reads, so it is tested alone.
//
// Orca's `project.list` has no parent field: a scratch clone (for example a run folder under ~/experiments-<date>/) is registered as a
// project of its own, with a folder name for a display name. The only thing that ties it to another project is its `path`. So when a
// sun exists (see center.ts) and the config lists path roots (`sunRoots`), a project whose path starts with a root orbits the sun as a
// moon instead of becoming a planet.

export type SunRoot = { prefix: string; label: string }
export type ProjectRow = { id: string; name: string; path: string }
export type WorkspaceRow = { id: string; name: string; path: string; kind?: string; project?: string | null; projectId?: string | null }

const trim = (p: string): string => p.replace(/\/+$/, '')

/** A prefix ending in "-" or "/" matches any path that starts with it; any other prefix matches itself or a folder inside it. */
export function sunRootOf(path: string, roots: SunRoot[]): SunRoot | null {
  const p = trim(path)
  for (const r of roots) {
    const x = r.prefix
    if (/[-/]$/.test(x) ? p.startsWith(x) : p === trim(x) || p.startsWith(trim(x) + '/')) return r
  }
  return null
}

export type Placement =
  | { kind: 'planet'; id: string; name: string } // a project: its Orca sidebar name
  | { kind: 'sun'; moonName: string | null } // the sun's own project, or a scratch run that belongs to it: orbits the sun
  | { kind: 'none'; why: 'bot' | 'no project' } // not drawn: planets are projects only

/**
 * An Orca bot's chats run in a folder workspace of the bot's own folder (`<home>/.orca/bots/<bot>`), with no project. The bot ring
 * (the `bots` setting) already draws the bot, so this workspace must never become a planet, with the ring on or off.
 */
export function isBotWorkspace(w: WorkspaceRow): boolean {
  if (w.projectId || (w.kind && w.kind !== 'folder')) return false
  return /(^|\/)\.orca\/bots\/[^/]+\/?$/.test(w.path.replace(/\\/g, '/'))
}

/**
 * `sunProjectId` names the sun's project (null when nothing is in the middle). Order: a bot's own folder (never drawn), the sun's
 * project, then a scratch run by path (`roots`), then the project the workspace names. A workspace with no project in the list is
 * not a planet: planets are projects only (a project-less folder workspace was its own planet until 2026-12-12, and every one Orca
 * listed then was a bot's chat folder).
 */
export function placeWorkspace(w: WorkspaceRow, proj: ProjectRow | undefined, roots: SunRoot[], sunProjectId: string | null = null): Placement {
  if (!proj && isBotWorkspace(w)) return { kind: 'none', why: 'bot' }
  if (sunProjectId && proj?.id === sunProjectId) return { kind: 'sun', moonName: null }
  const root = proj ? sunRootOf(proj.path, roots) : sunRootOf(w.path, roots)
  if (root) {
    const base = trim(proj?.path ?? w.path).split('/').pop() ?? ''
    return { kind: 'sun', moonName: /^run-/.test(base) ? `${root.label} run ${base.slice(4)}` : `${root.label} ${base}` }
  }
  if (proj) return { kind: 'planet', id: proj.id, name: proj.name }
  return { kind: 'none', why: 'no project' }
}

/**
 * A sidebar-visible project with no live agent still gets a planet, unless it is the sun's project or a scratch run (those never
 * show as planets). `null` = no planet. Hidden projects are filtered out before this is called.
 */
export function planetForProject(proj: ProjectRow, roots: SunRoot[], sunProjectId: string | null = null): { id: string; name: string } | null {
  if ((sunProjectId && proj.id === sunProjectId) || sunRootOf(proj.path, roots)) return null
  return { id: proj.id, name: proj.name }
}
