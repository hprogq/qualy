/**
 * Makes the standard library formulas are compiled with, from its sources.
 *
 *   pnpm --filter @qualy/plugin-assessment-formula-moonbit library
 *
 * A compiler reads only what a compiler of its own day wrote, and the official
 * library is published as sources alone, so it is made here: from the commit
 * of the compiler's day, by that compiler, with nothing changed in it. On top
 * of it come the packages under `moonbit/`, which are this plugin's own.
 *
 * It is made twice. The compiler's is what programs are made with. The
 * editor's is for the language server that completes and explains while
 * somebody types: the official one for browsers was last published in June
 * 2026 and reads the library of June. It never judges a formula, so all a
 * difference between the two can do is have it suggest something the compiler
 * no longer has; those names are worked out here (`withdrawn`), for the editor
 * to leave out.
 *
 * Runs only when a version below changes. `tests/library.test.ts` holds what
 * is committed against the sources and the installed compiler.
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { packArchive } from '../src/compiler/archive.ts'
import type { Compiler } from '../src/compiler/index.ts'
import type { LibraryAbout } from '../src/compiler/library.ts'
import { freshCompiler } from '../src/compiler/node.ts'

const PLUGIN = path.join(import.meta.dirname, '..')
const CORE = 'moonbitlang/core'
const PRELUDE: string = `${CORE}/prelude`

interface Make {
  readonly file: string
  /** the commit of moonbitlang/core of the compiler's day, and a hash over what is read of it */
  readonly sources: string
  readonly sourcesSha256: string
  /** files of ours only a newer compiler can read or has a need for */
  readonly without: readonly string[]
  /** of the packages made, the ones worth keeping */
  readonly keeps: readonly string[]
  readonly withCode: boolean
}

const COMPILER: Make = {
  file: 'compiler.library.gz',
  sources: 'f157f574d3afc3c50df96b15682d2e0eb671d08a',
  sourcesSha256: 'c78d337bdddce86624318e12568c63e3821628c2f4c8c1e1f8346d050bd096fe',
  without: [],
  keeps: [`${CORE}/builtin`, `${CORE}/bigint`, 'qualy/formula', 'qualy/wire', PRELUDE],
  withCode: true,
}

const EDITOR: Make = {
  file: 'editor.library.gz',
  sources: 'dd68cced56624ac032f96cf3c2428fe08200a6bb',
  sourcesSha256: '4eba2439a69c3f1d63a8476143ec314478a3ab217d4265a5446f3a6c246a1da2',
  without: ['prelude/primitives.mbt', 'formula/methods.mbt'],
  keeps: [`${CORE}/builtin`, `${CORE}/bigint`, 'qualy/formula', PRELUDE],
  withCode: false,
}

/** the compiler of the language server's day: used here and nowhere else */
const EDITOR_COMPILER = {
  version: '0.1.202606094',
  integrity:
    'sha512-win38k3+rtjiwUaYM46Qmk+qU3ln9nPn47n+Sa+ec7rFMN/Ls1l9tmQ8pJmXcUIK2r9utZJoKkeC2B4aOr7kNg==',
}

const load = createRequire(import.meta.url)

const fetched = async (url: string): Promise<Buffer> => {
  const answer = await fetch(url)
  if (!answer.ok) throw new Error(`${url} answered ${String(answer.status)}`)
  return Buffer.from(await answer.arrayBuffer())
}

const unpacked = (archive: Buffer, into: string): string => {
  fs.mkdirSync(into, { recursive: true })
  const file = path.join(into, 'archive.tgz')
  fs.writeFileSync(file, archive)
  execFileSync('tar', ['-xzf', file, '-C', into, '--strip-components=1'])
  fs.rmSync(file)
  return into
}

