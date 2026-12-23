/**
 * The standard library as formulas have it, package by package.
 *
 * Of the official one it is what exact numbers need, in the files meant for
 * WebAssembly; in place of the official prelude comes the one under
 * `moonbit/`, which names little more than a formula has a use for, and beside
 * it `formula`, which has the numbers, the dates and the refusing. Both are
 * called the standard library's, because only what is in there can be used
 * without being asked for.
 *
 * The compiler's library and the language server's are made of this same list.
 */

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export interface Package {
  readonly name: string
  readonly needs: readonly { readonly name: string; readonly alias: string }[]
  readonly files: readonly (readonly [name: string, text: string])[]
}

const CORE = 'moonbitlang/core'
export const BUILTIN: string = `${CORE}/builtin`
export const PRELUDE: string = `${CORE}/prelude`

const OURS = path.join(import.meta.dirname, '..', 'moonbit')

/** what a package needs, and which of its files are for this target */
const readPackage = (name: string, directory: string): Package => {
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
    const listed = list.some((one) => one === 'wasm' || one === 'release')
    return list[0] === 'not' ? !listed : listed
  }
  const files = fs
    .readdirSync(directory)
    .filter((file) => file.endsWith('.mbt') && !/_(?:wb)?test\.mbt$/.test(file) && meant(file))
    .sort()
    .map((file) => [file, fs.readFileSync(path.join(directory, file), 'utf8')] as const)
  return { name, needs, files }
}

/** the packages of the official library, every one after those it needs */
export const officialPackages = (sources: string): readonly Package[] => {
  const found = new Map<string, Package>()
  const visit = (name: string): void => {
    if (found.has(name)) return
    const one = readPackage(name, path.join(sources, name.slice(CORE.length + 1)))
    for (const need of one.needs) visit(need.name)
    found.set(name, one)
  }
  visit(`${CORE}/bigint`)
  return [...found.values()]
}

/** the packages under `moonbit/`, in the order they need each other */
export const ourPackages = (): readonly Package[] => [
  readPackage(`${CORE}/formula`, path.join(OURS, 'formula')),
  readPackage(PRELUDE, path.join(OURS, 'prelude')),
  readPackage('qualy/wire', path.join(OURS, 'wire')),
]

/** a hash over the packages under `moonbit/` */
export const oursSha256 = (): string => {
  const all = createHash('sha256')
  for (const { name, needs, files } of ourPackages()) {
    all.update(`${JSON.stringify([name, needs])}\0`)
    for (const [file, text] of files) all.update(`${file}\0${text}\0`)
  }
  return all.digest('hex')
}

/** the types and traits the prelude hands to a formula */
export const preludeTypes = (): readonly string[] =>
  ourPackages()
    .find(({ name }) => name === PRELUDE)!
    .files.flatMap(([, text]) => [...text.matchAll(/\b(?:type|trait) (\w+)/g)])
    .map(([, name]) => name!)
