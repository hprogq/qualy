/**
 * What makes a WebAssembly module a program, proved from its bytes.
 *
 * It asks nobody for anything: no imports, so no clock, no chance, no file
 * and no network - whatever it says follows from what it was given, and it
 * has no instruction that would say something else on another machine. Its
 * memory is one block whose size is written in the module and cannot grow,
 * and so is its table, which the engine keeps outside of that memory: what a
 * run may take is known before it runs. And it is spoken to in numbers alone,
 * so nobody outside ever reads or writes that memory.
 *
 * One thing is asked apart, of what is compiled from now on (`usesFloats`):
 * the bits of a number that is none (NaN) are the processor's to choose, and a
 * program that looks at them can tell processors apart.
 *
 * Every place that accepts a program asks this first: a language proves what
 * it built, publication proves what it keeps, and the sandbox proves what it
 * is sent, because none of them has to believe the one before.
 */

import { hasFloats, instructionIssue, type InstructionIssue } from './instructions.ts'
import { PROGRAM_EXPORTS, PROGRAM_LIMITS } from './interface.ts'
import { Reader, SECTION, sectionsOf } from './sections.ts'
import { wasm } from './wasm.ts'

export type ProgramIssue =
  | 'too-large'
  | 'not-webassembly'
  | 'asks-for-imports'
  | 'memory-not-fixed'
  | 'memory-too-large'
  | 'table-not-fixed'
  | 'table-too-large'
  | 'interface-missing'
  | InstructionIssue

const I32 = 0x7f
const FUNCTION = 0x60
const FUNCTION_REFERENCE = 0x70

interface Signature {
  readonly takes: readonly number[]
  readonly gives: readonly number[]
}

const same = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((one, index) => one === b[index])

/** the size of a memory or a table, where it has one and the same for good; else null */
const fixedSize = (body: Reader): number | null => {
  const bounded = body.byte() === 1
  const least = body.number()
  return bounded && body.number() === least ? least : null
}

/** why these bytes are no program; empty when they are one */
export const inspectProgram = (bytes: Uint8Array): readonly ProgramIssue[] => {
  if (bytes.length > PROGRAM_LIMITS.programBytes) return ['too-large']
  if (!wasm().validate(bytes)) return ['not-webassembly']

  const issues: ProgramIssue[] = []
  const signatures: Signature[] = []
  const functions: number[] = []
  const exported = new Map<string, number>()
  let memories = 0
  for (const section of sectionsOf(bytes)) {
    const body = new Reader(section.body)
    if (section.id === SECTION.import && body.number() > 0) issues.push('asks-for-imports')
    if (section.id === SECTION.type) {
      const count = body.number()
      for (let index = 0; index < count; index += 1) {
        // anything but a plain function type belongs to a later WebAssembly,
        // and no program needs one: it reads as a signature nothing matches
        if (body.byte() !== FUNCTION) return [...issues, 'interface-missing']
        signatures.push({
          takes: [...body.take(body.number())],
          gives: [...body.take(body.number())],
        })
      }
    }
    if (section.id === SECTION.function) {
      const count = body.number()
      for (let index = 0; index < count; index += 1) functions.push(body.number())
    }
    if (section.id === SECTION.memory) {
      memories = body.number()
      for (let index = 0; index < memories; index += 1) {
        const pages = fixedSize(body)
        if (pages === null) issues.push('memory-not-fixed')
        else if (pages > PROGRAM_LIMITS.memoryPages) issues.push('memory-too-large')
      }
    }
    if (section.id === SECTION.table) {
      // one of plain functions is all a program needs; whatever else a table
      // may hold belongs to a later WebAssembly and is written differently
      const plain = body.number() === 1 && body.byte() === FUNCTION_REFERENCE
      const entries = plain ? fixedSize(body) : null
      if (entries === null) issues.push('table-not-fixed')
      else if (entries > PROGRAM_LIMITS.tableEntries) issues.push('table-too-large')
    }
    if (section.id === SECTION.code) {
      const issue = instructionIssue(section.body)
      if (issue !== null) issues.push(issue)
    }
    if (section.id === SECTION.export) {
      const count = body.number()
      for (let index = 0; index < count; index += 1) {
        const name = body.name()
        const kind = body.byte()
        const which = body.number()
        if (kind === 0) exported.set(name, which)
      }
    }
  }
  if (memories > 1) issues.push('memory-not-fixed')
  const spoken = Object.entries(PROGRAM_EXPORTS).every(([name, { takes, gives }]) => {
    const which = exported.get(name)
    // with imports refused, an exported function's index is its own among
    // the module's; one that imports is refused above whatever this says
    const signature = which === undefined ? undefined : signatures[functions[which] ?? -1]
    return (
      signature !== undefined &&
      same(
        signature.takes,
        takes.map(() => I32),
      ) &&
      same(
        signature.gives,
        gives.map(() => I32),
      )
    )
  })
  if (!spoken) issues.push('interface-missing')
  return [...new Set(issues)]
}

/**
 * Whether a program computes with floating point, which is not exact, and in
 * which the bits of a number that is none are the processor's to choose.
 *
 * No issue of the ones above: what was published before anybody asked is a
 * program still, and goes on coming to what it came to.
 */
export const usesFloats = (program: Uint8Array): boolean =>
  sectionsOf(program).some(({ id, body }) => id === SECTION.code && hasFloats(body))