/** what a package of the library needs, and which of its files are for this target */
const readPackage = (sources: string, name: string) => {
  const directory = path.join(sources, name)
  const about = fs.readFileSync(path.join(directory, 'moon.pkg'), 'utf8').replace(/\/\/.*/g, '')
  const needs: { name: string; alias: string }[] = []
  for (const [, condition, list, purpose] of about.matchAll(
    /(?:#cfg\((.*)\)\s*)?import\s*\{([^}]*)\}\s*(?:for\s+"(\w+)")?/g,
  )) {
    if (purpose !== undefined) continue
    if (condition !== undefined && condition !== 'not(target="wasm-gc")') {
      throw new Error(`${name} is imported from under a condition nobody has read: ${condition}`)
    }
    for (const [, needed, alias] of list!.matchAll(/"([^"]+)"\s*(?:@([\w/]+))?/g)) {
      needs.push({ name: needed!, alias: alias ?? path.posix.basename(needed!) })
    }
  }
  const targets = new Map(
    [
      ...(/targets:\s*\{([^}]*)\}/.exec(about)?.[1] ?? '').matchAll(/"([^"]+)":\s*\[([^\]]*)\]/g),
    ].map(([, file, list]) => [file!, [...list!.matchAll(/"([^"]+)"/g)].map(([, one]) => one!)]),
  )
  const meant = (file: string): boolean => {
    const list = targets.get(file)
    if (list === undefined) return !/\.(?:js|native|llvm|wasm-gc)\.mbt$/.test(file)
    const named = list.some((one) => one === 'wasm' || one === 'release')
    return list[0] === 'not' ? !named : named
  }
  const files = fs
    .readdirSync(directory)
    .filter((file) => file.endsWith('.mbt') && !/_(?:wb)?test\.mbt$/.test(file) && meant(file))
    .sort()
    .map((file) => [file, fs.readFileSync(path.join(directory, file), 'utf8')] as [string, string])
  return { needs, files }
}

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

  make(
    name: string,
    files: readonly (readonly [string, string])[],
    needs: readonly { name: string; alias: string }[],
  ): void {
    const file = (one: string): [string, Uint8Array] => [
      `/library/${one}/${path.posix.basename(one)}.mi`,
      this.built.get(one)!.mi,
    ]
    const before = [...this.built.keys()].filter((one) => one !== name)
    const standard =
      name === `${CORE}/abort` || name === `${CORE}/builtin`
        ? []
        : before.filter((one) => one === `${CORE}/builtin` || one === PRELUDE)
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
    const said = diagnostics.map((one) => JSON.parse(one) as Record<string, string>)
    // the library's own warnings are its authors'; ours are ours to have none of
    const wrong = said.filter(({ level }) => level === 'error' || !name.startsWith(CORE))
    if (mi === undefined || core === undefined || wrong.length > 0) {
      const lines = wrong.map(({ path: file, loc, message }) => `${file}:${loc} ${message}`)
      throw new Error(`${name} does not compile:\n${lines.join('\n')}`)
    }
    this.built.set(name, { mi, core })
  }
}

/** the packages under `moonbit/`, made on top of what the library already is */
export const makeOurs = (maker: Maker, without: readonly string[]): void => {
  const files = (name: string): [string, string][] =>
    fs
      .readdirSync(path.join(PLUGIN, 'moonbit', name))
      .filter((file) => file.endsWith('.mbt') && !without.includes(`${name}/${file}`))
      .sort()
      .map((file) => [file, fs.readFileSync(path.join(PLUGIN, 'moonbit', name, file), 'utf8')])
  const builtin = { name: `${CORE}/builtin`, alias: 'builtin' }
  const bigint = { name: `${CORE}/bigint`, alias: 'bigint' }
  const formula = { name: 'qualy/formula', alias: 'formula' }
  // what the language itself has to offer is a prelude too, and the one our
  // own packages are written with
  const prelude = files('prelude')
  maker.make(
    PRELUDE,
    prelude.filter(([file]) => file !== 'formula.mbt'),
    [builtin, bigint],
  )
  maker.make('qualy/formula', files('formula'), [builtin, bigint])
  maker.make('qualy/wire', files('wire'), [builtin, formula])
  maker.make(PRELUDE, prelude, [builtin, bigint, formula])
}

/** a hash over the packages under `moonbit/`, whichever of them a library has use for */
export const oursSha256 = (): string => {
  const root = path.join(PLUGIN, 'moonbit')
  const all = createHash('sha256')
  for (const file of (fs.readdirSync(root, { recursive: true }) as string[]).sort()) {
    if (!file.endsWith('.mbt')) continue
    all.update(`${file.replaceAll('\\', '/')}\0${fs.readFileSync(path.join(root, file), 'utf8')}\0`)
  }
  return all.digest('hex')
}

/** the types and traits the prelude hands to a formula */
export const preludeTypes = (): readonly string[] => {
  const directory = path.join(PLUGIN, 'moonbit/prelude')
  return fs
    .readdirSync(directory)
    .sort()
    .flatMap((file) => [
      ...fs.readFileSync(path.join(directory, file), 'utf8').matchAll(/\b(?:type|trait) (\w+)/g),
    ])
    .map(([, name]) => name!)
}

