import { describe, expect, it } from 'vitest'
import { postgresAvailable, schemaParity } from '@qualy/plugin-database/testkit'
import { entities } from '../src/db/entities.ts'

// Is the table these entities build the table the lineage runs on?

describe.runIf(postgresAvailable)('a schema built from the answers', () => {
  it('has the columns, constraints and indexes the lineage builds', async () => {
    const parity = await schemaParity({
      label: 'agreements-parity',
      tables: ['agreement_answers'],
      entities,
    })
    for (const what of ['columns', 'constraints', 'indexes'] as const) {
      expect(parity[what].lineage.length, `no ${what} were compared`).toBeGreaterThan(0)
      expect(parity[what].entities, `${what} differ`).toEqual(parity[what].lineage)
    }
  }, 240_000)
})
