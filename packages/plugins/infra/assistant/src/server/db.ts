import { Effect } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { entities } from '../db/entities.ts'
import { AssistantRefused } from '../errors.ts'

export const db = Db.scope(entities)
export const FEATURE = 'assistant.conversation'
export const refuse = (reason: AssistantRefused['reason']) => new AssistantRefused({ reason })
/**
 * Removes the conversations nobody has touched for as long as they are kept.
 * What files they had are handed to whoever lets go of them, in the same
 * transaction: afterwards nobody would know whose they were.
 */
export const purge = <E, R>(
  release: (
    owner: { readonly tenantId: string; readonly ownerUserId: string },
    attachmentIds: readonly string[],
  ) => Effect.Effect<unknown, E, R>,
) =>
  Effect.gen(function* () {
    const gone = yield* db.query((k) =>
      k
        .selectFrom('AssistantConversation')
        .select(['id', 'tenantId', 'ownerId'])
        .where('lastActiveAt', '<=', sql<Date>`now()-interval '3 years'`)
        .orderBy('lastActiveAt')
        .forUpdate()
        .skipLocked()
        .limit(200)
        .execute(),
    )
    for (const row of gone) {
      const files = yield* filesOf(row)
      if (files.length)
        yield* release(
          { tenantId: row.tenantId, ownerUserId: row.ownerId },
          files.map(({ attachmentId }) => attachmentId),
        )
    }
    if (gone.length)
      yield* db.query((k) =>
        k
          .deleteFrom('AssistantConversation')
          .where(
            'id',
            'in',
            gone.map(({ id }) => id),
          )
          .execute(),
      )
  })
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

/** the files that were sent in a conversation, in the order they came */
export const filesOf = (row: Pick<Conversation, 'tenantId' | 'id'>) =>
  db.query((k) =>
    k
      .selectFrom('AssistantFile')
      .select(['number', 'attachmentId'])
      .where('tenantId', '=', row.tenantId)
      .where('conversationId', '=', row.id)
      .orderBy('number')
      .execute(),
  )
export const putFiles = (
  row: Pick<Conversation, 'tenantId' | 'id'>,
  files: readonly { readonly number: number; readonly attachmentId: string }[],
) =>
  files.length === 0
    ? Effect.void
    : db
        .query((k) =>
          k
            .insertInto('AssistantFile')
            .values(
              files.map((file) => ({ tenantId: row.tenantId, conversationId: row.id, ...file })),
            )
            .execute(),
        )
        .pipe(Effect.asVoid)
