import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { fixed, lookup } from '../src/client/review/decide/built-in.ts'
import type { CalculatorRegistration } from '../src/plugin.ts'
import { spelledAmount } from '../src/scoring/portable.ts'
import { fixed1, formatAmount, scaledAmount } from '../src/scoring/builtins.ts'
import { lookup1 } from '../src/scoring/lookup.ts'

// The page tells a reviewer what a determination comes to by itself. What it
// says has to be what the server works out from the very same plan.

const TABLE = {
  axes: [
    {
      key: 'level',
      title: 'Level',
      options: ['national', 'local'].map((value) => ({ value, label: value })),
    },
    {
      key: 'prize',
      title: 'Prize',
      options: ['first', 'second'].map((value) => ({ value, label: value })),
    },
  ],
  amounts: [
    ['8.5', '6'],
    ['3.125', '-0.50'],
  ],
}

const preparedOf = (calculator: CalculatorRegistration, config: unknown) =>
  Effect.gen(function* () {
    const host = { tenantId: 'tenant', batchId: 'batch' }
    const bound = yield* calculator.bind
    const compiled = yield* bound.compile(config, host)
    return yield* bound.prepare(
      { ...compiled, valueSchemaProfileVersion: 1, regexProfileVersion: 1 },
      host,
    )
  }).pipe(Effect.runPromise)

describe('the built-in arithmetic on a page', () => {
  it('gives the amount of every cell of a table as the server does', async () => {
    const server = await preparedOf(lookup1, TABLE)
    // over the wire and back, as a page is handed it
    const page = lookup(JSON.parse(JSON.stringify(server.portable)))!
    for (const level of ['national', 'local'])
      for (const prize of ['first', 'second']) {
        const amount = await Effect.runPromise(server.evaluate({ level, prize }))
        const said = await page({ level, prize })
        expect(said).toEqual({ kind: 'amount', amount })
        expect(spelledAmount(amount)).toBe(formatAmount(scaledAmount(amount)))
      }
    // no such cell: nothing is guessed, and the server is asked
    expect(await page({ level: 'none', prize: 'first' })).toBeNull()
  })

  it('gives a fixed amount, and nothing out of what it cannot read', async () => {
    const server = await preparedOf(fixed1, { value: '3.0' })
    expect(await fixed(server.portable)({})).toEqual({ kind: 'amount', amount: '3' })
    expect(await fixed(null)({})).toBeNull()
    expect(lookup({ rows: [] })).toBeNull()
    expect(spelledAmount('not a number')).toBeNull()
  })
})
