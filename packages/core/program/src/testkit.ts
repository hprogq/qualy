/**
 * Modules put together by hand, for tests: the ones a compiler would never
 * make, and the ones a test needs without one.
 */

import { END, PROGRAM_EXPORTS } from './interface.ts'
import { PREAMBLE, SECTION, leb } from './sections.ts'

const I32 = 0x7f

/** the instructions the tests write, by their usual names */
export const op = {
  unreachable: [0x00],
  loop: [0x03, 0x40],
  if: [0x04, 0x40],
  end: [0x0b],
  br: (depth: number) => [0x0c, ...leb(depth)],
  brIf: (depth: number) => [0x0d, ...leb(depth)],
  return: [0x0f],
  call: (which: number) => [0x10, ...leb(which)],
  drop: [0x1a],
  localGet: (which: number) => [0x20, ...leb(which)],
  localSet: (which: number) => [0x21, ...leb(which)],
  localTee: (which: number) => [0x22, ...leb(which)],
  globalGet: (which: number) => [0x23, ...leb(which)],
  globalSet: (which: number) => [0x24, ...leb(which)],
  load: [0x28, 2, 0],
  store: [0x36, 2, 0],
  memoryGrow: [0x40, 0],
  constant: (value: number) => [0x41, ...signed(value)],
  isZero: [0x45],
  equal: [0x46],
  notEqual: [0x47],
  add: [0x6a],
} as const

const signed = (value: number): readonly number[] => {
  const out: number[] = []
  let rest = value | 0
  for (;;) {
    const low = rest & 0x7f
    rest >>= 7
    if ((rest === 0 && (low & 0x40) === 0) || (rest === -1 && (low & 0x40) !== 0)) {
      out.push(low)
      return out
    }
    out.push(low | 0x80)
  }
}

export interface HandMade {
  readonly types: readonly { readonly takes: number; readonly gives: number }[]
  readonly imports?: readonly {
    readonly module: string
    readonly name: string
    readonly type: number
  }[]
  readonly functions: readonly {
    readonly type: number
    readonly locals?: number
    readonly code: readonly number[]
  }[]
  readonly memory?: { readonly least: number; readonly most?: number }
  /** each of plain functions, unless another kind of reference is named */
  readonly tables?: readonly {
    readonly least: number
    readonly most?: number
    readonly of?: number
  }[]
  /** mutable i32 globals, by what they start as */
  readonly globals?: readonly number[]
  readonly exports: Readonly<Record<string, number>>
  readonly data?: readonly { readonly at: number; readonly bytes: Uint8Array }[]
}

const text = (value: string): readonly number[] => {
  const bytes = new TextEncoder().encode(value)
  return [...leb(bytes.length), ...bytes]
}

const list = (entries: readonly (readonly number[])[]): readonly number[] => [
  ...leb(entries.length),
  ...entries.flat(),
]

const size = ({ least, most }: { least: number; most?: number }): readonly number[] =>
  most === undefined ? [0, ...leb(least)] : [1, ...leb(least), ...leb(most)]

const section = (id: number, body: readonly number[]): readonly number[] => [
  id,
  ...leb(body.length),
  ...body,
]

export const moduleOf = (parts: HandMade): Uint8Array => {
  const words = (count: number) => list(Array.from({ length: count }, () => [I32]))
  return Uint8Array.from([
    ...PREAMBLE,
    ...section(
      SECTION.type,
      list(parts.types.map(({ takes, gives }) => [0x60, ...words(takes), ...words(gives)])),
    ),
    ...(parts.imports === undefined
      ? []
      : section(
          SECTION.import,
          list(
            parts.imports.map(({ module, name, type }) => [
              ...text(module),
              ...text(name),
              0,
              ...leb(type),
            ]),
          ),
        )),
    ...section(SECTION.function, list(parts.functions.map(({ type }) => leb(type)))),
    ...(parts.tables === undefined
      ? []
      : section(
          SECTION.table,
          list(parts.tables.map((table) => [table.of ?? 0x70, ...size(table)])),
        )),
    ...(parts.memory === undefined ? [] : section(SECTION.memory, list([size(parts.memory)]))),
    ...(parts.globals === undefined
      ? []
      : section(6, list(parts.globals.map((value) => [I32, 1, ...op.constant(value), ...op.end])))),
    ...section(
      SECTION.export,
      list(Object.entries(parts.exports).map(([name, which]) => [...text(name), 0, ...leb(which)])),
    ),
    ...section(
      10,
      list(
        parts.functions.map(({ locals = 0, code }) => {
          const body = [...(locals === 0 ? [0] : [1, ...leb(locals), I32]), ...code, ...op.end]
          return [...leb(body.length), ...body]
        }),
      ),
    ),
    ...(parts.data === undefined
      ? []
      : section(
          11,
          list(
            parts.data.map(({ at, bytes }) => [
              0,
              ...op.constant(at),
              ...op.end,
              ...leb(bytes.length),
              ...bytes,
            ]),
          ),
        )),
  ])
}

/** the units of a text and the `END` after them, as a program's memory holds them: one i32 each */
export const wordsOf = (value: string): Uint8Array => {
  const words = Int32Array.from([...Array(value.length)].map((_, index) => value.charCodeAt(index)))
  const out = new Int32Array(words.length + 1)
  out.set(words)
  out[words.length] = END
  return new Uint8Array(out.buffer)
}

/** where a hand-made program keeps what it is given: a word per unit, `END` after each value */
export const GIVEN_AT = 0x10000

/**
 * A program around one piece of code. Global 0 is where the next unit given
 * goes, global 1 where the answer is read from; `run` is the code, with what
 * was given at `GIVEN_AT` and the texts at the places asked for.
 */
export const programOf = (options: {
  readonly run: readonly number[]
  readonly locals?: number
  readonly data?: HandMade['data']
  readonly memory?: HandMade['memory']
}): Uint8Array =>
  moduleOf({
    types: [
      { takes: 1, gives: 0 },
      { takes: 0, gives: 1 },
    ],
    functions: [
      {
        type: 0,
        code: [
          ...op.globalGet(0),
          ...op.localGet(0),
          ...op.store,
          ...op.globalGet(0),
          ...op.constant(4),
          ...op.add,
          ...op.globalSet(0),
        ],
      },
      {
        type: 1,
        ...(options.locals === undefined ? {} : { locals: options.locals }),
        code: options.run,
      },
      {
        type: 1,
        locals: 1,
        code: [
          ...op.globalGet(1),
          ...op.load,
          ...op.localTee(0),
          ...op.constant(END),
          ...op.notEqual,
          ...op.if,
          ...op.globalGet(1),
          ...op.constant(4),
          ...op.add,
          ...op.globalSet(1),
          ...op.end,
          ...op.localGet(0),
        ],
      },
    ],
    memory: options.memory ?? { least: 4, most: 4 },
    globals: [GIVEN_AT, GIVEN_AT],
    exports: Object.fromEntries(Object.keys(PROGRAM_EXPORTS).map((name, index) => [name, index])),
    ...(options.data === undefined ? {} : { data: options.data }),
  })
