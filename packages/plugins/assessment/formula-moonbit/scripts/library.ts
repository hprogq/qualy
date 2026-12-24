/**
 * Makes the standard library formulas are compiled with, from its sources.
 *
 *   pnpm --filter @qualy/plugin-assessment-formula-moonbit library
 *
 * The official library is published as sources and a compiler reads only what
 * a compiler of its own day wrote, so it is made here: from the sources of the
 * compiler's own build, by that compiler, and committed.
 *
 * Runs only when the build in ./official.ts or a file under `moonbit/`
 * changes. `tests/library.test.ts` holds what is committed against both.
 */

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { packArchive } from '../src/compiler/archive.ts'
import type { Compiler } from '../src/compiler/index.ts'
import type { LibraryAbout } from '../src/compiler/library.ts'
import { LIBRARY, freshCompiler } from '../src/compiler/node.ts'
import { SOURCES, download, inScratch, unpack } from './official.ts'
import {
  BUILTIN,
  PRELUDE,
  officialPackages,
  oursSha256,
  ourPackages,
  preludeTypes,
  type Package,
} from './packages.ts'

/** the packages a formula is compiled and linked with; the others only went into making these */
const KEPT: readonly string[] = [
  BUILTIN,
  'moonbitlang/core/bigint',
  ...ourPackages().map(({ name }) => name),
]

interface Built {
  readonly mi: Uint8Array
  readonly core: Uint8Array
}

/** compiles packages one after another, each against the ones before it */
export class Maker {
  readonly built: Map<string, Built>
  readonly #compiler: () => Compiler

  constructor(compiler: () => Compiler, built: Iterable<readonly [string, Built]> = []) {
    this.#compiler = compiler
    this.built = new Map(built)
  }

  make({ name, needs, files }: Package): void {
    const file = (one: string): [string, Uint8Array] => [
      `/library/${one}/${path.posix.basename(one)}.mi`,
      this.built.get(one)!.mi,
    ]
    const before = [...this.built.keys()]
    const standard = before.filter((one) => one === BUILTIN || one === PRELUDE)
    const direct = new Set(needs.map((one) => one.name))
    const { mi, core, diagnostics } = this.#compiler().buildPackage({
      mbtFiles: files.map(([one, text]) => [one, text]),
      stdMiFiles: standard.map(file),
      miFiles: needs.map((one) => [`${file(one.name)[0]}:${one.alias}`, file(one.name)[1]]),
      indirectImportMiFiles: before
        .filter((one) => !direct.has(one) && !standard.includes(one))
        .map(file),
      target: 'wasm',
      pkg: name,
      pkgSources: [...before, name].map((one) => `${one}:/${one}`),
      isMain: false,
      errorFormat: 'json',
      enableValueTracing: false,
      noOpt: false,
    })
    // the official packages' warnings are their authors'; ours have none
    const ours = ourPackages().some((one) => one.name === name)
    const wrong = diagnostics
      .map((one) => JSON.parse(one) as Record<string, string>)
      .filter(({ level }) => level === 'error' || ours)
    if (mi === undefined || core === undefined || wrong.length > 0) {
      const lines = wrong.map(({ path: where, loc, message }) => `${where}:${loc} ${message}`)
      throw new Error(`${name} does not compile:\n${lines.join('\n')}`)
    }
    this.built.set(name, { mi, core })
  }
}

/** over every file, its name and how long it is included */
export const identityOf = (files: ReadonlyMap<string, Uint8Array>): string => {
  const hash = createHash('sha256')
  for (const [name, bytes] of files) hash.update(`${name} ${String(bytes.length)}\n`).update(bytes)
  return hash.digest('hex')
}

const main = async (): Promise<void> => {
  const sources = await download(SOURCES)
  await inScratch(async (scratch) => {
    unpack(sources, scratch)
    const maker = new Maker(freshCompiler)
    for (const one of [...officialPackages(path.join(scratch, 'core')), ...ourPackages()]) {
      maker.make(one)
      console.log(`${one.name}: ${String(one.files.length)} files`)
    }
    const installed = createRequire(import.meta.url).resolve('@moonbit/moonc-worker')
    const { version } = JSON.parse(
      fs.readFileSync(path.join(path.dirname(installed), 'package.json'), 'utf8'),
    ) as { version: string }
    const files = new Map<string, Uint8Array>()
    for (const name of KEPT) {
      const { mi, core } = maker.built.get(name)!
      files.set(`${name}.mi`, mi)
      files.set(`${name}.core`, core)
    }
    const about: LibraryAbout = {
      compiler: version,
      sources: SOURCES.sha256,
      ours: oursSha256(),
      packages: KEPT,
      types: preludeTypes(),
      identity: identityOf(files),
    }
    const whole = packArchive({ about, files })
    const packed = gzipSync(whole, { level: 9 })
    fs.writeFileSync(LIBRARY, packed)
    console.log(`${String(whole.length)} bytes, ${String(packed.length)} packed`)
  })
}

if (process.argv[1] === import.meta.filename) await main()
