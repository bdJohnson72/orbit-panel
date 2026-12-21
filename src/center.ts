// The `center` setting: what sits in the middle of the sky. Pure: no Orca calls, so test/center.test.ts runs it under node.
//
//   none (the default)   nothing in the middle; every project is a planet
//   project:<ref>        that project is the sun; its agents orbit it directly. <ref> is a project id, name or folder name
//   <title>              an agent title: the project where an agent with that title runs is the sun, and that agent is its light
//   <title>@<ref>        the same, but only an agent in that project counts
import type { ProjectRow, SunRoot } from './mapping.ts'

export type Center = { kind: 'none' } | { kind: 'project'; ref: string } | { kind: 'agent'; title: string; project: string | null }

export function parseCenter(v: unknown): Center {
  if (typeof v !== 'string') return { kind: 'none' }
  const s = v.trim()
  if (s === '' || s.toLowerCase() === 'none') return { kind: 'none' }
  if (s.toLowerCase().startsWith('project:')) {
    const ref = s.slice('project:'.length).trim()
    return ref ? { kind: 'project', ref } : { kind: 'none' }
  }
  const at = s.lastIndexOf('@')
  if (at > 0 && at < s.length - 1) return { kind: 'agent', title: s.slice(0, at).trim(), project: s.slice(at + 1).trim() }
  return { kind: 'agent', title: s, project: null }
}

export function centerValue(c: Center): string {
  if (c.kind === 'project') return `project:${c.ref}`
  if (c.kind === 'agent') return c.project ? `${c.title}@${c.project}` : c.title
  return 'none'
}

const folderOf = (p: ProjectRow): string => p.path.replace(/\/+$/, '').split('/').pop() ?? ''

/** A project by what a person would type: its id, then its name, then its folder name (names compared without case). */
export function findProject<P extends ProjectRow>(projects: P[], ref: string): P | undefined {
  const r = ref.trim().toLowerCase()
  return projects.find((p) => p.id === ref.trim()) ?? projects.find((p) => p.name.toLowerCase() === r) ?? projects.find((p) => folderOf(p).toLowerCase() === r)
}

/** What placement needs: which project is the sun, which agent title lights it, and which path roots belong to it. */
export type SunSpec = { projectId: string | null; title: string | null; roots: SunRoot[] }

/**
 * `agentProjectId` is the project an agent with the center's title was found in (an agent center with no project named); null until
 * one runs. `roots` come from the config and apply only when a sun exists.
 */
export function sunSpec(c: Center, projects: ProjectRow[], agentProjectId: string | null, roots: SunRoot[]): SunSpec {
  if (c.kind === 'project') return { projectId: findProject(projects, c.ref)?.id ?? null, title: null, roots }
  if (c.kind === 'agent') return { projectId: c.project ? (findProject(projects, c.project)?.id ?? null) : agentProjectId, title: c.title, roots }
  return { projectId: null, title: null, roots: [] }
}

/** The words under the sun; `override` (the `centerLabel` setting) wins. '' for none. An agent center says "offline" when it does not run. */
export function sunLabel(c: Center, o: { projectName: string | null; running: boolean; override?: string }): string {
  if (c.kind === 'none') return ''
  if (o.override) return o.override
  if (c.kind === 'project') return o.projectName ?? c.ref
  const base = o.projectName ? `${o.projectName} · ${c.title}` : c.title
  return o.running ? base : `${base} offline`
}

/** Same title, whatever the case: "Captain" and "captain" are one agent. */
export const sameTitle = (a: string | null | undefined, b: string | null | undefined): boolean => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase()