/** every method a package offers and has not told people to stop using, its other names included */
const methodsOf = (sources: string): ReadonlySet<string> => {
  const found = new Set<string>()
  for (const name of ['builtin', 'bigint']) {
    let deprecated = false
    let aliases: string[] = []
    const list = fs.readFileSync(path.join(sources, name, 'pkg.generated.mbti'), 'utf8')
    for (const line of list.split('\n')) {
      if (line.startsWith('#deprecated')) deprecated = true
      const alias = /^#alias\((\w+)\)/.exec(line)
      if (alias !== null) aliases.push(alias[1]!)
      if (line.startsWith('#')) continue
      const method = /^pub fn(?:\[[^\]]*\])? (\w+)::(\w+)/.exec(line)
      if (method !== null) {
        // one type, known by its other name in the newer list
        const type = method[1]!.replace(/^(U?Int)32$/, '$1')
        if (!deprecated) found.add(`${type}::${method[2]!}`)
        for (const other of aliases) found.add(`${type}::${other}`)
      }
      deprecated = false
      aliases = []
    }
  }
  return found
}

const make = async (
  plan: Make,
  worker: string,
  version: string,
  sources: string,
  extra: Readonly<Record<string, unknown>> = {},
): Promise<void> => {
  const maker = new Maker(() => freshCompiler(worker))
  const read = createHash('sha256')
  const visit = (name: string): void => {
    if (maker.built.has(name)) return
    const { needs, files } = readPackage(sources, name.slice(CORE.length + 1))
    for (const need of needs) visit(need.name)
    for (const [file, text] of files) read.update(`${name}/${file}\0${text}\0`)
    maker.make(name, files, needs)
    console.log(`${name}: ${String(files.length)} files`)
  }
  visit(`${CORE}/bigint`)
  const sha256 = read.digest('hex')
  if (sha256 !== plan.sourcesSha256) {
    throw new Error(`the sources of ${plan.file} hash to ${sha256}, which is not what is written`)
  }
  makeOurs(maker, plan.without)
  const about: LibraryAbout = {
    compiler: version,
    sources: plan.sources,
    ours: oursSha256(),
    packages: plan.keeps,
    types: preludeTypes(),
    ...extra,
  }
  const files = new Map<string, Uint8Array>()
  for (const name of plan.keeps) {
    const { mi, core } = maker.built.get(name)!
    files.set(`${name}.mi`, mi)
    if (plan.withCode) files.set(`${name}.core`, core)
  }
  const whole = packArchive({ about, files })
  const packed = gzipSync(whole, { level: 9 })
  fs.writeFileSync(path.join(PLUGIN, 'library', plan.file), packed)
  console.log(`${plan.file}: ${String(whole.length)} bytes, ${String(packed.length)} packed`)
}

const main = async (): Promise<void> => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-moonbit-library-'))
  try {
    const sources = async (plan: Make): Promise<string> =>
      unpacked(
        await fetched(`https://codeload.github.com/${CORE}/tar.gz/${plan.sources}`),
        path.join(scratch, plan.sources),
      )
    const [newer, older] = await Promise.all([sources(COMPILER), sources(EDITOR)])

    const installed = load.resolve('@moonbit/moonc-worker')
    const { version } = JSON.parse(
      fs.readFileSync(path.join(path.dirname(installed), 'package.json'), 'utf8'),
    ) as { version: string }
    await make(COMPILER, installed, version, newer)

    const packed = await fetched(
      `https://registry.npmjs.org/@moonbit/moonc-worker/-/moonc-worker-${EDITOR_COMPILER.version}.tgz`,
    )
    const integrity = `sha512-${createHash('sha512').update(packed).digest('base64')}`
    if (integrity !== EDITOR_COMPILER.integrity) throw new Error(`it is another file: ${integrity}`)
    const script = path.join(unpacked(packed, path.join(scratch, 'compiler')), 'moonc-worker.js')
    // this one was published as a finished worker, whose last statement offers
    // the compiler to whoever holds the other end; here it is asked directly
    const offered = /\w+\((\w+)\);\s*(?:\/\*\*[\s\S]*?\*\/\s*)?$/
    const text = fs.readFileSync(script, 'utf8')
    const asked = path.join(scratch, 'compiler', 'compiler.cjs')
    fs.writeFileSync(asked, text.replace(offered, 'module.exports=$1;'))
    const current = methodsOf(newer)
    await make(EDITOR, asked, EDITOR_COMPILER.version, older, {
      withdrawn: [...methodsOf(older)].filter((name) => !current.has(name)).sort(),
    })
  } finally {
    fs.rmSync(scratch, { recursive: true })
  }
}

if (process.argv[1] === import.meta.filename) await main()
