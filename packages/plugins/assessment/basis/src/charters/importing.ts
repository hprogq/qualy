import { Effect, Redacted } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { UploadTicket } from '@qualy/plugin-storage/upload'
import { enqueue } from '@qualy/plugin-tasks/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { CharterDropped } from '../actions.ts'
import { CharterNotFound, CharterRefused, CharterUploadRefused } from '../errors.ts'
import { actorOf } from './access.ts'
import { type LibraryContext, passwordOf } from './context.ts'
import { changeEdition, db, editionOf, nextNumber, texts } from './db.ts'
import { DRAW } from './drawing.ts'
import { READ } from './reading.ts'

// Files brought into the library, and what is decided about each before
// anybody reads a word of it.

/** a file larger than this is not opened by anything here */
export const FILE_MOST = 20n * 1024n * 1024n

export interface Arrived {
  readonly charterId: string
  readonly editionId: string
}

export interface ImportingMethods {
  /** permission to put one file in for a unit; `charterId` for another edition of what is there */
  readonly prepareUpload: (
    as: Principal,
    input: {
      readonly orgNodeId: string
      readonly fileName: string
      readonly declaredMime: string
      readonly size: bigint
    },
  ) => Effect.Effect<UploadTicket, AccessDenied | CharterUploadRefused>
  /** the bytes are there: it is a charter of that unit from now on, and waits to be read */
  readonly arrive: (
    as: Principal,
    input: { readonly reservationId: string; readonly orgNodeId: string },
  ) => Effect.Effect<Arrived, AccessDenied | CharterUploadRefused>
  /** the same for the next edition of a charter that is there */
  readonly arriveFor: (
    as: Principal,
    charterId: string,
    reservationId: string,
  ) => Effect.Effect<
    Arrived,
    AccessDenied | CharterNotFound | CharterRefused | CharterUploadRefused
  >
  /**
   * The same two for a file of somebody's own that is there already, such as
   * one they sent to the assistant: the library has one of its own from then
   * on, and theirs stays theirs. Called inside the transaction of whoever asks.
   */
  readonly take: (
    as: Principal,
    attachmentId: string,
    to: { readonly orgNodeId: string } | { readonly charterId: string },
  ) => Effect.Effect<
    Arrived,
    AccessDenied | CharterNotFound | CharterRefused | CharterUploadRefused
  >
  readonly unlock: (
    as: Principal,
    charterId: string,
    password: string,
  ) => Effect.Effect<void, AccessDenied | CharterNotFound | CharterRefused>
  /** reads it once more from the beginning, whatever became of it the last time */
  readonly readAgain: (
    as: Principal,
    charterId: string,
  ) => Effect.Effect<void, AccessDenied | CharterNotFound | CharterRefused>
  /** what it was taken for: the next edition of that one, or something of its own */
  readonly decide: (
    as: Principal,
    charterId: string,
    how: 'edition' | 'own',
  ) => Effect.Effect<Arrived, AccessDenied | CharterNotFound | CharterRefused>
  /** takes away what was never published */
  readonly drop: (
    as: Principal,
    charterId: string,
  ) => Effect.Effect<void, AccessDenied | CharterNotFound | CharterRefused>
}

