/**
 * The standard library and the few things formulas are given on top of it, as
 * the compiler reads them: of every package its interface (`.mi`), which
 * compiling needs, and its code (`.core`), which linking needs.
 */

import { readArchive } from './archive.ts'

export interface LibraryAbout {
  /** the compiler that made these files and the only one that reads them */
  readonly compiler: string
  /** a hash over the published archive of the sources they were made from */
  readonly sources: string
  /** a hash over this plugin's own packages under `moonbit/` */
  readonly ours: string
  /** the packages, every one after those it needs */
  readonly packages: readonly string[]
  /** the types and traits a formula sees without asking */
  readonly types: readonly string[]
}

export interface Library extends LibraryAbout {
  /** hex, over the whole archive: the library's part in what made a program */
  readonly identity: string
  readonly interfaceOf: (name: string) => Uint8Array
  readonly codeOf: (name: string) => Uint8Array
}

export const libraryFrom = (bytes: Uint8Array, identity: string): Library => {
  const { about, files } = readArchive<LibraryAbout>(bytes)
  const file = (name: string): Uint8Array => {
    const found = files.get(name)
    if (found === undefined) throw new Error(`the library has no ${name}`)
    return found
  }
  return {
    ...about,
    identity,
    interfaceOf: (name) => file(`${name}.mi`),
    codeOf: (name) => file(`${name}.core`),
  }
}
