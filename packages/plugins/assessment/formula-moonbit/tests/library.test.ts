import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { Maker, makeOurs, oursSha256, preludeTypes } from '../scripts/library.ts'
import { readArchive } from '../src/compiler/archive.ts'
import type { LibraryAbout } from '../src/compiler/library.ts'
import { freshCompiler } from '../src/compiler/node.ts'

// The two files under library/ are made by scripts/library.ts and committed.
// These say when they no longer are what the sources would make.

const read = (name: string) =>
  readArchive<LibraryAbout & { readonly withdrawn?: readonly string[] }>(
    gunzipSync(fs.readFileSync(new URL(`../library/${name}`, import.meta.url))),
  )

describe('the library formulas are compiled with', () => {
  it('was made by the compiler that is installed', () => {
    const installed = createRequire(import.meta.url).resolve('@moonbit/moonc-worker')
    const { version } = JSON.parse(
      fs.readFileSync(path.join(path.dirname(installed), 'package.json'), 'utf8'),
    ) as { version: string }
    expect(read('compiler.library.gz').about.compiler).toBe(version)
  })

  it.each(['compiler.library.gz', 'editor.library.gz'])(
    'was made of the packages beside it: %s',
    (name) => {
      const { about } = read(name)
      expect(about.ours).toBe(oursSha256())
      expect(about.types).toEqual(preludeTypes())
    },
  )

  it('has in it, byte for byte, what those packages compile to', () => {
    const { about, files } = read('compiler.library.gz')
    const kept = (name: string) => ({
      mi: files.get(`${name}.mi`)!,
      core: files.get(`${name}.core`)!,
    })
    const standard = about.packages.filter((name) => /\/(?:builtin|bigint)$/.test(name))
    expect(standard).toHaveLength(2)
    const maker = new Maker(
      freshCompiler,
      standard.map((name) => [name, kept(name)] as const),
    )
    makeOurs(maker, [])
    for (const name of about.packages) {
      const made = maker.built.get(name)!
      expect(Buffer.compare(made.mi, kept(name).mi), `${name}.mi`).toBe(0)
      expect(Buffer.compare(made.core, kept(name).core), `${name}.core`).toBe(0)
    }
  })

  it('knows what the editor must not suggest any more', () => {
    const { about } = read('editor.library.gz')
    // renamed between the two: `has_prefix` now
    expect(about.withdrawn).toContain('Array::starts_with')
    expect(about.withdrawn).not.toContain('Array::push')
    expect(about.withdrawn).not.toContain('Int::max')
  })
})
