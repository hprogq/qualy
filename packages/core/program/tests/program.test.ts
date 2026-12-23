import { describe, expect, it } from 'vitest'
import {
  PROGRAM_LIMITS,
  ProgramFailure,
  callProgram,
  inspectProgram,
  loadProgram,
  withFixedMemory,
} from '../src/index.ts'
import { GIVEN_AT, moduleOf, op, programOf, wordsOf } from '../src/testkit.ts'

/** answers with the first value it was given, and status 0 */
const echo = programOf({ run: op.constant(0) })

const kindOf = (work: () => unknown): string => {
  try {
    work()
  } catch (error) {
    if (error instanceof ProgramFailure) return error.kind
    throw error
  }
  return 'answered'
}

describe('a program', () => {
  it('takes values and gives one answer', () => {
    expect(inspectProgram(echo)).toEqual([])
    const program = loadProgram(echo)
    expect(callProgram(program, ['12.50'])).toEqual({ status: 0, text: '12.50' })
    expect(callProgram(program, [''])).toEqual({ status: 0, text: '' })
    expect(callProgram(program, ['一等奖 🏅', 'x'])).toEqual({ status: 0, text: '一等奖 🏅' })
  })

  it('answers with its own words and a status of its own', () => {
    const refusing = programOf({
      run: [...op.constant(64), ...op.globalSet(1), ...op.constant(1)],
      data: [{ at: 64, bytes: wordsOf('没有证明材料') }],
    })
    expect(callProgram(loadProgram(refusing), ['a'])).toEqual({ status: 1, text: '没有证明材料' })
  })

  it('remembers nothing between runs', () => {
    // answers with what lies behind the value it was given, and leaves a mark
    // there for whoever comes next
    const leaving = programOf({
      run: [
        ...op.constant(GIVEN_AT + 8),
        ...op.globalSet(1),
        ...op.constant(GIVEN_AT + 8),
        ...op.load,
        ...op.constant(GIVEN_AT + 8),
        ...op.constant(-1),
        ...op.store,
      ],
    })
    const program = loadProgram(leaving)
    const first = callProgram(program, ['a'])
    expect(callProgram(program, ['a'])).toEqual(first)
  })

  it('says how it failed', () => {
    const failing = (run: readonly number[]) => loadProgram(programOf({ run }))
    expect(kindOf(() => callProgram(failing(op.unreachable), []))).toBe('broke')
    expect(kindOf(() => callProgram(failing([...op.constant(-8), ...op.load]), []))).toBe('broke')
    expect(kindOf(() => callProgram(failing(op.call(1)), []))).toBe('too-deep')
    expect(
      kindOf(() => callProgram(loadProgram(echo), ['x'.repeat(PROGRAM_LIMITS.givenUnits)])),
    ).toBe('given-too-long')
  })

  it('is listened to for so long and no longer', () => {
    // the word it hands over is never END
    const endless = moduleOf({
      types: [
        { takes: 1, gives: 0 },
        { takes: 0, gives: 1 },
      ],
      functions: [
        { type: 0, code: [] },
        { type: 1, code: op.constant(0) },
        { type: 1, code: op.constant(97) },
      ],
      memory: { least: 1, most: 1 },
      exports: { put: 0, run: 1, take: 2 },
    })
    expect(callProgram(loadProgram(endless), [])).toEqual({
      status: 0,
      text: 'a'.repeat(PROGRAM_LIMITS.answerUnits),
    })
  })

  it('gets no more memory than it came with', () => {
    // asks for one more page and answers with what it was told
    const asking = programOf({ run: [...op.constant(1), ...op.memoryGrow] })
    expect(callProgram(loadProgram(asking), ['']).status).toBe(-1)
  })
})

describe('what is no program', () => {
  const types = [
    { takes: 1, gives: 0 },
    { takes: 0, gives: 1 },
  ]
  const functions = [
    { type: 0, code: [] },
    { type: 1, code: op.constant(0) },
    { type: 1, code: op.constant(-1) },
  ]
  const memory = { least: 1, most: 1 }
  const exports = { put: 0, run: 1, take: 2 }

  it('is refused for what it is', () => {
    expect(inspectProgram(moduleOf({ types, functions, memory, exports }))).toEqual([])
    expect(inspectProgram(new TextEncoder().encode('export default 1'))).toEqual([
      'not-webassembly',
    ])
    expect(inspectProgram(new Uint8Array(PROGRAM_LIMITS.programBytes + 1))).toEqual(['too-large'])
    expect(inspectProgram(moduleOf({ types, functions, memory: { least: 1 }, exports }))).toEqual([
      'memory-not-fixed',
    ])
    expect(
      inspectProgram(moduleOf({ types, functions, memory: { least: 1, most: 2 }, exports })),
    ).toEqual(['memory-not-fixed'])
    const huge = PROGRAM_LIMITS.memoryPages + 1
    expect(
      inspectProgram(moduleOf({ types, functions, memory: { least: huge, most: huge }, exports })),
    ).toEqual(['memory-too-large'])
    expect(
      inspectProgram(moduleOf({ types, functions, memory, exports: { put: 0, run: 1 } })),
    ).toEqual(['interface-missing'])
    // the right name on the wrong shape
    expect(
      inspectProgram(moduleOf({ types, functions, memory, exports: { put: 0, run: 0, take: 2 } })),
    ).toEqual(['interface-missing'])
  })

  it('is refused for asking the host for anything', () => {
    const asking = moduleOf({
      types,
      imports: [{ module: 'host', name: 'now', type: 1 }],
      functions,
      memory,
      exports: { put: 1, run: 2, take: 3 },
    })
    expect(inspectProgram(asking)).toContain('asks-for-imports')
  })
})

describe('pinning the memory', () => {
  it('gives a growing memory one size, and leaves the rest alone', () => {
    const growing = programOf({
      run: [...op.constant(1), ...op.memoryGrow],
      memory: { least: 4 },
      data: [{ at: 64, bytes: wordsOf('kept') }],
    })
    expect(inspectProgram(growing)).toEqual(['memory-not-fixed'])
    expect(callProgram(loadProgram(growing), ['a']).status).toBe(4)
    const pinned = withFixedMemory(growing, 16)
    expect(inspectProgram(pinned)).toEqual([])
    expect(callProgram(loadProgram(pinned), ['a'])).toEqual({ status: -1, text: 'a' })
  })
})
