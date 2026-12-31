import { Effect } from 'effect'
import { sql } from 'kysely'
import { withDatabase } from '@qualy/plugin-database/server'
import type { QuestionNewsTeller } from '@qualy/plugin-assessment/plugin'
import { shelf } from '../charters/access.ts'

// What became of what a question goes by since it was set up. It goes on by
// the words it was given; whoever runs the round is told where somebody says
// something else by now.

/** what a question may go by an older edition of, or what is not in force any more */
const TOLD = {
  // an edition that says the same of all it goes by is nothing to look at
  clauses: sql`
    select b.item_id as id from item_clauses b
    join charter_clauses l on l.tenant_id = b.tenant_id and l.id = b.clause_id
    join charters c on c.tenant_id = b.tenant_id and c.id = b.charter_id
    left join charter_clauses n on n.tenant_id = c.tenant_id
      and n.edition_id = c.current_edition_id and n.key = l.key
    where c.current_edition_id is not null and l.edition_id <> c.current_edition_id
      and (n.id is null or n.whole <> l.whole or n.label <> l.label)`,
  charters: sql`
    select b.item_id as id from item_clauses b
    join charters c on c.tenant_id = b.tenant_id and c.id = b.charter_id
    where c.withdrawn_at is not null`,
  dictionaries: sql`
    select b.item_id as id from item_dictionaries b
    join dictionaries d on d.tenant_id = b.tenant_id and d.id = b.dictionary_id
    where d.current_edition_id is not null and b.edition_id <> d.current_edition_id`,
  lists: sql`
    select b.item_id as id from item_dictionaries b
    join dictionaries d on d.tenant_id = b.tenant_id and d.id = b.dictionary_id
    where d.withdrawn_at is not null`,
} as const

export const basisNews = (of: keyof typeof TOLD) =>
  Effect.map(withDatabase, (withDb): QuestionNewsTeller => ({
    of: (tenantId, batchId) =>
      withDb(
        shelf.query((k) =>
          sql<{ id: string }>`
              ${TOLD[of]} and b.tenant_id = ${tenantId} and b.batch_id = ${batchId}`
            .execute(k as never)
            .then(({ rows }) => rows.map(({ id }) => id)),
        ),
      ).pipe(Effect.orDie),
  }))