export const makeImporting = (context: LibraryContext): ImportingMethods => {
  const { withDb, by, access, audit, storage, secrets } = context

  const received = Effect.fnUntraced(function* (as: Principal, reservationId: string) {
    const { id, filename } = yield* storage
      .completeUpload({ tenantId: as.tenantId, ownerUserId: as.userId, reservationId })
      .pipe(
        Effect.catchTags({
          STORAGE_RESERVATION_NOT_FOUND: () => new CharterUploadRefused({ reason: 'gone' }),
          STORAGE_RESERVATION_INVALID: ({ reason }) => new CharterUploadRefused({ reason }),
          STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
        }),
      )
    return { attachmentId: id, fileName: filename.slice(0, 255) }
  })

  const bind = (as: Principal, attachmentId: string) =>
    storage
      .bind({ tenantId: as.tenantId, attachmentId, ownerUserId: as.userId })
      .pipe(Effect.mapError(() => new CharterUploadRefused({ reason: 'gone' })))

  /** a file of theirs, handed in to the library */
  const handedIn = (as: Principal, attachmentId: string) =>
    storage.handIn({ tenantId: as.tenantId, ownerUserId: as.userId, attachmentId }).pipe(
      Effect.mapError(
        (error) =>
          new CharterUploadRefused({
            reason: error._tag === 'STORAGE_UPLOAD_REFUSED' ? error.reason : 'gone',
          }),
      ),
      Effect.map(({ id, filename }) => ({
        attachmentId: id,
        fileName: filename.slice(0, 255),
      })),
    )

  const waits = (tenantId: string, editionId: string) =>
    enqueue([
      { tenantId, kind: READ, subject: editionId },
      // what its pages look like, beside what they say
      { tenantId, kind: DRAW, subject: editionId },
    ])

  const newEdition = Effect.fnUntraced(function* (
    as: Principal,
    of: { readonly charterId: string; readonly number: number },
    file: { readonly attachmentId: string; readonly fileName: string },
  ) {
    const { at, userId } = yield* by(as)
    const { id } = yield* db.query((k) =>
      k
        .insertInto('CharterEdition')
        .values({
          tenantId: as.tenantId,
          ...of,
          ...file,
          state: 'waiting',
          title: file.fileName.replace(/\.[^.]+$/u, '').trim() || file.fileName,
          // until somebody has said what it is called
          drafted: texts(['title']),
          createdAt: at,
          createdBy: userId,
          updatedAt: at,
          updatedBy: userId,
        })
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    yield* db.query((k) =>
      k
        .updateTable('Charter')
        .set({ draftEditionId: id, updatedAt: at })
        .where('tenantId', '=', as.tenantId)
        .where('id', '=', of.charterId)
        .execute(),
    )
    yield* waits(as.tenantId, id)
    return { charterId: of.charterId, editionId: id }
  })

  type File = { readonly attachmentId: string; readonly fileName: string }

  /** a charter nobody had before, in the transaction that is open */
  const ofUnit = Effect.fnUntraced(function* <E, R>(
    as: Principal,
    orgNodeId: string,
    file: Effect.Effect<File, E, R>,
  ) {
    yield* access.holdTenant(as.tenantId)
    yield* access.requireAt(as, orgNodeId)
    const kept = yield* file
    const { at, userId } = yield* by(as)
    const { id } = yield* db.query((k) =>
      k
        .insertInto('Charter')
        .values({
          tenantId: as.tenantId,
          orgNodeId,
          createdAt: at,
          createdBy: userId,
          updatedAt: at,
        })
        .returning('id')
        .executeTakeFirstOrThrow(),
    )
    return yield* newEdition(as, { charterId: id, number: 1 }, kept)
  })

  /** the next edition of one that is there */
  const ofCharter = Effect.fnUntraced(function* <E, R>(
    as: Principal,
    charterId: string,
    file: Effect.Effect<File, E, R>,
  ) {
    const charter = yield* access.hold(as, charterId)
    if (charter.draftEditionId !== null) return yield* new CharterRefused({ reason: 'draft-there' })
    const kept = yield* file
    const number = yield* nextNumber(as.tenantId, charterId)
    return yield* newEdition(as, { charterId, number }, kept)
  })

  /** the edition being worked on, whatever state it is in */
  const holdHand = Effect.fnUntraced(function* (as: Principal, charterId: string) {
    const charter = yield* access.hold(as, charterId)
    const edition =
      charter.draftEditionId === null
        ? null
        : yield* editionOf(as.tenantId, charter.draftEditionId, true)
    if (edition === null) return yield* new CharterRefused({ reason: 'not-proofreading' })
    return { charter, edition }
  })

  const waitAgain = (tenantId: string, editionId: string) =>
    Effect.gen(function* () {
      yield* db.query((k) =>
        k
          .deleteFrom('CharterPage')
          .where('tenantId', '=', tenantId)
          .where('editionId', '=', editionId)
          .execute(),
      )
      yield* changeEdition(tenantId, editionId, {
        state: 'waiting',
        reason: null,
        pagesRead: 0,
        pagesTotal: null,
      })
      yield* waits(tenantId, editionId)
    })

  return {
    prepareUpload: Effect.fn('Library.prepareUpload')(function* (as, input) {
      yield* access.requireAt(as, input.orgNodeId)
      return yield* storage
        .prepareUpload({
          tenantId: as.tenantId,
          ownerUserId: as.userId,
          filename: input.fileName,
          declaredMime: input.declaredMime,
          size: input.size,
          maxFileBytes: FILE_MOST,
        })
        .pipe(
          Effect.catchTags({
            STORAGE_UPLOAD_REFUSED: ({ reason }) => new CharterUploadRefused({ reason }),
            STORAGE_BACKEND_UNAVAILABLE: (error) => Effect.die(error),
          }),
        )
    }),

    arrive: Effect.fn('Library.arrive')(function* (as, { reservationId, orgNodeId }) {
      yield* access.requireAt(as, orgNodeId)
      const file = yield* received(as, reservationId)
      return yield* withDb(
        transaction(ofUnit(as, orgNodeId, Effect.as(bind(as, file.attachmentId), file))),
      )
    }),

    arriveFor: Effect.fn('Library.arriveFor')(function* (as, charterId, reservationId) {
      const file = yield* received(as, reservationId)
      return yield* withDb(
        transaction(ofCharter(as, charterId, Effect.as(bind(as, file.attachmentId), file))),
      )
    }),

    take: Effect.fn('Library.take')((as, attachmentId, to) =>
      withDb(
        transaction(
          'charterId' in to
            ? ofCharter(as, to.charterId, handedIn(as, attachmentId))
            : ofUnit(as, to.orgNodeId, handedIn(as, attachmentId)),
        ),
      ),
    ),

    unlock: Effect.fn('Library.unlock')((as, charterId, password) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { edition } = yield* holdHand(as, charterId)
            if (edition.state !== 'locked') {
              return yield* new CharterRefused({ reason: 'not-proofreading' })
            }
            yield* secrets.put(passwordOf(as.tenantId, edition.id), Redacted.make(password))
            yield* waitAgain(as.tenantId, edition.id)
          }),
        ),
      ),
    ),

    readAgain: Effect.fn('Library.readAgain')((as, charterId) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { edition } = yield* holdHand(as, charterId)
            if (edition.state === 'waiting' || edition.state === 'reading') return
            yield* waitAgain(as.tenantId, edition.id)
          }),
        ),
      ),
    ),

    decide: Effect.fn('Library.decide')((as, charterId, how) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { charter, edition } = yield* holdHand(as, charterId)
            const { at, userId } = yield* by(as)
            const own = { charterId, editionId: edition.id }
            if (edition.likelyOf === null || edition.likeness === 'refused') return own
            if (how === 'own') {
              yield* changeEdition(as.tenantId, edition.id, { likeness: 'refused' }, { at, userId })
              return own
            }
            // only one nobody has published yet can still be taken for another
            if (charter.currentEditionId !== null) {
              return yield* new CharterRefused({ reason: 'draft-there' })
            }
            const other = yield* access.hold(as, edition.likelyOf)
            if (other.draftEditionId !== null) {
              return yield* new CharterRefused({ reason: 'draft-there' })
            }
            const number = yield* nextNumber(as.tenantId, other.id)
            yield* db.query((k) =>
              k
                .updateTable('CharterEdition')
                .set({ charterId: other.id, number, likelyOf: null, likeness: null })
                .where('tenantId', '=', as.tenantId)
                .where('id', '=', edition.id)
                .execute(),
            )
            for (const [id, draftEditionId] of [
              [other.id, edition.id],
              [charterId, null],
            ] as const) {
              yield* db.query((k) =>
                k
                  .updateTable('Charter')
                  .set({ draftEditionId, updatedAt: at })
                  .where('tenantId', '=', as.tenantId)
                  .where('id', '=', id)
                  .execute(),
              )
            }
            // the shell it came in is nothing any more
            yield* db.query((k) =>
              k
                .deleteFrom('Charter')
                .where('tenantId', '=', as.tenantId)
                .where('id', '=', charterId)
                .execute(),
            )
            return { charterId: other.id, editionId: edition.id }
          }),
        ),
      ),
    ),

    drop: Effect.fn('Library.drop')((as, charterId) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { charter, edition } = yield* holdHand(as, charterId)
            const { at, userId } = yield* by(as)
            yield* changeEdition(as.tenantId, edition.id, { state: 'dropped' }, { at, userId })
            yield* secrets.delete(passwordOf(as.tenantId, edition.id))
            yield* audit.record(CharterDropped, {
              tenantId: as.tenantId,
              actor: actorOf(as),
              target: { id: charterId, label: edition.title },
              details: { edition: edition.number },
            })
            if (charter.currentEditionId === null) {
              // its editions go with it; the file is taken out of circulation
              yield* db.query((k) =>
                k
                  .deleteFrom('Charter')
                  .where('tenantId', '=', as.tenantId)
                  .where('id', '=', charterId)
                  .execute(),
              )
              yield* storage
                .retire({ tenantId: as.tenantId, attachmentId: edition.attachmentId })
                .pipe(Effect.ignore)
              return
            }
            yield* db.query((k) =>
              k
                .updateTable('Charter')
                .set({ draftEditionId: null, updatedAt: at })
                .where('tenantId', '=', as.tenantId)
                .where('id', '=', charterId)
                .execute(),
            )
          }),
        ),
      ),
    ),
  }
}
