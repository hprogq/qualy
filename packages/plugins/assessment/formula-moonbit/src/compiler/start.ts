/**
 * Starting the official compiler, which is a script and not a module.
 *
 * It is handed what it looks for around itself: no process and nothing to
 * listen to, so the same of its code runs in the sandbox as on a page, and a
 * console that keeps what it would otherwise print of every formula.
 */

import type { buildPackage, linkCore } from '@moonbit/moonc-worker'

/** what is used of the compiler, as `@moonbit/moonc-worker` has it */
export interface Compiler {
  readonly buildPackage: typeof buildPackage
  readonly linkCore: typeof linkCore
}

/** its script, as a function of what it looks for around itself */
export type CompilerScript = (module: { exports: unknown }, around: object, console: object) => void

const quiet = Object.freeze({ log: () => undefined, error: () => undefined })

/** a compiler nothing was compiled with before; one remembers what it said */
export const startedCompiler = (script: CompilerScript): Compiler => {
  const module = { exports: {} }
  const around = Object.create(globalThis, {
    process: { value: undefined },
    addEventListener: { value: undefined },
  }) as object
  script(module, around, quiet)
  return module.exports as Compiler
}
