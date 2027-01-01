import { Clock, Context, Effect, Layer, type Scope } from 'effect'
import { countsFrom, daysOf } from '@qualy/allowance-contract'
import { likeContains, pageWindow } from '@qualy/api-kit/schema'
import { transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import {
  AttachmentInvalid,
  AttachmentNotFound,
  BackendUnavailable,
  ReservationInvalid,
  ReservationNotFound,
  UploadRefused,
} from '../errors.ts'
import type { UploadTicket } from '../upload.ts'
import { objectKeyOf, type BackendOpen } from './backend.ts'
import { servedTypeOf } from './served-type.ts'
import { AuthorizationRefused, measured } from './metrics.ts'
import { StorageConfig } from './config.ts'
import {
  attachmentOf,
  attachmentsAlike,
  type SharedContent,
  attachmentsOf,
  bindAttachment,
  completeReservation,
  failReservation,
  insertAttachment,
  insertReservation,
  nextAttachmentId,
  reservationById,
  reservationOf,
  personalFiles,
  releaseAttachments,
  retireAttachment,
  usageOf,
  type AttachmentRow,
  type PersonalFile,
  type PersonalOrder,
} from './db.ts'
import { admit, admitHandedIn, personalAllowance, tenantPressure } from './quota.ts'
import { StorageBackends } from './registry.ts'

// The service business plugins call, and the only place the upload story is
// told end to end.
//
// The story has one rule behind it: nothing the uploader says is evidence.
// The browser chooses no key, declares no size that is believed, and reports
// no checksum that is recorded. It gets a ticket, writes one object, and says
// "look now" - and every fact about the attachment comes from asking the
// backend about the object that is actually there.
//
// Which backend is a question asked twice, differently. New uploads go to the
// one this deployment writes to; an existing attachment goes to the one that
// wrote it, whatever the deployment writes to today.

export interface AttachmentMeta {
  readonly id: string
  readonly tenantId: string
  readonly ownerUserId: string
  readonly backend: string
  readonly filename: string
  readonly declaredMime: string
  readonly size: bigint
  readonly integrityAlgorithm: string
  readonly integrityValue: string
  readonly status: 'staged' | 'bound' | 'retired'
  /** it lies in its owner's personal space */
  readonly personal: boolean
  readonly createdAt: number
  readonly boundAt: number | null
}

// What a caller's authorizer failed with, as the failure counter reads it: a
// refusal is an answer, set apart until the operation is measured and then
// handed back as it was; the database or a backend failing under it is
// trouble, and is left to be counted (see `Storage.open`).
const authorizationFailure = <E>(error: E): E | AuthorizationRefused<E> =>
  error instanceof BackendUnavailable ||
  (typeof error === 'object' && error !== null && '_tag' in error && error._tag === 'QueryFailed')
    ? error
    : new AuthorizationRefused(error)

const metaOf = (row: AttachmentRow): AttachmentMeta => ({
  id: row.id,
  tenantId: row.tenantId,
  ownerUserId: row.ownerUserId,
  backend: row.backend,
  filename: row.filename,
  declaredMime: row.declaredMime,
  size: row.size,
  integrityAlgorithm: row.integrityAlgorithm,
  integrityValue: row.integrityValue,
  status: row.status,
  personal: row.personal,
  createdAt: row.createdAt,
  boundAt: row.boundAt,
})

export interface PrepareUploadInput {
  readonly tenantId: string
  readonly ownerUserId: string
  readonly filename: string
  readonly declaredMime: string
  /**
   * How large the upload will be.
   *
   * Charged to the owner's allowance now and enforced by the store itself
   * later, so a client that understates it has only made its own upload fail.
   */
  readonly size: bigint
  /** for the owner's personal space: weighed there, and theirs to take away */
  readonly personal?: boolean | undefined
  /** a business rule stricter than the deployment's, if the caller has one */
  readonly maxFileBytes?: bigint | undefined
}

export interface KeepInput {
  readonly tenantId: string
  readonly ownerUserId: string
  readonly filename: string
  readonly mime: string
  /** at least one of them */
  readonly bytes: Uint8Array
}

export interface PersonalOwner {
  readonly tenantId: string
  readonly ownerUserId: string
}
export interface PersonalSpace {
  readonly used: bigint
  readonly room: bigint
  /** what was put there lately, and how much may be within those days */
  readonly uploaded: bigint
  readonly uploads: bigint
  readonly days: number
  /** the most one file may weigh */
  readonly file: bigint
}
export interface PersonalAsked {
  readonly search?: string | undefined
  readonly order: PersonalOrder
  readonly page: number
  readonly pageSize: number
}
export interface PersonalPage {
  readonly files: readonly PersonalFile[]
  readonly total: number
  readonly page: number
}

export type PrepareUploadError = UploadRefused | BackendUnavailable
export type CompleteUploadError = ReservationNotFound | ReservationInvalid | BackendUnavailable
export type BindError = AttachmentNotFound | AttachmentInvalid

export interface AttachmentOpen {
  readonly meta: AttachmentMeta
  readonly target: BackendOpen
}

export interface AttachmentRead {
  readonly meta: AttachmentMeta
  readonly body: AsyncIterable<Uint8Array>
}

export class Storage extends Context.Service<
  Storage,
  {
    /** reserves quota and hands out one limited upload credential */
    readonly prepareUpload: (
      input: PrepareUploadInput,
    ) => Effect.Effect<UploadTicket, PrepareUploadError>
    /**
     * Turns a ticket the backend can vouch for into a staged attachment.
     *
     * Idempotent: a client that retries because it never saw the response
     * gets the attachment the first call created.
     */
    readonly completeUpload: (input: {
      readonly tenantId: string
      readonly ownerUserId: string
      readonly reservationId: string
    }) => Effect.Effect<AttachmentMeta, CompleteUploadError>
    /**
     * Keeps bytes the server made of something else, a picture of a page of a
     * file say, as an attachment like any other: read the one way all of them
     * are, and staged until something refers to it and binds it. Whoever it
     * was made for is named as its owner and pays nothing for it.
     */
    readonly keep: (input: KeepInput) => Effect.Effect<AttachmentMeta, BackendUnavailable>
    readonly metadata: (input: {
      readonly tenantId: string
      readonly attachmentId: string
    }) => Effect.Effect<AttachmentMeta, AttachmentNotFound>
    readonly metadataMany: (input: {
      readonly tenantId: string
      readonly attachmentIds: readonly string[]
    }) => Effect.Effect<readonly AttachmentMeta[]>
    /**
     * Which of these attachments are one file handed in more than once: each
     * content several of them hold, by what the backends vouch for, with a
     * word for it that stays the same whichever files are asked about. One
     * file kept by two backends that vouch for it in different ways is not
     * recognised.
     */
    readonly alike: (input: {
      readonly tenantId: string
      readonly attachmentIds: readonly string[]
    }) => Effect.Effect<readonly SharedContent[]>
    /**
     * Records that an attachment has entered immutable history.
     *
     * Meant to be called inside the transaction that writes whatever refers
     * to it: bound and referenced then become the same event, and nothing can
     * sweep an attachment a record already mentions.
     */
    readonly bind: (input: {
      readonly tenantId: string
      readonly attachmentId: string
      readonly ownerUserId: string
    }) => Effect.Effect<AttachmentMeta, BindError>
    /**
     * A short-lived way to read the bytes, once the caller has decided the
     * reader may.
     *
     * The decision is the caller's whole business: storage runs the effect it
     * is handed and learns nothing from it, which is what keeps a plugin that
     * knows about buckets from also knowing about students.
     *
     * Whatever the authorizer fails with is a refusal - an answer, handed back
     * to the caller unchanged and not counted as a storage failure - except a
     * `QueryFailed` or a `BackendUnavailable`, which are trouble wherever they
     * come from. An authorizer that hits any other kind of trouble dies.
     */
    readonly open: <E, R>(
      input: { readonly tenantId: string; readonly attachmentId: string },
      authorize: (meta: AttachmentMeta) => Effect.Effect<void, E, R>,
    ) => Effect.Effect<AttachmentOpen, AttachmentNotFound | BackendUnavailable | E, R>
    /** Server-side reading with the same authorization as open and a scoped body. */
    readonly read: <E, R>(
      input: { readonly tenantId: string; readonly attachmentId: string },
      authorize: (meta: AttachmentMeta) => Effect.Effect<void, E, R>,
    ) => Effect.Effect<AttachmentRead, AttachmentNotFound | BackendUnavailable | E, R | Scope.Scope>
    /**
     * Takes a bound attachment out of circulation, without deleting anything.
     *
     * Nothing new may refer to it; everything that already does still reads.
     */
    readonly retire: (input: {
      readonly tenantId: string
      readonly attachmentId: string
    }) => Effect.Effect<void, AttachmentNotFound | AttachmentInvalid>
    /** how full somebody's personal space is, and how much they may still put there */
    readonly personalSpace: (owner: PersonalOwner) => Effect.Effect<PersonalSpace>
    /** a numbered page of what lies in it */
    readonly personalFiles: (
      owner: PersonalOwner,
      asked: PersonalAsked,
    ) => Effect.Effect<PersonalPage>
    /**
     * Takes files out of it, for their owner or for whatever they belonged to
     * when that is deleted. They are gone for everybody at once and give their
     * room back; the objects are kept for as long as such things are kept.
     * Ones that are not there are passed over. May be called inside the
     * transaction that lets go of them.
     */
    readonly release: (
      owner: PersonalOwner,
      attachmentIds: readonly string[],
    ) => Effect.Effect<{ readonly files: number; readonly bytes: bigint }>
    /**
     * Hands a file of somebody's own in to the business, which has one of its
     * own from then on: what becomes of the other is nothing to it. Nothing is
     * copied, and it weighs on its owner as anything they hand in. It is bound
     * already, so this is called inside the transaction that refers to it.
     */
    readonly handIn: (
      input: PersonalOwner & { readonly attachmentId: string },
    ) => Effect.Effect<AttachmentMeta, AttachmentNotFound | UploadRefused>
    /**
     * Takes an upload's bytes for a store that has no door of its own.
     *
     * The reservation id is the whole credential, exactly as a signed url
     * would be: unguessable, single-purpose and expiring. The reserved size
     * is enforced by the store while it reads.
     */
    readonly receiveUpload: (input: {
      readonly reservationId: string
      readonly body: AsyncIterable<Uint8Array>
    }) => Effect.Effect<void, ReservationNotFound | ReservationInvalid | BackendUnavailable>
  }
>()('@qualy/plugin-storage/Storage') {}

const make = () =>
  Effect.gen(function* () {
    const config = yield* StorageConfig
    const backends = yield* StorageBackends
    const limits = config.limits
    // the database is bound here rather than demanded by every method: what
    // this service publishes is "attachments", and a caller should not have to
    // hold a connection to ask for one
    const withDb = yield* withDatabase

    const prepareUpload = (input: PrepareUploadInput) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const ceiling =
          input.maxFileBytes === undefined
            ? limits.maxFileBytes
            : input.maxFileBytes < limits.maxFileBytes
              ? input.maxFileBytes
              : limits.maxFileBytes
        if (input.size <= 0n || input.size > ceiling) {
          return yield* Effect.fail(new UploadRefused({ reason: 'file-too-large' }))
        }

        const backend = yield* backends.forWrite
        const grantExpiresAt = now + limits.uploadGrantTtlMinutes * 60 * 1000
        const cleanupAfter = grantExpiresAt + limits.uploadCleanupGraceMinutes * 60 * 1000

        // admission and the insert are one transaction because the locks are
        // what make the reading true, and they end when it commits
        const reserved = yield* transaction(
          Effect.gen(function* () {
            const usage = yield* admit(
              {
                tenantId: input.tenantId,
                ownerUserId: input.ownerUserId,
                bytes: input.size,
                personal: input.personal ?? false,
                now,
              },
              limits,
            )
            const attachmentId = yield* nextAttachmentId
            const storageKey = objectKeyOf(input.tenantId, attachmentId)
            const reservationId = yield* insertReservation({
              tenantId: input.tenantId,
              ownerUserId: input.ownerUserId,
              attachmentId,
              backend: backend.code,
              storageKey,
              filename: input.filename,
              declaredMime: input.declaredMime,
              reservedBytes: input.size,
              personal: input.personal ?? false,
              grantExpiresAt,
              cleanupAfter,
              now,
            })
            return { attachmentId, storageKey, reservationId, usage }
          }),
        )

        const pressure = tenantPressure(reserved.usage.tenantCommittedBytes + input.size, limits)
        if (pressure !== null) {
          yield* Effect.logWarning(
            `tenant ${input.tenantId} storage usage is ${pressure}: ${
              reserved.usage.tenantCommittedBytes + input.size
            } of ${limits.tenantHardBytes} bytes committed`,
          )
        }

        // the credential is minted after the ticket is committed, never while
        // holding the tenant's quota lock: signing one is a network call for
        // some providers, and every upload in the tenant would queue behind it
        return yield* backend
          .prepareUpload({
            tenantId: input.tenantId,
            ownerUserId: input.ownerUserId,
            attachmentId: reserved.attachmentId,
            reservationId: reserved.reservationId,
            key: reserved.storageKey,
            maxBytes: input.size,
            grantExpiresAt: new Date(grantExpiresAt),
          })
          .pipe(
            Effect.map((grant): UploadTicket => ({
              reservationId: reserved.reservationId,
              attachmentId: reserved.attachmentId,
              grant,
              expiresAt: grantExpiresAt,
            })),
            // a ticket whose credential never existed holds quota for nothing,
            // and no object can ever appear under its key
            Effect.tapError(() =>
              transaction(failReservation({ id: reserved.reservationId, now })).pipe(
                Effect.catchCause((cause) =>
                  Effect.logError('could not release a reservation whose grant failed', cause),
                ),
              ),
            ),
          )
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.prepareUpload'),
        measured('prepare_upload'),
      )

    const completeUpload = (input: {
      tenantId: string
      ownerUserId: string
      reservationId: string
    }) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const reservation = yield* reservationOf({
          tenantId: input.tenantId,
          ownerUserId: input.ownerUserId,
          id: input.reservationId,
        })
        if (reservation === null) return yield* Effect.fail(new ReservationNotFound())
        if (reservation.status === 'completed') {
          const existing = yield* attachmentOf({
            tenantId: input.tenantId,
            id: reservation.attachmentId,
          })
          // the ticket says the attachment was written; if it is gone, a
          // sweeper removed it, and the truthful answer is that this upload
          // no longer exists rather than a row invented to match the ticket
          if (existing === null) return yield* Effect.fail(new ReservationNotFound())
          return metaOf(existing)
        }
        if (reservation.status === 'expired') {
          return yield* Effect.fail(new ReservationInvalid({ reason: 'expired' }))
        }
        if (reservation.status === 'failed') {
          return yield* Effect.fail(new ReservationInvalid({ reason: 'failed' }))
        }
        // any claim, of any age: see completeReservation for why an expired
        // lease is not the same as a finished sweeper
        if (reservation.cleanupClaimedAt !== null) {
          return yield* Effect.fail(new ReservationInvalid({ reason: 'being-cleaned-up' }))
        }

        const backend = yield* backends.resolve(reservation.backend)
        // the only source of truth in the whole flow
        const stat = yield* backend.stat(reservation.storageKey)
        if (stat === null) {
          // the ticket survives: the ordinary cause is a client that reported
          // success early, and it may upload again until the grant expires
          return yield* Effect.fail(new ReservationInvalid({ reason: 'not-uploaded' }))
        }
        if (stat.size > reservation.reservedBytes) {
          // The ticket stays issued on purpose. Marking it failed here would
          // hand the owner their quota back while the oversized object is
          // still in the store, and nothing would ever come for it: the sweep
          // looks for issued tickets. Left as it is, the ordinary abandoned
          // sweep deletes the object after the grace period and releases the
          // quota then - after the bytes are actually gone.
          yield* Effect.logWarning(
            `upload ${reservation.id} arrived at ${stat.size} bytes against a reservation of ${reservation.reservedBytes}; leaving it to the sweep`,
          )
          return yield* Effect.fail(new ReservationInvalid({ reason: 'oversized' }))
        }

        const written = yield* transaction(
          Effect.gen(function* () {
            const taken = yield* completeReservation({ id: reservation.id, now })
            if (!taken) return null
            yield* insertAttachment({
              id: reservation.attachmentId,
              tenantId: reservation.tenantId,
              ownerUserId: reservation.ownerUserId,
              backend: reservation.backend,
              filename: reservation.filename,
              declaredMime: reservation.declaredMime,
              size: stat.size,
              integrityAlgorithm: stat.integrityAlgorithm,
              integrityValue: stat.integrityValue,
              etag: stat.etag ?? null,
              storageKey: reservation.storageKey,
              // the revision the checks above were about, and so the only
              // one this attachment will ever read back
              storageVersion: stat.revision ?? null,
              made: reservation.made,
              personal: reservation.personal,
              now,
            })
            return yield* attachmentOf({
              tenantId: reservation.tenantId,
              id: reservation.attachmentId,
            })
          }),
        )
        if (written !== null) return metaOf(written)

        // somebody else took the ticket between the read and the update, or a
        // sweeper claimed it; either way the answer is whatever is true now
        const settled = yield* attachmentOf({
          tenantId: input.tenantId,
          id: reservation.attachmentId,
        })
        if (settled !== null) return metaOf(settled)
        return yield* Effect.fail(new ReservationInvalid({ reason: 'being-cleaned-up' }))
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.completeUpload'),
        measured('complete_upload'),
      )

    const keep = (input: KeepInput) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const backend = yield* backends.forWrite
        const grantExpiresAt = now + limits.uploadGrantTtlMinutes * 60 * 1000
        // a ticket like an upload's: an object that was written while the
        // process went away is found by it and swept
        const ticket = yield* transaction(
          Effect.gen(function* () {
            const attachmentId = yield* nextAttachmentId
            const key = objectKeyOf(input.tenantId, attachmentId)
            const reservationId = yield* insertReservation({
              tenantId: input.tenantId,
              ownerUserId: input.ownerUserId,
              attachmentId,
              backend: backend.code,
              storageKey: key,
              filename: input.filename,
              declaredMime: input.mime,
              reservedBytes: BigInt(input.bytes.byteLength),
              made: true,
              grantExpiresAt,
              cleanupAfter: grantExpiresAt + limits.uploadCleanupGraceMinutes * 60 * 1000,
              now,
            })
            return { reservationId, key }
          }),
        )
        yield* backend.write({ ...ticket, mime: input.mime, bytes: input.bytes })
        return yield* completeUpload({
          tenantId: input.tenantId,
          ownerUserId: input.ownerUserId,
          reservationId: ticket.reservationId,
        }).pipe(
          // nobody else knows of the ticket, and its object is there
          Effect.catchTags({
            STORAGE_RESERVATION_NOT_FOUND: (error) => Effect.die(error),
            STORAGE_RESERVATION_INVALID: (error) => Effect.die(error),
          }),
        )
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.keep'),
        measured('keep'),
      )

    const metadata = (input: { tenantId: string; attachmentId: string }) =>
      attachmentOf({ tenantId: input.tenantId, id: input.attachmentId }).pipe(
        Effect.flatMap((row) =>
          row === null ? Effect.fail(new AttachmentNotFound()) : Effect.succeed(metaOf(row)),
        ),
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.metadata'),
        measured('metadata'),
      )

    const metadataMany = (input: { tenantId: string; attachmentIds: readonly string[] }) =>
      attachmentsOf({ tenantId: input.tenantId, ids: input.attachmentIds }).pipe(
        Effect.map((rows) => rows.map(metaOf)),
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.metadataMany'),
        measured('metadata'),
      )

    const alike = (input: { tenantId: string; attachmentIds: readonly string[] }) =>
      attachmentsAlike({ tenantId: input.tenantId, ids: input.attachmentIds }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.alike'),
        measured('metadata'),
      )

    const bind = (input: { tenantId: string; attachmentId: string; ownerUserId: string }) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const bound = yield* bindAttachment({
          tenantId: input.tenantId,
          id: input.attachmentId,
          ownerUserId: input.ownerUserId,
          now,
        })
        const row = yield* attachmentOf({ tenantId: input.tenantId, id: input.attachmentId })
        if (row === null) return yield* Effect.fail(new AttachmentNotFound())
        // Ownership first, before the idempotent answer. Asked in the other
        // order, "it is already bound" comes back as success to anybody at
        // all - which is harmless while nothing consults this, and a hole the
        // moment a caller treats a successful bind as proof the file was
        // theirs to use.
        if (row.ownerUserId !== input.ownerUserId) {
          return yield* Effect.fail(new AttachmentInvalid({ reason: 'not-owner' }))
        }
        if (bound) return metaOf(row)
        // it did not move, so say which of the three reasons it was
        if (row.status === 'bound') return metaOf(row)
        if (row.status === 'retired') {
          return yield* Effect.fail(new AttachmentInvalid({ reason: 'retired' }))
        }
        return yield* Effect.fail(new AttachmentInvalid({ reason: 'being-cleaned-up' }))
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.bind'),
        measured('bind'),
      )

    const open = <E, R>(
      input: { tenantId: string; attachmentId: string },
      authorize: (meta: AttachmentMeta) => Effect.Effect<void, E, R>,
    ) =>
      Effect.gen(function* () {
        const row = yield* attachmentOf({ tenantId: input.tenantId, id: input.attachmentId })
        if (row === null) return yield* Effect.fail(new AttachmentNotFound())
        const meta = metaOf(row)
        yield* authorize(meta).pipe(Effect.mapError(authorizationFailure))
        // the backend that wrote it, not the one this deployment writes to
        const backend = yield* backends.resolve(row.backend)
        const target = yield* backend.open(
          { key: row.storageKey, revision: row.storageVersion },
          {
            filename: row.filename,
            size: meta.size,
            // never the uploader's word for it: a backend that signs its own
            // url puts this straight on the response, where it is the one
            // thing `nosniff` holds the browser to
            mime: servedTypeOf(row.declaredMime),
          },
        )
        return { meta, target }
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.open'),
        measured('open'),
        Effect.mapError((error) => (error instanceof AuthorizationRefused ? error.error : error)),
      )

    const read = <E, R>(
      input: { tenantId: string; attachmentId: string },
      authorize: (meta: AttachmentMeta) => Effect.Effect<void, E, R>,
    ) =>
      Effect.gen(function* () {
        const row = yield* attachmentOf({ tenantId: input.tenantId, id: input.attachmentId })
        if (row === null) return yield* Effect.fail(new AttachmentNotFound())
        const meta = metaOf(row)
        yield* authorize(meta).pipe(Effect.mapError(authorizationFailure))
        const backend = yield* backends.resolve(row.backend)
        const body = yield* backend.read({ key: row.storageKey, revision: row.storageVersion })
        return { meta, body }
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.read'),
        measured('read'),
        Effect.mapError((error) => (error instanceof AuthorizationRefused ? error.error : error)),
      )

    const retire = (input: { tenantId: string; attachmentId: string }) =>
      Effect.gen(function* () {
        const moved = yield* retireAttachment({
          tenantId: input.tenantId,
          id: input.attachmentId,
        })
        if (moved) return
        const row = yield* attachmentOf({ tenantId: input.tenantId, id: input.attachmentId })
        if (row === null) return yield* Effect.fail(new AttachmentNotFound())
        // already retired is the outcome that was asked for
        if (row.status === 'retired') return
        // a staged attachment has no history to take out of circulation; what
        // it has is a sweep waiting for it
        return yield* Effect.fail(new AttachmentInvalid({ reason: 'not-bound' }))
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.retire'),
        measured('retire'),
      )

    const personalSpace = ({ tenantId, ownerUserId }: PersonalOwner) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const allowed = yield* personalAllowance({ tenantId, userId: ownerUserId }, limits)
        const { personal } = yield* usageOf({
          tenantId,
          ownerUserId,
          rateWindowFrom: now,
          personalFrom: countsFrom(allowed.period, now),
        })
        return {
          used: personal.bytes,
          room: allowed.room,
          uploaded: personal.uploaded,
          uploads: allowed.uploads,
          days: daysOf(allowed.period),
          file: limits.maxFileBytes,
        }
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.personalSpace'),
        measured('personal'),
      )

    const filesOf = (owner: PersonalOwner, { search = '', order, page, pageSize }: PersonalAsked) =>
      Effect.gen(function* () {
        const words = search.trim()
        const read = (offset: number) =>
          personalFiles({
            ...owner,
            search: words === '' ? '' : likeContains(words),
            order,
            offset,
            limit: pageSize,
          })
        const first = yield* read((page - 1) * pageSize)
        const window = pageWindow(page, pageSize, first.total)
        // past the last page is the last page
        const found = window.page === page ? first : yield* read(window.offset)
        return { files: found.files, total: found.total, page: window.page }
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.personalFiles'),
        measured('personal'),
      )

    const handIn = ({ attachmentId, ...owner }: PersonalOwner & { attachmentId: string }) =>
      Effect.gen(function* () {
        const row = yield* attachmentOf({ tenantId: owner.tenantId, id: attachmentId })
        // somebody else's is no more there than one that was taken away
        if (row === null || row.ownerUserId !== owner.ownerUserId || !row.personal)
          return yield* Effect.fail(new AttachmentNotFound())
        // one nothing uses yet can be swept from under this
        if (row.status !== 'bound') return yield* Effect.fail(new AttachmentNotFound())
        const now = yield* Clock.currentTimeMillis
        yield* admitHandedIn({ ...owner, bytes: row.size, now }, limits)
        const id = yield* nextAttachmentId
        yield* insertAttachment({ ...row, id, made: false, personal: false, now })
        return yield* bind({ ...owner, attachmentId: id }).pipe(
          // written a moment ago, in this very transaction
          Effect.catchTag('STORAGE_ATTACHMENT_INVALID', (error) => Effect.die(error)),
        )
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.handIn'),
        measured('hand_in'),
      )

    const release = (owner: PersonalOwner, ids: readonly string[]) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const gone = yield* releaseAttachments({ ...owner, ids, now })
        return { files: gone.length, bytes: gone.reduce((sum, { size }) => sum + size, 0n) }
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.release'),
        measured('release'),
      )

    const receiveUpload = (input: { reservationId: string; body: AsyncIterable<Uint8Array> }) =>
      Effect.gen(function* () {
        const reservation = yield* reservationById(input.reservationId)
        if (reservation === null) return yield* Effect.fail(new ReservationNotFound())
        const now = yield* Clock.currentTimeMillis
        if (reservation.status !== 'issued') {
          return yield* Effect.fail(new ReservationInvalid({ reason: 'failed' }))
        }
        if (reservation.grantExpiresAt <= now) {
          return yield* Effect.fail(new ReservationInvalid({ reason: 'expired' }))
        }
        const backend = yield* backends.resolve(reservation.backend)
        if (backend.receive === undefined) {
          // a store with its own door never lands here; a grant naming this
          // deployment's disk always resolves a backend that can receive
          return yield* Effect.fail(new ReservationInvalid({ reason: 'failed' }))
        }
        yield* backend.receive({
          reservationId: reservation.id,
          key: reservation.storageKey,
          maxBytes: reservation.reservedBytes,
          body: input.body,
        })
      }).pipe(
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        Effect.withSpan('Storage.receiveUpload'),
        measured('receive_upload'),
      )

    return Storage.of({
      prepareUpload: (input) => withDb(prepareUpload(input)),
      completeUpload: (input) => withDb(completeUpload(input)),
      keep: (input) => withDb(keep(input)),
      metadata: (input) => withDb(metadata(input)),
      metadataMany: (input) => withDb(metadataMany(input)),
      alike: (input) => withDb(alike(input)),
      bind: (input) => withDb(bind(input)),
      open: (input, authorize) => withDb(open(input, authorize)),
      read: (input, authorize) => withDb(read(input, authorize)),
      receiveUpload: (input) => withDb(receiveUpload(input)),
      retire: (input) => withDb(retire(input)).pipe(Effect.asVoid),
      personalSpace: (owner) => withDb(personalSpace(owner)),
      personalFiles: (owner, asked) => withDb(filesOf(owner, asked)),
      release: (owner, ids) => withDb(release(owner, ids)),
      handIn: (input) => withDb(handIn(input)),
    })
  })

export const serviceLayer: Layer.Layer<Storage, never, Orm | StorageConfig | StorageBackends> =
  Layer.effect(Storage, make())
