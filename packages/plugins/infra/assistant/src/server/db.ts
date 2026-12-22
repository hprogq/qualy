import { Effect } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { entities } from '../db/entities.ts'
import { AssistantRefused } from '../errors.ts'

export const db = Db.scope(entities)
export const FEATURE = 'assistant.conversation'
export const refuse = (reason: AssistantRefused['reason']) => new AssistantRefused({ reason })
export const interrupt = (tenant?: string) =>
  db
    .query((k) => {
      const q = k
        .updateTable('AssistantTurn')
        .set({ status: 'interrupted', finishedAt: new Date() })
        .where('status', 'in', tenant ? ['running', 'confirm'] : ['running'])
      return (tenant ? q.where('tenantId', '=', tenant) : q).execute()
    })
    .pipe(Effect.orDie, Effect.asVoid)
// Startup compares the actual configured terms, including a narrowing that
// requires no new tenant confirmation. Ordinary reviews and questions survive.
export const expireCreations = (conditions: string) =>
  db.query((k) =>
    k
      .updateTable('AssistantTurn')
      .set({ status: 'interrupted', finishedAt: new Date() })
      .where('status', '=', 'confirm')
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('AssistantMessage as m')
              .select('m.id')
              .whereRef('m.tenantId', '=', 'AssistantTurn.tenantId')
              .whereRef('m.turnId', '=', 'AssistantTurn.id')
              .where(sql<boolean>`m.artifact->>'conditions' = ${conditions}`),
          ),
        ),
      )
      .execute(),
  )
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
