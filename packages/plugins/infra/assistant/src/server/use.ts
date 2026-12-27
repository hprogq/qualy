import { Effect } from 'effect'
import { sql } from 'kysely'
import type { AiService } from '@qualy/plugin-llm/plugin'
import { db } from './db.ts'

// What an institution has used the assistant for, in numbers: how often
// somebody asked for something, how many people did, which abilities took part
// in answering, and what was done with them.
//
// A turn that goes on with the news of a change is part of the asking it goes
// back to and is not counted again. What was asked and answered is not read.

const byDay = (rows: readonly { readonly day: string; readonly count: number }[]) =>
  rows.map(({ day, count }) => ({ day, count }))

export const usedSince: NonNullable<AiService['used']> = ({ tenantId, since, zone }) =>
  Effect.gen(function* () {
    /** everything somebody asked for since then */
    const asked = sql`(
      select t.abilities, c.owner_id,
        to_char(t.created_at at time zone ${zone}, 'YYYY-MM-DD') as day
      from assistant_conversations c
      join assistant_turns t on t.tenant_id = c.tenant_id and t.conversation_id = c.id
      where c.tenant_id = ${tenantId} and c.last_active_at >= ${since} and t.created_at >= ${since}
        and exists (
          select from assistant_messages m
          where m.tenant_id = t.tenant_id and m.conversation_id = t.conversation_id
            and m.turn_id = t.id and m.role = 'user'
        )
    )`
    const days = yield* db.query((k) =>
      sql<{ day: string; count: number }>`
        select day, count(*)::int as count from ${asked} as asked group by day`.execute(k),
    )
    const people = yield* db.query((k) =>
      sql<{ count: number }>`
        select count(distinct owner_id)::int as count from ${asked} as asked`.execute(k),
    )
    const abilities = yield* db.query((k) =>
      sql<{ code: string; day: string | null; count: number; people: number }>`
        select code, day, count(*)::int as count, count(distinct owner_id)::int as people
        from ${asked} as asked, jsonb_array_elements_text(asked.abilities) as code
        group by grouping sets ((code, day), (code))`.execute(k),
    )
    // each thing on a card is one of them, but for the ones somebody took out
    const operations = yield* db.query((k) =>
      sql<{ code: string; id: string; count: number }>`
        select m.artifact ->> 'requiresCapability' as code,
          m.artifact #>> '{change,operation}' as id,
          sum(jsonb_array_length(jsonb_path_query_array(
            m.artifact, '$.change.lines[*] ? (!exists(@.left))')))::int as count
        from assistant_conversations c
        join assistant_messages m on m.tenant_id = c.tenant_id and m.conversation_id = c.id
        where c.tenant_id = ${tenantId} and c.last_active_at >= ${since} and m.status = 'done'
          and (m.artifact #>> '{change,decision,at}')::timestamptz >= ${since}
        group by 1, 2`.execute(k),
    )
    const codes = new Set([
      ...abilities.rows.map(({ code }) => code),
      ...operations.rows.map(({ code }) => code),
    ])
    return {
      days: byDay(days.rows),
      people: people.rows[0]?.count ?? 0,
      abilities: [...codes].map((code) => {
        const own = abilities.rows.filter((row) => row.code === code)
        return {
          code,
          days: byDay(own.flatMap(({ day, count }) => (day === null ? [] : [{ day, count }]))),
          people: own.find(({ day }) => day === null)?.people ?? 0,
          operations: operations.rows
            .filter((row) => row.code === code)
            .map(({ id, count }) => ({ id, count })),
        }
      }),
    }
  }).pipe(Effect.orDie)
