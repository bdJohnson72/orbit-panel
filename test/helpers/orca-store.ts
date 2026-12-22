// Orca's plugin storage as the app keeps it (read from Orca 1.4.3xx's own code, 2026-12-22): one storage.json per plugin, rewritten whole
// and indented on every set. It refuses a value over 256 KiB of JSON, a file over 5 MiB as written (the indentation counts) and more than
// 1024 keys, with these messages; a file it cannot read answers null to get and refuses set; a file that is not JSON reads as empty.
export const VALUE_MAX = 262_144
export const FILE_MAX = 5_242_880
export const KEYS_MAX = 1024

export type OrcaStore = ReturnType<typeof orcaStore>
export function orcaStore(init: Record<string, unknown> = {}) {
  let text = JSON.stringify(init, null, 2)
  const sets: string[] = []
  const s = {
    /** Set to make every write fail with this message (a full disk, a refused write). */
    failSet: null as string | null,
    /** True: the file is there but cannot be read (get answers null, set refuses). */
    unreadable: false,
    /** True: get throws (the host call itself failed). */
    failGet: false,
    sets,
    bytes: () => Buffer.byteLength(text, 'utf8'),
    all: (): Record<string, any> => JSON.parse(text),
    put: (k: string, v: unknown) => {
      text = JSON.stringify({ ...JSON.parse(text), [k]: v }, null, 2)
    },
    get: async (k: string): Promise<any> => {
      if (s.failGet) throw new Error('host call failed')
      if (s.unreadable) return null
      return JSON.parse(text)[k] ?? null
    },
    keys: async (): Promise<string[]> => {
      if (s.failGet) throw new Error('host call failed')
      return s.unreadable ? [] : Object.keys(JSON.parse(text))
    },
    set: async (k: string, v: unknown): Promise<void> => {
      if (s.failSet) throw new Error(s.failSet)
      if (s.unreadable) throw new Error('storage file exists but could not be read; refusing to overwrite it')
      const one = JSON.stringify(v)
      if (one === undefined) throw new Error('value is not JSON-serializable')
      if (Buffer.byteLength(one, 'utf8') > VALUE_MAX) throw new Error(`value exceeds ${VALUE_MAX} bytes`)
      const all = JSON.parse(text)
      if (!Object.hasOwn(all, k) && Object.keys(all).length >= KEYS_MAX) throw new Error(`storage exceeds the ${KEYS_MAX}-key limit`)
      const next = JSON.stringify({ ...all, [k]: JSON.parse(one) }, null, 2)
      if (Buffer.byteLength(next, 'utf8') > FILE_MAX) throw new Error(`storage exceeds ${FILE_MAX} bytes`)
      text = next
      sets.push(k)
    },
    delete: async (k: string): Promise<void> => {
      if (s.failSet) throw new Error(s.failSet)
      const all = JSON.parse(text)
      delete all[k]
      text = JSON.stringify(all, null, 2)
    }
  }
  return s
}
