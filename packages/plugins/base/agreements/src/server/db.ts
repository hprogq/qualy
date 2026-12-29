import { Effect } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import { entities } from '../db/entities.ts'
import type { Answer } from '../plugin.ts'

const db = Db.scope([...entities] as const)

export interface AnswerRow {
  readonly answer: Answer
  readonly conditions: readonly string[]
  readonly answeredAt: Date
}

/** whether everything here was in what somebody was shown when they answered */
export const covers = (shown: readonly string[], now: readonly string[]): boolean =>
  now.every((condition) => shown.includes(condition))

const uuids = (values: readonly string[]) => sql<string[]>`${[...values]}::uuid[]`

const last = (tenantId: string, code: string, userIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('AgreementAnswer')
      .distinctOn('userId')
      .select(['userId', 'answer', 'conditions', 'answeredAt'])
      .where('tenantId', '=', tenantId)
      .where('code', '=', code)
      .where((of) => of('userId', '=', of.fn.any(uuids(userIds))))
      .orderBy('userId')
      .orderBy('id', 'desc')
      .execute(),
  )

const answerIn = (row: {
  readonly answer: string
  readonly conditions: readonly string[]
  readonly answeredAt: Date | string
}): AnswerRow => ({
  answer: row.answer as Answer,
  conditions: row.conditions,
  answeredAt: new Date(row.answeredAt),
})

/** what somebody said last; null where they said nothing yet */
export const answerOf = (tenantId: string, code: string, userId: string) =>
  last(tenantId, code, [userId]).pipe(Effect.map(([row]) => (row ? answerIn(row) : null)))

/** what each of these people said last, by who they are; nobody who said nothing is in it */
export const answersOf = (tenantId: string, code: string, userIds: readonly string[]) =>
  userIds.length === 0
    ? Effect.succeed<ReadonlyMap<string, AnswerRow>>(new Map())
    : last(tenantId, code, userIds).pipe(
        Effect.map(
          (rows): ReadonlyMap<string, AnswerRow> =>
            new Map(rows.map((row) => [row.userId, answerIn(row)])),
        ),
      )

/** everything somebody said to one of them, the first of it first */
export const saidOf = (tenantId: string, code: string, userId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AgreementAnswer')
        .select(['answer', 'conditions', 'answeredAt'])
        .where('tenantId', '=', tenantId)
        .where('userId', '=', userId)
        .where('code', '=', code)
        .orderBy('id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map(answerIn)))

export const writeAnswer = ({
  conditions,
  ...row
}: AnswerRow & { readonly tenantId: string; readonly userId: string; readonly code: string }) =>
  db.query((k) =>
    k
      .insertInto('AgreementAnswer')
      .values({ ...row, conditions: sql<string[]>`${[...conditions]}::text[]` })
      .execute(),
  )

/**
 * Answers another one took the place of before a moment, at most so many of
 * them; how many went. What was done while the older one held is kept for as
 * long as this is, and the last one is never dropped.
 */
export const dropReplaced = (before: Date, limit: number) =>
  db
    .query((k) =>
      k
        .deleteFrom('AgreementAnswer')
        .where('id', 'in', (of) =>
          of
            .selectFrom('AgreementAnswer as old')
            .select('old.id')
            .where(({ exists, selectFrom }) =>
              exists(
                selectFrom('AgreementAnswer as next')
                  .select('next.id')
                  .whereRef('next.tenantId', '=', 'old.tenantId')
                  .whereRef('next.userId', '=', 'old.userId')
                  .whereRef('next.code', '=', 'old.code')
                  .whereRef('next.id', '>', 'old.id')
                  .where('next.answeredAt', '<', before),
              ),
            )
            .limit(limit),
        )
        .executeTakeFirst(),
    )
    .pipe(Effect.map(({ numDeletedRows }) => Number(numDeletedRows)))
