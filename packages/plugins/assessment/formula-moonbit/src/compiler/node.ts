/**
 * The compiler and its library where there is a disk: in the sandbox, and in
 * tests.
 */

import fs from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import { gunzipSync } from 'node:zlib'
import { libraryFrom, type Library } from './library.ts'
import { startedCompiler, type Compiler, type CompilerScript } from './start.ts'

const COMPILER = '@moonbit/moonc-worker'

/** the library this plugin has, see `scripts/library.ts` */
export const LIBRARY = new URL('../../library/compiler.library.gzip', import.meta.url)

const read = new Map<string, CompilerScript>()

const scriptOf = (file: string): CompilerScript => {
  const script =
    read.get(file) ??
    (vm.compileFunction(
      fs.readFileSync(file, 'utf8'),
      ['module', 'globalThis', 'console', 'process', 'require'],
      { filename: file },
    ) as CompilerScript)
  read.set(file, script)
  return script
}

export const freshCompiler = (file = createRequire(import.meta.url).resolve(COMPILER)): Compiler =>
  startedCompiler(scriptOf(file))

export const readLibrary = (file: URL | string): Library =>
  libraryFrom(gunzipSync(fs.readFileSync(file)))
