import { Effect } from 'effect'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { WorkerUnavailable, registerFormulaLanguage } from '../src/client/language/index.ts'
import { EXAMPLES, SOURCE, plainClient, speakPlain } from './support/language.tsx'
import { CONTENT, formulaServer } from './support/server.tsx'
import { openFormula, says } from './support/workbench.tsx'

// Who works a formula out where the browser cannot. It is asked once on a page
// whether programs run there, so these have a file to themselves.

let leave = () => {}
beforeAll(() => {
  vi.stubGlobal('WebAssembly', undefined)
  leave = speakPlain()
})
afterAll(() => {
  leave()
  vi.unstubAllGlobals()
})

const count = page.getByRole('textbox', { name: '次数', exact: true })
const comesTo = (words: string) =>
  expect.element(page.getByTestId('formula-trial-result')).toMatchTextContent(`结果${words}`)

describe('a browser that cannot work it out', () => {
  const outcomes = {
    problems: [],
    outcomes: EXAMPLES.map(() => ({ outcome: 'amount', amount: '8' })),
  }
  const asked = (server: ReturnType<typeof formulaServer>) => {
    const ask = vi.fn(({ payload }: { payload: { examples: readonly unknown[] } }) =>
      Effect.succeed({
        ...outcomes,
        outcomes: outcomes.outcomes.slice(0, payload.examples.length),
      }),
    )
    Object.assign(server.client, { tryFormula: ask })
    return ask
  }

  it('has the server run the programs where it runs none itself', async () => {
    const server = formulaServer()
    const ask = asked(server)
    await openFormula(server)
    await says('2 条示例未通过')
    expect(ask).toHaveBeenCalledWith({
      params: { language: 'plain' },
      payload: {
        source: SOURCE,
        parameters: CONTENT.parameters,
        examples: EXAMPLES.map(({ input, expected }) => ({ input, expected })),
      },
    })
    await count.fill('4')
    await page.getByTestId('formula-trial').getByRole('combobox', { name: '奖项' }).click()
    await page.getByRole('option', { name: '银奖' }).click()
    await comesTo('8.00')
  })

  it('has it compile as well where the compiler cannot be had', async () => {
    const back = registerFormulaLanguage({
      id: 'absent',
      name: 'Absent',
      load: async () => ({
        ...plainClient,
        compile: () => Promise.reject(new WorkerUnavailable()),
      }),
    })
    try {
      const server = formulaServer({ draft: { ...CONTENT, language: 'absent' } })
      asked(server)
      await openFormula(server)
      await says('2 条示例未通过')
    } finally {
      back()
    }
  })
})
