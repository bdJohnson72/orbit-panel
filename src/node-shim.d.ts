// The worker runs in Node (trusted-worker); the Orca typings carry no @types/node, so this declares only what sources.ts calls.
declare module 'node:fs/promises' {
  export function stat(path: string): Promise<{ mtimeMs: number; birthtimeMs: number; size: number; isFile(): boolean; isDirectory(): boolean }>
  export function readFile(path: string, enc: 'utf8'): Promise<string>
  export function readdir(path: string): Promise<string[]>
  export function open(path: string, flags: string): Promise<{
    stat(): Promise<{ size: number }>
    read(buf: Uint8Array, offset: number, length: number, position: number): Promise<unknown>
    readFile(enc: 'utf8'): Promise<string>
    close(): Promise<void>
  }>
}
declare module 'node:os' {
  export function homedir(): string
}
declare module 'node:path' {
  export function join(...parts: string[]): string
  export function dirname(path: string): string
  export function resolve(...parts: string[]): string
  export function isAbsolute(path: string): boolean
  export const delimiter: string
}
declare const process: { env: Record<string, string | undefined> }
declare const Buffer: { alloc(n: number): Uint8Array & { toString(enc: 'utf8'): string } }
declare namespace NodeJS {
  interface ErrnoException extends Error {
    code?: string
  }
}
declare module 'node:child_process' {
  export function execFile(
    file: string,
    args: string[],
    options: { timeout?: number; maxBuffer?: number; windowsHide?: boolean; env?: Record<string, string | undefined> },
    callback: (error: (Error & { code?: string | number; killed?: boolean }) | null, stdout: string, stderr: string) => void
  ): { kill(): void; stdin?: { on(event: 'error', f: (e: unknown) => void): void; end(text: string): void } | null }
}
