// The worker runs in Node (trusted-worker); the Orca typings carry no @types/node, so this declares only what sources.ts and claude-switch.ts call.
declare module 'node:fs/promises' {
  export function stat(path: string): Promise<{ mtimeMs: number; birthtimeMs: number; size: number; isFile(): boolean; isDirectory(): boolean; mode: number; nlink: number }>
  export function lstat(path: string): Promise<unknown>
  export function access(path: string, mode: number): Promise<void>
  export function chmod(path: string, mode: number): Promise<void>
  export function rename(from: string, to: string): Promise<void>
  export function unlink(path: string): Promise<void>
  export function readFile(path: string, enc: 'utf8'): Promise<string>
  export function realpath(path: string): Promise<string>
  export function readdir(path: string): Promise<string[]>
  export function open(path: string, flags: string, mode?: number): Promise<{
    stat(): Promise<{ size: number }>
    read(buf: Uint8Array, offset: number, length: number, position: number): Promise<unknown>
    readFile(enc: 'utf8'): Promise<string>
    writeFile(text: string): Promise<void>
    sync(): Promise<void>
    close(): Promise<void>
  }>
}
declare module 'node:crypto' {
  export function createHash(name: string): { update(text: string): { digest(enc: 'hex'): string } }
}
declare module 'node:os' {
  export function homedir(): string
}
declare module 'node:path' {
  export function join(...parts: string[]): string
  export function basename(path: string): string
  export function dirname(path: string): string
  export function resolve(...parts: string[]): string
  export function isAbsolute(path: string): boolean
  export const delimiter: string
}
declare const process: { env: Record<string, string | undefined>; platform: string }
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
    options: { timeout?: number; maxBuffer?: number; windowsHide?: boolean; cwd?: string; env?: Record<string, string | undefined> },
    callback: (error: (Error & { code?: string | number; killed?: boolean }) | null, stdout: string, stderr: string) => void
  ): { kill(): void; stdin?: { on(event: 'error', f: (e: unknown) => void): void; end(text: string): void } | null }
}
