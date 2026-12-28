import { describe, expect, it } from 'vitest'
import { postgresAvailable, schemaParity } from '@qualy/plugin-database/testkit'
import { entities } from '../src/db/entities.ts'

// Is the schema these entities build the one the migrations do?

const TABLES = [
  'check_choices',
  'check_exchanges',
  'check_policies',
  'material_readings',
  'review_checks',
]

describe.runIf(postgresAvailable)('a schema built from the entities of checks', () => {
  it('has the columns, constraints and indexes the lineage builds', async () => {
    const parity = await schemaParity({ label: 'check-parity', tables: TABLES, entities })
    for (const what of ['columns', 'constraints', 'indexes'] as const) {
      expect(parity[what].lineage.length, `no ${what} were compared`).toBeGreaterThan(0)
      expect(parity[what].entities, `${what} differ`).toEqual(parity[what].lineage)
    }
  }, 240_000)
})
