/**
 * A program: values in, one answer out, and nothing else.
 *
 * The narrow waist between whatever people write programs in and whatever
 * runs them. A language compiles to this; the sandbox, the browser and the
 * tests run this; neither side knows anything of the other. See
 * docs/architecture/formula-runtime.md.
 */

export { END, PROGRAM_EXPORTS, PROGRAM_INTERFACE, PROGRAM_LIMITS } from './interface.ts'
export {
  ProgramFailure,
  callProgram,
  loadProgram,
  type LoadedProgram,
  type ProgramAnswer,
  type ProgramFailureKind,
} from './call.ts'
export { inspectProgram, usesFloats, type ProgramIssue } from './inspect.ts'
export { withFixedMemory } from './memory.ts'
