import { Clock, Duration, Effect } from 'effect'
import { type Orm, type QueryFailed, transaction } from '@qualy/plugin-database/server'
import { Documents } from '@qualy/plugin-documents/server'
import { Secrets } from '@qualy/plugin-secrets/plugin'
import { Storage } from '@qualy/plugin-storage/server'
import {
  type Task,
  TaskFailed,
  type TaskHandler,
  type TaskPostponed,
} from '@qualy/plugin-tasks/server'
import { db, editionOf } from './db.ts'
import { fileOf, secretOf } from './pictures.ts'
import { PAGES_MOST } from './reading.ts'

// The pages of a file as they look, each drawn once and kept beside it.
//
// Whoever puts a charter right or looks up a clause of it sees its pages. They
// are handed out as every other file is, by the one interface that knows who
// may have which, so they are files as well: made here, beside the reading of
// the words and without anybody waiting for them.

export const DRAW = 'assessment.charter.draw'

/** the longer side of a page in pixels: small print can be read on it, and enlarged as well */
const SIDE = 2_000
/** as many pages as fit one answer of whatever draws them */
const AT_ONCE = 4

/** the pictures of the pages of a file there are by now, by the number of the page */
export const picturesOf = (tenantId: string, attachmentId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('CharterPicture')
        .select(['number', 'pictureId'])
        .where('tenantId', '=', tenantId)
        .where('attachmentId', '=', attachmentId)
        .execute(),
    )
    .pipe(
      Effect.map(
        (rows): ReadonlyMap<number, string> =>
          new Map(rows.map(({ number, pictureId }) => [number, pictureId])),
      ),
    )

/** which of some files are pictures of a page of a charter, in any edition of it or in those that went out */
export const picturesAmong = (
  tenantId: string,
  charterId: string,
  asked: readonly string[],
  any: boolean,
) =>
  asked.length === 0
    ? Effect.succeed([])
    : db
        .query((k) =>
          k
            .selectFrom('CharterEdition as e')
            .innerJoin('CharterPicture as p', (join) =>
              join
                .onRef('p.tenantId', '=', 'e.tenantId')
                .onRef('p.attachmentId', '=', 'e.attachmentId'),
            )
            .select('p.pictureId')
            .distinct()
            .where('e.tenantId', '=', tenantId)
            .where('e.charterId', '=', charterId)
            .where('p.pictureId', 'in', [...asked])
            .$if(!any, (q) => q.where('e.state', 'in', ['published', 'replaced']))
            .execute(),
        )
        .pipe(Effect.map((rows): readonly string[] => rows.map(({ pictureId }) => pictureId)))

type Needs = Orm | Storage | Documents | Secrets

/** every page of a file that was not drawn before, kept as a picture of its own */
export const drawPages = Effect.fnUntraced(function* ({
  tenantId,
  attachmentId,
  ownerUserId,
  password,
}: {
  readonly tenantId: string
  readonly attachmentId: string
  /** who brought the file, whose its pictures are as well */
  readonly ownerUserId: string
  readonly password?: string | undefined
}) {
  const storage = yield* Storage
  const documents = yield* Documents
  const bytes = yield* fileOf(storage, tenantId, attachmentId)
  if (bytes === null) return
  const drawn = yield* picturesOf(tenantId, attachmentId)
  let total = 1
  for (let from = 1; from <= Math.min(total, PAGES_MOST); from += AT_ONCE) {
    const wanted = Array.from({ length: AT_ONCE }, (_, n) => from + n)
    // the first of them say how many there are
    if (from > 1 && wanted.every((number) => number > total || drawn.has(number))) continue
    const opened = yield* documents
      .open(bytes, {
        from,
        count: AT_ONCE,
        side: SIDE,
        ...(password === undefined ? {} : { password }),
      })
      .pipe(Effect.mapError(() => new TaskFailed({ reason: 'documents' })))
    // a flow of words has no pages, and what cannot be opened says so where it is read
    if (opened._tag !== 'pages') return
    total = opened.total
    for (const { number, picture } of opened.pages) {
      if (picture === null || drawn.has(number)) continue
      const kept = yield* storage
        .keep({
          tenantId,
          ownerUserId,
          filename: `page-${String(number)}.jpg`,
          mime: 'image/jpeg',
          bytes: Buffer.from(picture, 'base64'),
        })
        .pipe(Effect.mapError(() => new TaskFailed({ reason: 'storage' })))
      const at = new Date(yield* Clock.currentTimeMillis)
      yield* transaction(
        Effect.gen(function* () {
          const row = yield* db.query((k) =>
            k
              .insertInto('CharterPicture')
              .values({
                tenantId,
                attachmentId,
                number,
                pictureId: kept.id,
                drawnAt: at,
              })
              .onConflict((on) => on.columns(['tenantId', 'attachmentId', 'number']).doNothing())
              .returning('id')
              .executeTakeFirst(),
          )
          // somebody else drew it meanwhile: this one is nobody's, and is swept
          if (row === undefined) return
          yield* storage.bind({ tenantId, attachmentId: kept.id, ownerUserId }).pipe(Effect.orDie)
        }),
      )
    }
  }
})

const drawing = Effect.fn('Library.draw')(function* ({ tenantId, subject: editionId }: Task) {
  const edition = yield* editionOf(tenantId, editionId)
  if (edition === null || edition.state === 'dropped') return
  yield* drawPages({
    tenantId,
    attachmentId: edition.attachmentId,
    ownerUserId: edition.createdBy,
    password: yield* secretOf(yield* Secrets, tenantId, editionId),
  })
})

export const drawHandler: TaskHandler<Needs> = {
  kind: DRAW,
  concurrency: 2,
  timeout: Duration.minutes(10),
  run: (task): Effect.Effect<void, TaskFailed | TaskPostponed | QueryFailed, Needs> =>
    drawing(task),
}
