/**
 * The instructions of a module, read one after another as far as it takes to
 * tell them apart: what each one is and how long, so that a byte in the middle
 * of a constant is never taken for one.
 *
 * Only ever used on code the engine has already called valid.
 */

import { Reader } from './sections.ts'

/**
 * `differs-by-machine`: relaxed SIMD, which may answer one way on one
 * processor and another way on the next. `instruction-unknown`: one that is
 * not in here. How long it is nobody can say, and so nothing about whatever
 * comes behind it either. Exceptions, atomics and objects the engine keeps on
 * a heap of its own are left out on purpose, no program needs any.
 */
export type InstructionIssue = 'differs-by-machine' | 'instruction-unknown'

/** `float`: one that computes with floating point, or takes or gives a number of it */
type Kind = 'plain' | 'float' | 'relaxed' | 'unknown'

/** which of 256 these are, both ends of a range among them */
const among = (...ranges: readonly (readonly [from: number, to: number])[]): Uint8Array => {
  const marks = new Uint8Array(256)
  for (const [from, to] of ranges) marks.fill(1, from, to + 1)
  return marks
}

/** loading, storing, the two constants, comparing, computing, converting from and to */
const FLOATS = among(
  [0x2a, 0x2b],
  [0x38, 0x39],
  [0x43, 0x44],
  [0x5b, 0x66],
  [0x8b, 0xa6],
  [0xa8, 0xab],
  [0xae, 0xbf],
)
/** the same behind 0xfd: filling, picking, comparing, converting, rounding, computing */
const FLOAT_VECTORS = among(
  [19, 20],
  [31, 34],
  [65, 76],
  [94, 95],
  [103, 106],
  [116, 117],
  [122, 122],
  [148, 148],
  [224, 255],
)

/** value types of one byte: the numbers, v128 and the two plain references */
const isPlainType = (type: number): boolean =>
  (type >= 0x7b && type <= 0x7f) || type === 0x70 || type === 0x6f

const EMPTY_BLOCK = 0x40
/** in an alignment: that the number of a memory follows it */
const NAMES_MEMORY = 0x40

const numbers = (code: Reader, count: number): void => {
  for (let index = 0; index < count; index += 1) code.number()
}

/** the alignment and the offset of a load or a store */
const place = (code: Reader): void => {
  numbers(code, (code.number() & NAMES_MEMORY) === 0 ? 1 : 2)
}

/** the ones behind 0xfc: conversions that saturate, and whole blocks at once */
const bulk = (code: Reader): Kind => {
  const which = code.number()
  if (which < 8) return 'float'
  if (which > 17) return 'unknown'
  numbers(code, which === 8 || which === 10 || which === 12 || which === 14 ? 2 : 1)
  return 'plain'
}

const RELAXED_FROM = 0x100
const RELAXED_TO = 0x113

/** the ones behind 0xfd, which work on sixteen bytes at a time */
const vector = (code: Reader): Kind => {
  const which = code.number()
  if (which > RELAXED_TO) return 'unknown'
  if (which >= RELAXED_FROM) return 'relaxed'
  if (which <= 11 || which === 92 || which === 93) place(code)
  else if (which === 12 || which === 13) code.take(16)
  else if (which >= 21 && which <= 34) code.byte()
  else if (which >= 84 && which <= 91) {
    place(code)
    code.byte()
  }
  return FLOAT_VECTORS[which] === 1 ? 'float' : 'plain'
}

/** past what belongs to an instruction, and what kind of one it is */
const past = (code: Reader, instruction: number): Kind => {
  switch (instruction) {
    // block, loop, if: what they give, or the number of a type
    case 0x02:
    case 0x03:
    case 0x04: {
      const gives = code.byte()
      if (gives === EMPTY_BLOCK || isPlainType(gives)) return 'plain'
      // the number of a type is a signed one and never negative
      if ((gives & 0x80) !== 0) code.number()
      return (gives & 0xc0) === 0x40 ? 'unknown' : 'plain'
    }
    // br, br_if, call, return_call, the locals, the globals and the tables,
    // memory.size, memory.grow, the two whole constants, ref.null, ref.func
    case 0x0c:
    case 0x0d:
    case 0x10:
    case 0x12:
    case 0x20:
    case 0x21:
    case 0x22:
    case 0x23:
    case 0x24:
    case 0x25:
    case 0x26:
    case 0x3f:
    case 0x40:
    case 0x41:
    case 0x42:
    case 0xd0:
    case 0xd2:
      code.number()
      return 'plain'
    // br_table
    case 0x0e:
      numbers(code, code.number() + 1)
      return 'plain'
    // call_indirect, return_call_indirect
    case 0x11:
    case 0x13:
      numbers(code, 2)
      return 'plain'
    // select, with what it chooses between
    case 0x1c:
      return code.take(code.number()).every(isPlainType) ? 'plain' : 'unknown'
    case 0x43:
      code.take(4)
      return 'float'
    case 0x44:
      code.take(8)
      return 'float'
    case 0xfc:
      return bulk(code)
    case 0xfd:
      return vector(code)
    // unreachable, nop, else, end, return, drop, select, ref.is_null
    case 0x00:
    case 0x01:
    case 0x05:
    case 0x0b:
    case 0x0f:
    case 0x1a:
    case 0x1b:
    case 0xd1:
      return 'plain'
  }
  if (instruction >= 0x28 && instruction <= 0x3e) place(code)
  // comparing, computing and converting numbers
  else if (instruction < 0x45 || instruction > 0xc4) return 'unknown'
  return FLOATS[instruction] === 1 ? 'float' : 'plain'
}

/** the first instruction in the code that is of one of these kinds; an unknown one always is */
const firstOf = (section: Uint8Array, sought: Kind): Kind | null => {
  const functions = new Reader(section)
  for (let left = functions.number(); left > 0; left -= 1) {
    const code = new Reader(functions.take(functions.number()))
    for (let groups = code.number(); groups > 0; groups -= 1) {
      code.number()
      if (!isPlainType(code.byte())) return 'unknown'
    }
    while (!code.done) {
      const kind = past(code, code.byte())
      if (kind === sought || kind === 'unknown') return kind
    }
  }
  return null
}

/** the first thing about the code that no program may have; null when there is nothing */
export const instructionIssue = (section: Uint8Array): InstructionIssue | null => {
  const found = firstOf(section, 'relaxed')
  if (found === null) return null
  return found === 'relaxed' ? 'differs-by-machine' : 'instruction-unknown'
}

/** whether the code computes with floating point, or cannot be read to its end to tell */
export const hasFloats = (section: Uint8Array): boolean => firstOf(section, 'float') !== null
