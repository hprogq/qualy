/**
 * The parts of a WebAssembly module this package reads and writes.
 *
 * Only ever used on bytes the engine has already called valid: a reader here
 * skips what it does not look at, and is no validator of its own.
 */

export const SECTION = Object.freeze({
  custom: 0,
  type: 1,
  import: 2,
  function: 3,
  table: 4,
  memory: 5,
  export: 7,
  start: 8,
  code: 10,
})

/** the magic number and the version every module opens with */
export const PREAMBLE = Uint8Array.of(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0)

export interface Section {
  readonly id: number
  /** where the whole section starts, its id included */
  readonly at: number
  readonly end: number
  readonly body: Uint8Array
}

/** a cursor over unsigned leb128 numbers, bytes and names */
export class Reader {
  #bytes: Uint8Array
  #at = 0

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes
  }

  get at(): number {
    return this.#at
  }

  get done(): boolean {
    return this.#at >= this.#bytes.length
  }

  byte(): number {
    const value = this.#bytes[this.#at]
    if (value === undefined) throw new RangeError('the module ends in the middle of a section')
    this.#at += 1
    return value
  }

  number(): number {
    let value = 0
    let shift = 0
    for (;;) {
      const next = this.byte()
      value += (next & 0x7f) * 2 ** shift
      if ((next & 0x80) === 0) return value
      shift += 7
    }
  }

  take(length: number): Uint8Array {
    const from = this.#at
    if (from + length > this.#bytes.length)
      throw new RangeError('the module ends in the middle of a section')
    this.#at += length
    return this.#bytes.subarray(from, from + length)
  }

  name(): string {
    return new TextDecoder().decode(this.take(this.number()))
  }
}

export const sectionsOf = (bytes: Uint8Array): readonly Section[] => {
  const reader = new Reader(bytes)
  reader.take(PREAMBLE.length)
  const found: Section[] = []
  while (!reader.done) {
    const at = reader.at
    const id = reader.byte()
    const body = reader.take(reader.number())
    found.push({ id, at, end: reader.at, body })
  }
  return found
}

/** an unsigned leb128 number */
export const leb = (value: number): readonly number[] => {
  const out: number[] = []
  let rest = value
  do {
    const low = rest % 0x80
    rest = Math.floor(rest / 0x80)
    out.push(rest > 0 ? low | 0x80 : low)
  } while (rest > 0)
  return out
}
