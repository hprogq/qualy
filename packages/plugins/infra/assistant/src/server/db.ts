import { Effect } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { entities } from '../db/entities.ts'
import { AssistantRefused } from '../errors.ts'

export const db = Db.scope(entities)
export const FEATURE = 'assistant.conversation'
export const refuse = (reason: AssistantRefused['reason']) => new AssistantRefused({ reason })
export const purge = db.query((k) =>
  k
    .deleteFrom('AssistantConversation')
    .where(
      'id',
      'in',
      k
        .selectFrom('AssistantConversation')
        .select('id')
        .where('lastActiveAt', '<=', sql<Date>`now()-interval '3 years'`)
        .orderBy('lastActiveAt')
        .forUpdate()
        .skipLocked()
        .limit(200),
    )
    .execute(),
)
export const owned = (as: Principal, id: string) =>
  Effect.gen(function* () {
    const row = yield* db.query((k) =>
      k
        .selectFrom('AssistantConversation')
        .selectAll()
        .where('tenantId', '=', as.tenantId)
        .where('ownerId', '=', as.userId)
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst(),
    )
    if (!row) return yield* refuse('missing')
    return row
  })
export type Conversation = Effect.Success<ReturnType<typeof owned>>
export const latest = (row: Conversation) =>
  db.query((k) =>
    k
      .selectFrom('AssistantTurn')
      .select(['id', 'status', 'errorCode'])
      .where('tenantId', '=', row.tenantId)
      .where('conversationId', '=', row.id)
      .orderBy('createdAt', 'desc')
      .orderBy('id', 'desc')
      .executeTakeFirst(),
  )
/** a turn has used these abilities, whatever came of it */
export const noteAbilities = (row: Conversation, turnId: string, codes: readonly string[]) =>
  db.query((k) =>
    k
      .updateTable('AssistantTurn')
      .set({
        abilities: sql<string[]>`(
          select jsonb_agg(distinct code)
          from jsonb_array_elements_text(abilities || ${JSON.stringify(codes)}::jsonb) as code
        )`,
      })
      .where('tenantId', '=', row.tenantId)
      .where('conversationId', '=', row.id)
      .where('id', '=', turnId)
      .execute(),
  )
export const history = (row: Conversation, after = 0, count?: number) =>
  db.query((k) => {
    const q = k
      .selectFrom('AssistantMessage')
      .select(['id', 'sequence', 'turnId', 'role', 'parts', 'artifact', 'status'])
      .where('tenantId', '=', row.tenantId)
      .where('conversationId', '=', row.id)
      .where('sequence', '>', after)
      .orderBy('sequence')
    return (count ? q.limit(count) : q).execute()
  })
export type Message = Effect.Success<ReturnType<typeof history>>[number]
export const end = (
  row: Conversation,
  turnId: string,
  status: string,
  errorCode: string | null = null,
) =>
  db.query((k) =>
    k
      .updateTable('AssistantTurn')
      .set({ status, errorCode, finishedAt: new Date() })
      .where('tenantId', '=', row.tenantId)
      .where('conversationId', '=', row.id)
      .where('id', '=', turnId)
      .where('status', '=', 'running')
      .execute(),
  )
