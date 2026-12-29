/**
 * The interface itself, as numbers and names.
 *
 * `put` hands over one utf-16 code unit of the value being said, and
 * `END` closes it; values come in the order the caller declared. `run`
 * computes and answers with a status, whose meaning is between the caller and
 * whoever wrote the program. `take` hands back the answer's code units one by
 * one, and `END` once there are no more.
 *
 * Numbers alone cross, in both directions. A pointer would ask every language
 * for an allocator the host may call, and the host to trust what it reads
 * there; a code unit asks for nothing. A run hands over a few hundred of them,
 * which costs microseconds.
 */

/** changes with the interface: kept beside every stored program */
export const PROGRAM_INTERFACE = 1

/** ends a value going in, and the answer coming out */
export const END = -1

export const PROGRAM_EXPORTS = Object.freeze({
  put: { takes: ['unit'], gives: [] },
  run: { takes: [], gives: ['status'] },
  take: { takes: [], gives: ['unit'] },
} as const)

export const PROGRAM_LIMITS = Object.freeze({
  /** a formula compiles to a few dozen kilobytes, most of them its arithmetic */
  programBytes: 512 * 1024,
  /** of 64 KiB each: 4 MiB */
  memoryPages: 64,
  /** functions it may refer to by number, of which a formula has one for each of its closures */
  tableEntries: 10_000,
  /** code units handed in by one run, over all its values */
  givenUnits: 1024 * 1024,
  /** code units an answer is listened to for; whatever comes after them is not taken */
  answerUnits: 4096,
})
