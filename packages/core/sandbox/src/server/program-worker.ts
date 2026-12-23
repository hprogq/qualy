/** Runs programs. One is compiled once and then run afresh for every call. */

import { createHash } from 'node:crypto'
import {
  ProgramFailure,
  callProgram,
  inspectProgram,
  loadProgram,
  type LoadedProgram,
} from '@qualy/program'
import type { ProgramOutcome } from '../protocol.ts'
import { Refused, attend } from './attend.ts'

export interface ProgramRequest {
  readonly program: Uint8Array
  readonly calls: readonly (readonly string[])[]
}

/** compiled programs kept, the one longest out of use going first */
const KEPT = 64
const kept = new Map<string, LoadedProgram>()

const loaded = (bytes: Uint8Array): LoadedProgram => {
  // by what they hash to here, whatever anybody said they do
  const key = createHash('sha256').update(bytes).digest('hex')
  const known = kept.get(key)
  kept.delete(key)
  let program = known
  if (program === undefined) {
    const issues = inspectProgram(bytes)
    if (issues.length > 0) throw new Refused(`not a program: ${issues.join(', ')}`)
    program = loadProgram(bytes)
  }
  kept.set(key, program)
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!)
  return program
}

attend<ProgramRequest>(({ program, calls }, say) => {
  const ready = loaded(program)
  for (const values of calls) {
    let outcome: ProgramOutcome
    const before = process.threadCpuUsage()
    try {
      const answer = callProgram(ready, values)
      const { user, system } = process.threadCpuUsage(before)
      outcome = { ...answer, cpuMs: (user + system) / 1_000 }
    } catch (error) {
      if (!(error instanceof ProgramFailure)) throw error
      outcome = { failed: error.kind }
    }
    say(outcome)
  }
})
