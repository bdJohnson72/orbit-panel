// The store images. Orca's manifest schema asks for a 16:10 cover (1600x1000 recommended), at least 800x500, at most 1 MB, and 16:10
// screenshots at least 1280x800, at most 1.5 MB, PNG, JPEG or WEBP. `orca plugin validate` does not check the ratio, so this test does.
// The tracked tree is the public build, so the images the next release ships are the ones this test reads.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const MAX_BYTES = 1024 * 1024
const SHOT_MAX_BYTES = 1.5 * 1024 * 1024

/** A JPEG's pixel size from its first SOF0 or SOF2 marker, or null when there is none. */
function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null
  let i = 2
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null
    const marker = b[i + 1]
    const len = (b[i + 2] << 8) | b[i + 3]
    if (marker === 0xc0 || marker === 0xc2) return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] }
    i += 2 + len
  }
  return null
}

/** Why an image of this size fails the store's shape rule (16:10, at least min), or '' when it fits. A cover's min is 800x500. */
function shapeProblem(s: { width: number; height: number }, min = { width: 800, height: 500 }): string {
  if (s.width * 10 !== s.height * 16) return `${s.width}x${s.height} is not 16:10`
  if (s.width < min.width || s.height < min.height) return `${s.width}x${s.height} is under ${min.width}x${min.height}`
  return ''
}
const SHOT_MIN = { width: 1280, height: 800 }

/** The header bytes of a baseline JPEG of this size: enough for jpegSize, not a viewable image. */
function jpegHeader(width: number, height: number): Uint8Array {
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
}

test('should name assets/cover.jpg in the manifest with an alt, and ship it at 16:10, at least 800x500, under 1024 KB', () => {
  // given
  const manifest = JSON.parse(readFileSync(join(root, 'orca-plugin.json'), 'utf8'))
  // when
  const cover = manifest.cover
  // then
  assert.equal(cover?.path, 'assets/cover.jpg')
  assert.ok(typeof cover.alt === 'string' && cover.alt.trim().length > 0, 'the cover needs an alt')
  const file = join(root, cover.path)
  assert.ok(existsSync(file), `${cover.path} is missing`)
  const size = jpegSize(readFileSync(file))
  assert.ok(size, `${cover.path} is not a JPEG with a size marker`)
  assert.equal(shapeProblem(size), '')
  assert.ok(statSync(file).size < MAX_BYTES, `${cover.path} is ${statSync(file).size} bytes, over 1024 KB`)
})

test('bad control: should reject the old 1280x955 cover and accept 1528x955', () => {
  // given
  const old = jpegHeader(1280, 955)
  // when
  const size = jpegSize(old)
  // then
  assert.deepEqual(size, { width: 1280, height: 955 })
  assert.equal(shapeProblem(size!), '1280x955 is not 16:10')
  assert.equal(shapeProblem(jpegSize(jpegHeader(1528, 955))!), '')
})

test('should show the cover at the top of README, above the first section', () => {
  // given
  const readme = readFileSync(join(root, 'README.md'), 'utf8')
  // when
  const before = readme.split('\n## ')[0]
  // then
  assert.match(before, /!\[[^\]]+\]\(assets\/cover\.jpg\)/)
})

test('should ship each screenshot the manifest names with an alt, at 16:10, at least 1280x800, under 1.5 MB', () => {
  // given
  const manifest = JSON.parse(readFileSync(join(root, 'orca-plugin.json'), 'utf8'))
  // when
  const shots: Array<{ path: string; alt: string }> = manifest.screenshots ?? []
  // then
  assert.ok(shots.length > 0, 'the manifest names no screenshots')
  for (const shot of shots) {
    assert.ok(typeof shot.alt === 'string' && shot.alt.trim().length > 0, `${shot.path} needs an alt`)
    const file = join(root, shot.path)
    assert.ok(existsSync(file), `${shot.path} is missing`)
    const size = jpegSize(readFileSync(file))
    assert.ok(size, `${shot.path} is not a JPEG with a size marker`)
    assert.equal(shapeProblem(size, SHOT_MIN), '', shot.path)
    assert.ok(statSync(file).size <= SHOT_MAX_BYTES, `${shot.path} is ${statSync(file).size} bytes, over 1.5 MB`)
  }
})

test('bad control: should reject a 1280x720 (16:9) screenshot and a 1024x640 one (16:10, under 1280x800), and accept 1600x1000', () => {
  assert.equal(shapeProblem(jpegSize(jpegHeader(1280, 720))!, SHOT_MIN), '1280x720 is not 16:10')
  assert.equal(shapeProblem(jpegSize(jpegHeader(1024, 640))!, SHOT_MIN), '1024x640 is under 1280x800')
  assert.equal(shapeProblem(jpegSize(jpegHeader(1600, 1000))!, SHOT_MIN), '')
})
