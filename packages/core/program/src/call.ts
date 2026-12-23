/**
 * One run of a program: a fresh instance, the values, the answer.
 *
 * Fresh every time, because an instance keeps whatever the last run left in
 * its memory: two people's results must not be able to touch, and the same
 * values must give the same answer whoever was scored before. An instance of a
 * compiled module is made in microseconds.
 *
 * Nothing here ends a run that does not end. Whoever calls this does so on a
 * thread it can throw away.
 */

import { END, PROGRAM_LIMITS } from './interface.ts'
import { wasm, type WasmModule } from './wasm.ts'

/** a program ready to be run, any number of times */
export interface LoadedProgram {
  readonly module: WasmModule
}

export interface ProgramAnswer {
  /** what `run` answered; its meaning is the caller's */
  readonly status: number
  /** what it said, as far as an answer is listened to */
  readonly text: string
}

/**
 * `broke`: it stopped itself - a failed check of the language's, a division
 * by zero, or its fixed memory was not enough; WebAssembly says no more than
 * that. `too-deep`: it called itself until the stack ran out. `overrun`: it
 * did not come back in its time, which only whoever ended its thread can say.
 */
export type ProgramFailureKind = 'given-too-long' | 'broke' | 'too-deep' | 'overrun'

export class ProgramFailure extends Error {
  readonly kind: ProgramFailureKind

  constructor(kind: ProgramFailureKind, cause?: unknown) {
    super(`the program failed: ${kind}`, { cause })
    this.name = 'ProgramFailure'
    this.kind = kind
  }
}

/** compiles the bytes; what they are has been proved by `inspectProgram` */
export const loadProgram = (bytes: Uint8Array): LoadedProgram => ({
  module: new (wasm().Module)(bytes),
})

interface Exports {
  readonly put: (unit: number) => void
  readonly run: () => number
  readonly take: () => number
}

export const callProgram = (program: LoadedProgram, values: readonly string[]): ProgramAnswer => {
  let given = 0
  for (const value of values) given += value.length + 1
  if (given > PROGRAM_LIMITS.givenUnits) throw new ProgramFailure('given-too-long')
  try {
    const { put, run, take } = new (wasm().Instance)(program.module, {})
      .exports as unknown as Exports
    for (const value of values) {
      for (let index = 0; index < value.length; index += 1) put(value.charCodeAt(index))
      put(END)
    }
    const status = run()
    const units: number[] = []
    while (units.length < PROGRAM_LIMITS.answerUnits) {
      const unit = take()
      if (unit === END) break
      units.push(unit)
    }
    return { status, text: String.fromCharCode(...units) }
  } catch (cause) {
    if (cause instanceof ProgramFailure) throw cause
    // an engine that runs out of stack says so with a RangeError; every other
    // way a program can stop is a trap
    if (cause instanceof RangeError) throw new ProgramFailure('too-deep', cause)
    if (cause instanceof wasm().RuntimeError) throw new ProgramFailure('broke', cause)
    throw cause
  }
}
