import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, msOf } from '../db/sql.ts'

// What was changed about a round's questions and groups, out of the notes the
// database keeps of every change (db/baseline/0001_state_changes.sql).

/** what a note says of a group; amounts are text, as a reader is given them */
export interface GroupState {
  readonly parent: string | null
  readonly name: string
  readonly cap: string | null
  readonly floor: string | null
}

export interface QuestionState {
  readonly title: string
  readonly type: string
  readonly status: 'draft' | 'active' | 'voided'
  readonly group: string
  readonly revision: string | null
  readonly most: number | null
}

export interface ChangeNote {
  /** its place among the notes, for asking what came before it */
  readonly id: string
  readonly kind: 'item' | 'group'
  readonly subjectId: string
  readonly before: GroupState | QuestionState | null
  readonly after: GroupState | QuestionState | null
  readonly at: number
  readonly actorName: string | null
  readonly reason: string | null
  /** the version of the question it left, where it made one */
  readonly version: number | null
  /** which parts of a question's settings say something else than in the version before */
  readonly parts: readonly QuestionPartName[]
}

export type QuestionPartName = 'basics' | 'scoring' | 'form' | 'review' | 'basis'

/** what is looked for, anywhere in a name, and nothing in it a pattern */
const anywhere = (search: string) => `%${search.replaceAll(/[\\%_]/g, (sign) => `\\${sign}`)}%`

/**
 * The changes latest first, from before a given note on. What one operation
 * did to one thing is one change, however many steps it took there, and a
 * thing that only changed its place among others did not change.
 */
export const changeNotes = (
  tenantId: string,
  batchId: string,
  asked: {
    readonly kind?: 'item' | 'group' | undefined
    readonly search: string
    readonly before?: string | undefined
    readonly limit: number
  },
) =>
  db
    .query((k) =>
      sql<{
        id: string
        kind: 'item' | 'group'
        subject_id: string
        before: ChangeNote['before']
        after: ChangeNote['after']
        at: unknown
        actor_name: string | null
        reason: string | null
        version: number | null
        parts: readonly (QuestionPartName | null)[]
      }>`
        select n.id::text id, n.kind, n.subject_id, was.state before, n.state after,
          (extract(epoch from n.recorded_at) * 1000)::float8 at,
          u.display_name actor_name, coalesce(why.reason, now.reason) reason,
          case when now.id is distinct from old.id then now.revision_no end version,
          case when old.id is null or now.id is null or now.id = old.id then '{}' else array[
            case when (was.state->'type', old.entry_channels, old.display_config->'description',
                       old.review_policy->'mode')
              is distinct from (n.state->'type', now.entry_channels,
                       now.display_config->'description', now.review_policy->'mode')
              then 'basics' end,
            case when old.scoring_config - 'recognitions'
              is distinct from now.scoring_config - 'recognitions' then 'scoring' end,
            case when (old.form_config, old.scoring_config->'recognitions',
                       old.display_config->'entrySummary')
              is distinct from (now.form_config, now.scoring_config->'recognitions',
                       now.display_config->'entrySummary') then 'form' end,
            case when old.review_policy is distinct from now.review_policy then 'review' end,
            case when (old.display_config->'basis', old.parts)
              is distinct from (now.display_config->'basis', now.parts) then 'basis' end
          ] end parts
        from batch_state_changes n
        left join lateral (
          select e.state from batch_state_changes e
           where e.tenant_id = n.tenant_id and e.batch_id = n.batch_id and e.kind = n.kind
             and e.subject_id = n.subject_id and e.id < n.id and e.began_at <> n.began_at
           order by e.id desc limit 1) was on true
        left join users u on u.tenant_id = n.tenant_id and u.id = n.actor_id
        -- written in the same transaction, which is what ties the two
        left join lateral (
          select c.reason from batch_config_revisions c
           where c.tenant_id = n.tenant_id and c.batch_id = n.batch_id
             and c.created_at = n.began_at
           order by c.revision limit 1) why on true
        left join assessment_item_revisions old
          on old.tenant_id = n.tenant_id and old.id = (was.state->>'revision')::uuid
        left join assessment_item_revisions now
          on now.tenant_id = n.tenant_id and now.id = (n.state->>'revision')::uuid
        where n.tenant_id = ${tenantId} and n.batch_id = ${batchId}
          and n.kind = any(${asked.kind === undefined ? ['item', 'group'] : [asked.kind]}::text[])
          and not exists (
            select from batch_state_changes l
             where l.tenant_id = n.tenant_id and l.batch_id = n.batch_id and l.kind = n.kind
               and l.subject_id = n.subject_id and l.began_at = n.began_at and l.id > n.id)
          and (n.state - 'order') is distinct from (was.state - 'order')
          ${asked.before === undefined ? sql`` : sql`and n.id < ${asked.before}::bigint`}
          ${
            asked.search === ''
              ? sql``
              : sql`and (coalesce(n.state, was.state)->>'title' ilike ${anywhere(asked.search)}
                  or coalesce(n.state, was.state)->>'name' ilike ${anywhere(asked.search)}
                  or u.display_name ilike ${anywhere(asked.search)}
                  or coalesce(why.reason, now.reason) ilike ${anywhere(asked.search)})`
          }
        order by n.id desc
        limit ${asked.limit}`.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row): ChangeNote => ({
          id: row.id,
          kind: row.kind,
          subjectId: row.subject_id,
          before: row.before,
          after: row.after,
          at: msOf(row.at),
          actorName: row.actor_name,
          reason: row.reason,
          version: row.version,
          parts: row.parts.filter((part) => part !== null),
        })),
      ),
    )

/** what every group a round has or had was called last, by its id */
export const groupNamesEver = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      sql<{ id: string; name: string }>`
        select distinct on (subject_id) subject_id id, state->>'name' name
          from batch_state_changes
         where tenant_id = ${tenantId} and batch_id = ${batchId} and kind = 'group'
           and state is not null
         order by subject_id, id desc`.execute(k),
    )
    .pipe(Effect.map(({ rows }) => new Map(rows.map(({ id, name }) => [id, name]))))
