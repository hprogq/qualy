/**
 * The compiler and its library where there is a disk: in the sandbox, and in
 * tests.
 */

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import { gunzipSync } from 'node:zlib'
import { libraryFrom, type Compiler, type Library } from './index.ts'

const COMPILER = '@moonbit/moonc-worker'

/** the library this plugin has, see `scripts/library.ts` */
export const LIBRARY = new URL('../../library/compiler.library.gz', import.meta.url)

/** what the compiler's file looks for around itself */
type Start = (module: { exports: unknown }, around: object, console: object) => void

const started = new Map<string, Start>()

const read = (file: string): Start => {
  const start = vm.compileFunction(
    fs.readFileSync(file, 'utf8'),
    ['module', 'globalThis', 'console', 'process', 'require'],
    { filename: file },
  ) as Start
  started.set(file, start)
  return start
}

const quiet = Object.freeze({ log: () => undefined, error: () => undefined })

/**
 * A compiler nothing was compiled with before; one remembers what it said.
 *
 * It starts as it does in a browser, where there is no process and no disk to
 * be found: it runs the same code there and here, has nothing to reach for,
 * and keeps to itself what it would otherwise print of every formula.
 */
export const freshCompiler = (
  file = createRequire(import.meta.url).resolve(COMPILER),
): Compiler => {
  const module = { exports: {} }
  const around = Object.create(globalThis, {
    process: { value: undefined },
    addEventListener: { value: undefined },
  }) as object
  ;(started.get(file) ?? read(file))(module, around, quiet)
  return module.exports as Compiler
}

/** what a library file is called by where it is recorded */
export const identityOf = (packed: Uint8Array): string =>
  createHash('sha256').update(packed).digest('hex')

export const readLibrary = (file: URL | string): Library => {
  const packed = fs.readFileSync(file)
  return libraryFrom(gunzipSync(packed), identityOf(packed))
}
