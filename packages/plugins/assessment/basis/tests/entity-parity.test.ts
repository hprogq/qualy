import { describe, expect, it } from 'vitest'
import { postgresAvailable, schemaParity } from '@qualy/plugin-database/testkit'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { compositeForeignKeys, entities } from '../src/db/entities.ts'

// Is the schema these entities build the one the migrations do?

const TABLES = [
  'charter_clauses',
  'charter_doubts',
  'charter_editions',
  'charter_exchanges',
  'charter_pages',
  'charter_pictures',
  'charter_passages',
  'charter_shares',
  'charters',
  'dictionaries',
  'dictionary_editions',
  'dictionary_imports',
  'dictionary_rows',
  'dictionary_shares',
  'item_clauses',
  'item_dictionaries',
  'review_point_versions',
  'review_points',
]

/** org keeps its own, which these only point at */
const DEPENDENCY_TABLES = ['org_nodes', 'org_type_rules', 'org_types', 'tenants']

describe.runIf(postgresAvailable)(
  'a schema built from the entities of what claims are judged by',
  () => {
    it('has the columns, constraints and indexes the lineage builds', async () => {
      const parity = await schemaParity({
        label: 'basis-parity',
        tables: TABLES,
        entities,
        dependencies: { entities: [...orgEntities], tables: DEPENDENCY_TABLES },
        afterCreate: compositeForeignKeys,
      })
      for (const what of ['columns', 'constraints', 'indexes'] as const) {
        expect(parity[what].lineage.length, `no ${what} were compared`).toBeGreaterThan(0)
        expect(parity[what].entities, `${what} differ`).toEqual(parity[what].lineage)
      }
    }, 240_000)
  },
)
