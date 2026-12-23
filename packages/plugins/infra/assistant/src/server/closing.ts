import { Effect } from 'effect'
import { sql } from 'kysely'
import { db } from './db.ts'
import { LAPSED } from './ending.ts'

// What is over when an ability is closed, or somebody takes back their word
// (§32.111 ⑤, §32.112 ④⑤): whatever waited for a decision, and whatever was
// allowed to go on without one. It stays over when the ability is opened
// again, even under the same terms, which is why it is written down here and
// not only looked at when it is needed.
//
// It happens inside the change that closes the ability. That one holds the
// tenant and the ability, so the order everywhere is: tenant, ability,
// conversation, message. A transaction that has a conversation and comes to
// want one of the first two has to have locked the tenant before it.

// Of the tables below only messages have these two columns.

/** a card that waits, or one that still lets something go on */
const alive = sql<boolean>`(artifact ? 'change' and (status = 'pending' or (
  artifact #> '{change,grant}' is not null
  and artifact #> '{change,grant,revokedAt}' is null)))`
/** a reply held until its reader allows the ability */
const asked = sql<boolean>`(artifact ? 'gate' and not artifact ? 'decision')`

const close = Effect.fn('Assistant.close')(function* (
  tenantId: string,
  { ability, userId }: { readonly ability?: string; readonly userId?: string | undefined },
) {
  const of =
    ability === undefined
      ? sql<boolean>`true`
      : sql<boolean>`artifact ->> 'requiresCapability' = ${ability}`
  // in the order of their ids, so that two of these wait for each other
  const conversations = yield* db.query((k) =>
    k
      .selectFrom('AssistantConversation as c')
      .select('c.id')
      .where('c.tenantId', '=', tenantId)
      .$if(userId !== undefined, (q) => q.where('c.ownerId', '=', userId!))
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('AssistantMessage as m')
            .select('m.id')
            .whereRef('m.tenantId', '=', 'c.tenantId')
            .whereRef('m.conversationId', '=', 'c.id')
            .where(of)
            .where((e) => e.or([alive, asked])),
        ),
      )
      .orderBy('c.id')
      .forUpdate()
      .execute(),
  )
  const ids = conversations.map(({ id }) => id)
  if (!ids.length) return
  const at = new Date().toISOString()
  yield* db.query((k) =>
    k
      .updateTable('AssistantMessage')
      .set({
        status: sql<string>`case when status = 'pending' then 'expired' else status end`,
        artifact: sql<Record<string, unknown>>`case
          when artifact #> '{change,grant}' is not null
            and artifact #> '{change,grant,revokedAt}' is null
          then jsonb_set(artifact, '{change,grant,revokedAt}', to_jsonb(${at}::text))
          else artifact end`,
      })
      .where('tenantId', '=', tenantId)
      .where('conversationId', 'in', ids)
      .where(of)
      .where(alive)
      .execute(),
  )
  yield* db.query((k) =>
    k
      .updateTable('AssistantTurn')
      .set({ status: 'interrupted', finishedAt: new Date(), errorCode: LAPSED })
      .where('tenantId', '=', tenantId)
      .where('conversationId', 'in', ids)
      .where('status', '=', 'permission')
      .where(
        'id',
        'in',
        k
          .selectFrom('AssistantMessage as m')
          .select('m.turnId')
          .where('m.tenantId', '=', tenantId)
          .where('m.conversationId', 'in', ids)
          .where(of)
          .where(asked),
      )
      .execute(),
  )
  // what is on somebody's screen is old now
  yield* db.query((k) =>
    k
      .updateTable('AssistantConversation')
      .set((eb) => ({ revision: eb('revision', '+', 1) }))
      .where('tenantId', '=', tenantId)
      .where('id', 'in', ids)
      .execute(),
  )
})

/** an institution closed an ability, or one person no longer lets it be used for them */
export const closeAbility = (tenantId: string, ability: string, userId?: string) =>
  close(tenantId, { ability, userId }).pipe(Effect.orDie)

/** an institution closed the assistant: nothing goes on, whatever it was about */
export const closeAll = (tenantId: string) =>
  Effect.gen(function* () {
    yield* close(tenantId, {})
    yield* db.query((k) =>
      k
        .updateTable('AssistantTurn')
        .set({ status: 'interrupted', finishedAt: new Date() })
        .where('tenantId', '=', tenantId)
        .where('status', '=', 'running')
        .execute(),
    )
  }).pipe(Effect.orDie)

/** nobody goes on with what this process, or the one before it, was at when it ended */
export const recover = db
  .query((k) =>
    k
      .updateTable('AssistantTurn')
      .set({ status: 'interrupted', finishedAt: new Date() })
      // the last two are of the release before, which waited with its turns
      .where('status', 'in', ['running', 'confirm', 'review'])
      .execute(),
  )
  .pipe(Effect.orDie, Effect.asVoid)
