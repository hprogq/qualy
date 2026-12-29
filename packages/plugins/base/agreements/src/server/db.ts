import { Effect } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import { entities } from '../db/entities.ts'
import type { Answer } from '../plugin.ts'

const db = Db.scope([...entities] as const)

/** one thing somebody said, as it is written down */
export interface AnswerRow {
  readonly answer: Answer
  /** what they were shown when they said it */
  readonly conditions: readonly string[]
  readonly answeredAt: Date
}

/** where somebody stands with it */
export interface Standing {
  /** what they said last, and when */
  readonly answer: Answer
  readonly answeredAt: Date
  readonly shown: readonly string[]
  /** what they agree to: what they were shown, nothing, or what they had agreed to before that */
  readonly agreed: readonly string[]
}

/** whether everything here is in what somebody was shown, or agreed to */
export const covers = (known: readonly string[], now: readonly string[]): boolean =>
  now.every((condition) => known.includes(condition))

const uuids = (values: readonly string[]) => sql<string[]>`${[...values]}::uuid[]`
const kept = sql<boolean>`answer = 'kept'`

/** the last thing each of them said to all of it, and the last time they kept to that */
const last = (tenantId: string, code: string, userIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('AgreementAnswer')
      .distinctOn(['userId', kept])
      .select(['id', 'userId', 'answer', 'conditions', 'answeredAt'])
      .where('tenantId', '=', tenantId)
      .where('code', '=', code)
      .where((of) => of('userId', '=', of.fn.any(uuids(userIds))))
      .orderBy('userId')
      .orderBy(kept)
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

type Said = Effect.Success<ReturnType<typeof last>>[number]

const standingIn = (rows: readonly Said[]): Standing | null => {
  const whole = rows.find(({ answer }) => answer !== 'kept')
  if (whole === undefined) return null
  const since = rows.find(({ answer, id }) => answer === 'kept' && id > whole.id)
  const { answer, answeredAt, conditions } = answerIn(since ?? whole)
  return {
    answer,
    answeredAt,
    shown: conditions,
    agreed: whole.answer === 'agreed' ? whole.conditions : [],
  }
}

/** where somebody stands with one of them; null where they said nothing yet */
export const answerOf = (tenantId: string, code: string, userId: string) =>
  last(tenantId, code, [userId]).pipe(Effect.map(standingIn))

/** where each of these people stands, by who they are; nobody who said nothing is in it */
export const answersOf = (tenantId: string, code: string, userIds: readonly string[]) =>
  userIds.length === 0
    ? Effect.succeed<ReadonlyMap<string, Standing>>(new Map())
    : last(tenantId, code, userIds).pipe(
        Effect.map((rows): ReadonlyMap<string, Standing> => {
          const said = new Map<string, Said[]>()
          for (const row of rows) said.set(row.userId, [...(said.get(row.userId) ?? []), row])
          return new Map(
            [...said].flatMap(([userId, theirs]) => {
              const standing = standingIn(theirs)
              return standing === null ? [] : [[userId, standing] as const]
            }),
          )
        }),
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
 * long as this is, and the last one is never dropped. Nor is what somebody
 * agreed to, for as long as all they said since is that they keep to it.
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
                  .where('next.answeredAt', '<', before)
                  .where((of) =>
                    of.or([of('next.answer', '<>', 'kept'), of('old.answer', '=', 'kept')]),
                  ),
              ),
            )
            .limit(limit),
        )
        .executeTakeFirst(),
    )
    .pipe(Effect.map(({ numDeletedRows }) => Number(numDeletedRows)))
