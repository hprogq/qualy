import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { postgresAvailable, schemaParity } from '@qualy/plugin-database/testkit'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { compositeForeignKeys, entities } from '../src/db/entities.ts'

// Is the schema these entities build the one publications live in? What was
// published is kept by triggers as much as by this service, so they are
// compared with the rest.

const TABLES = [
  'assessment_publication_accounts',
  'assessment_publication_events',
  'assessment_publication_views',
  'assessment_publications',
]

/** org keeps its own, which these only point at */
const DEPENDENCY_TABLES = ['org_nodes', 'org_type_rules', 'org_types', 'tenants']

const baseline = ['0001_publication_kept', '0002_publication_views'].map((name) =>
  readFileSync(new URL(`../db/baseline/${name}.sql`, import.meta.url), 'utf8'),
)

describe.runIf(postgresAvailable)('a schema built from publication entities', () => {
  it('has the columns, constraints, indexes and triggers the lineage builds', async () => {
    const parity = await schemaParity({
      label: 'publication-parity',
      tables: TABLES,
      entities,
      dependencies: { entities: [...orgEntities], tables: DEPENDENCY_TABLES },
      afterCreate: [...compositeForeignKeys, ...baseline],
    })
    for (const what of ['columns', 'constraints', 'indexes', 'triggers'] as const) {
      expect(parity[what].lineage.length, `no ${what} were compared`).toBeGreaterThan(0)
      expect(parity[what].entities, `${what} differ`).toEqual(parity[what].lineage)
    }
  }, 240_000)
})
