import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { Maker, identityOf } from '../scripts/library.ts'
import { BUILD, SOURCES } from '../scripts/official.ts'
import { oursSha256, ourPackages, preludeTypes } from '../scripts/packages.ts'
import { readArchive } from '../src/compiler/archive.ts'
import type { LibraryAbout } from '../src/compiler/library.ts'
import { LIBRARY, freshCompiler } from '../src/compiler/node.ts'

// The compiler comes from npm, its library and the native tools from the
// makers' own host, and the library is made here and committed. These say
// when the four are no longer one.

const { version } = JSON.parse(
  fs.readFileSync(
    path.join(
      path.dirname(createRequire(import.meta.url).resolve('@moonbit/moonc-worker')),
      'package.json',
    ),
    'utf8',
  ),
) as { version: string }

const { about, files } = readArchive<LibraryAbout>(gunzipSync(fs.readFileSync(LIBRARY)))

describe('the library formulas are compiled with', () => {
  it('is of the same build as the compiler and the native tools', () => {
    const revision = (one: string) => one.slice(one.indexOf('+') + 1)
    expect(revision(version)).toBe(revision(BUILD))
    expect(about.compiler).toBe(version)
    expect(about.sources).toBe(SOURCES.sha256)
    expect(about.identity).toBe(identityOf(files))
  })

  it('was made of the packages beside it', () => {
    expect(about.ours).toBe(oursSha256())
    expect(about.types).toEqual(preludeTypes())
  })

  it('has in it, byte for byte, what those packages compile to', () => {
    const kept = (name: string) => ({
      mi: files.get(`${name}.mi`)!,
      core: files.get(`${name}.core`)!,
    })
    const ours = ourPackages()
    const official = about.packages.filter((name) => !ours.some((one) => one.name === name))
    expect(official).toEqual(['moonbitlang/core/builtin', 'moonbitlang/core/bigint'])
    const maker = new Maker(
      freshCompiler,
      official.map((name) => [name, kept(name)] as const),
    )
    for (const one of ours) maker.make(one)
    for (const name of about.packages) {
      const made = maker.built.get(name)!
      expect(Buffer.compare(made.mi, kept(name).mi), `${name}.mi`).toBe(0)
      expect(Buffer.compare(made.core, kept(name).core), `${name}.core`).toBe(0)
    }
  })
})
