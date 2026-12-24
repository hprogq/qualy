import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { compileFormula } from '../src/compiler/index.ts'
import { LIBRARY, freshCompiler, readLibrary } from '../src/compiler/node.ts'
import { FORMULAS } from './support/programs.ts'

const library = readLibrary(LIBRARY)

describe('the same formula', () => {
  it('is the same program every time', async () => {
    const programs = Object.fromEntries(
      Object.entries(FORMULAS).map(([name, text]) => {
        const { program, problems } = compileFormula(freshCompiler(), library, text)
        expect(problems, name).toEqual([])
        return [name, createHash('sha256').update(program!).digest('hex')]
      }),
    )
    await expect(`${JSON.stringify(programs, null, 2)}\n`).toMatchFileSnapshot(
      './support/programs.json',
    )
  })
})
