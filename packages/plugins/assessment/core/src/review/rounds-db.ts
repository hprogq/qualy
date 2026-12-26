import { type ExpressionBuilder, sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import { db, type Schema } from '../db/sql.ts'

// A round together with the claim it judges and whose it is: what every list
// of rounds joins, and how one is found by its words.

export type Query = Parameters<Parameters<typeof db.query>[0]>[0]

/** a round with its claim and whose place in the round it is: enough to say which rounds they are */
export const bareRoundsOf = (k: Query) =>
  k
    .selectFrom('ReviewInstance as ri')
    .innerJoin('Entry as e', (join) =>
      join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
    )
    .innerJoin('BatchParticipant as bp', (join) =>
      join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
    )

/** a round with its claim, its question, its person and where they stand */
export const roundsOf = (k: Query) =>
  bareRoundsOf(k)
    .innerJoin('AssessmentItem as i', (join) =>
      join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
    )
    .innerJoin('User as su', (join) =>
      join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
    )
    .innerJoin('EntryRevision as er', (join) =>
      join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
    )
    .innerJoin('AssessmentItemRevision as ir', (join) =>
      join.onRef('ir.tenantId', '=', 'er.tenantId').onRef('ir.id', '=', 'er.itemRevisionId'),
    )
    .leftJoin('OrgNode as un', (join) =>
      join
        .onRef('un.tenantId', '=', 'bp.tenantId')
        .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
    )

/** the claim's answers with the names and kinds of the fields they were given to */
const ANSWERS = sql`
  select field ->> 'type' as type, position,
         coalesce(field ->> 'id', field ->> 'key') as identity, field ->> 'label' as label,
         nullif(btrim(case when field ->> 'type' = 'choice' then coalesce((
           select case when jsonb_typeof(option -> 'label') = 'string' then option ->> 'label' end
             from jsonb_array_elements(coalesce(field -> 'options', '[]'::jsonb)) option
            where option ->> 'value' = er.payload ->> (field ->> 'key') limit 1
         ), er.payload ->> (field ->> 'key')) else er.payload ->> (field ->> 'key') end), '') as value
    from jsonb_array_elements(coalesce(ir.form_config -> 'fields', '[]'::jsonb))
         with ordinality fields (field, position)
   where coalesce(field ->> 'type', '') not in ('attachment', 'boolean')`

/** the fields a question tells its claims apart by, where it says which */
const NAMED_BY = sql`coalesce(ir.display_config -> 'entrySummary' -> 'fieldIds', '[]'::jsonb)`

/**
 * What a claim is called, as its identity line begins (entry/identity.ts):
 * the first of the answers its question tells claims apart by, words before
 * figures.
 */
export const CALLED = sql<string | null>`(
  select case when type in ('integer', 'decimal') then label || ' ' || value else value end
    from (${ANSWERS}) answer
   where value is not null
     and (jsonb_array_length(${NAMED_BY}) = 0 or jsonb_exists(${NAMED_BY}, identity))
   order by type in ('integer', 'decimal'),
            array_position(array(select jsonb_array_elements_text(${NAMED_BY})), identity), position
   limit 1)`

type RoundRow = ExpressionBuilder<
  Schema & {
    su: Schema['User']
    un: Schema['OrgNode']
    i: Schema['AssessmentItem']
    er: Schema['EntryRevision']
    ir: Schema['AssessmentItemRevision']
  },
  'su' | 'un' | 'i' | 'er' | 'ir'
>

/** whether these words are the person's, the question's, or in anything that was filed */
export const found = (eb: RoundRow, words: string) => {
  const pattern = likeContains(words)
  return eb.or([
    eb('su.displayName', 'ilike', pattern),
    eb('su.businessNo', 'ilike', pattern),
    eb('un.name', 'ilike', pattern),
    eb('i.title', 'ilike', pattern),
    sql<boolean>`exists (select 1 from (${ANSWERS}) answer where value ilike ${pattern})`,
  ])
}
