import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { Db } from '@qualy/plugin-database/plugin'
import { sql } from 'kysely'
import { entities } from '../db/entities.ts'

// Storage's own view of the database: its two tables and nothing else.
//
// The closure is deliberately empty of other plugins. Storage does not know
// what a tenant or a user is beyond an id somebody hands it, so there is no
// table it could usefully join against.
//
// Every instant crosses this boundary as epoch milliseconds and every
// comparison against "now" takes it as a parameter rather than calling
// `now()`. The reason is the sweeper: it is tested on a clock the suite moves,
// and a query that asked postgres what time it was would answer from a
// different clock than the code deciding what to sweep.

const closure = [...entities] as const

export const db = Db.scope(closure)

/** a timestamptz column as epoch milliseconds */
const epoch = (column: string) =>
  sql<number | null>`(extract(epoch from ${sql.ref(column)}) * 1000)::float8`

/**
 * An epoch-millisecond instant as something a query can bind.
 *
 * A Date rather than a `to_timestamp` expression: the driver sends it as a
 * timestamptz parameter, which the builder accepts for a nullable column where
 * a raw expression does not, and it round-trips to the same microsecond - which
 * matters, because a cleanup claim is released by matching the instant it was
 * taken at.
 */
const at = (ms: number) => new Date(ms)

/**
 * An instant as the row hands it over.
 *
 * The scoped kysely hydrates result columns through the entity metadata, so
 * an alias that shares a datetime property's name comes back as a Date. These
 * aliases are suffixed to avoid that, and this normalizes what survives.
 */
const msOf = (value: unknown): number | null =>
  value == null ? null : value instanceof Date ? value.getTime() : Number(value)

/** a byte count as the row hands it over: the driver's bigint is a string */
const bytesOf = (value: unknown): bigint => BigInt(String(value ?? 0))

export type ReservationStatus = 'issued' | 'completed' | 'expired' | 'failed'
export type AttachmentStatus = 'staged' | 'bound' | 'retired'

export interface ReservationRow {
  id: string
  tenantId: string
  ownerUserId: string
  attachmentId: string
  backend: string
  storageKey: string
  filename: string
  declaredMime: string
  reservedBytes: bigint
  made: boolean
  personal: boolean
  status: ReservationStatus
  grantExpiresAt: number
  cleanupAfter: number
  createdAt: number
  cleanupClaimedAt: number | null
}

export interface AttachmentRow {
  id: string
  tenantId: string
  ownerUserId: string
  backend: string
  filename: string
  declaredMime: string
  size: bigint
  integrityAlgorithm: string
  integrityValue: string
  etag: string | null
  storageKey: string
  storageVersion: string | null
  status: AttachmentStatus
  personal: boolean
  boundAt: number | null
  createdAt: number
}

const reservationColumns = [
  'id',
  'tenantId',
  'ownerUserId',
  'attachmentId',
  'backend',
  'storageKey',
  'filename',
  'declaredMime',
  'reservedBytes',
  'made',
  'personal',
  'status',
] as const

const reservationInstants = [
  epoch('grant_expires_at').as('grantExpiresMs'),
  epoch('cleanup_after').as('cleanupAfterMs'),
  epoch('created_at').as('createdMs'),
  epoch('cleanup_claimed_at').as('cleanupClaimedMs'),
]

const toReservation = (row: Record<string, unknown>): ReservationRow => ({
  id: String(row['id']),
  tenantId: String(row['tenantId']),
  ownerUserId: String(row['ownerUserId']),
  attachmentId: String(row['attachmentId']),
  backend: String(row['backend']),
  storageKey: String(row['storageKey']),
  filename: String(row['filename']),
  declaredMime: String(row['declaredMime']),
  reservedBytes: bytesOf(row['reservedBytes']),
  made: row['made'] === true,
  personal: row['personal'] === true,
  status: String(row['status']) as ReservationStatus,
  grantExpiresAt: msOf(row['grantExpiresMs']) ?? 0,
  cleanupAfter: msOf(row['cleanupAfterMs']) ?? 0,
  createdAt: msOf(row['createdMs']) ?? 0,
  cleanupClaimedAt: msOf(row['cleanupClaimedMs']),
})

const attachmentColumns = [
  'id',
  'tenantId',
  'ownerUserId',
  'backend',
  'filename',
  'declaredMime',
  'size',
  'integrityAlgorithm',
  'integrityValue',
  'etag',
  'storageKey',
  'storageVersion',
  'status',
  'personal',
] as const

const attachmentInstants = [epoch('bound_at').as('boundMs'), epoch('created_at').as('createdMs')]

const toAttachment = (row: Record<string, unknown>): AttachmentRow => ({
  id: String(row['id']),
  tenantId: String(row['tenantId']),
  ownerUserId: String(row['ownerUserId']),
  backend: String(row['backend']),
  filename: String(row['filename']),
  declaredMime: String(row['declaredMime']),
  size: bytesOf(row['size']),
  integrityAlgorithm: String(row['integrityAlgorithm']),
  integrityValue: String(row['integrityValue']),
  etag: row['etag'] == null ? null : String(row['etag']),
  storageKey: String(row['storageKey']),
  storageVersion: row['storageVersion'] == null ? null : String(row['storageVersion']),
  status: String(row['status']) as AttachmentStatus,
  personal: row['personal'] === true,
  boundAt: msOf(row['boundMs']),
  createdAt: msOf(row['createdMs']) ?? 0,
})

/**
 * A lock key derived from a name, the same way in every process.
 *
 * Postgres advisory locks are numbers, and the thing being serialized is a
 * tenant or a person. `hashtext` would do it in the database, but it is
 * unspecified across major versions - two nodes on different servers would
 * take different locks and neither would be wrong. A digest computed here is
 * the same number everywhere.
 */
export const lockKey = (namespace: string, id: string): bigint => {
  const digest = createHash('sha256').update(`${namespace}:${id}`).digest()
  return BigInt.asIntN(64, digest.readBigUInt64BE(0))
}

/**
 * Holds a lock until the transaction ends, whichever way it ends.
 *
 * Transaction-scoped on purpose: there is no unlock call to forget, and a
 * fiber interrupted between admission and insert cannot leave a tenant's
 * uploads wedged behind a lock nobody holds.
 */
export const advisoryLock = (key: bigint) =>
  db.query((k) => sql`select pg_advisory_xact_lock(${key.toString()}::bigint)`.execute(k))

export interface OwnerUsage {
  /** upload tickets asked for inside the rate window */
  readonly recentPrepares: number
  /** tickets still outstanding, which is what a key hoarder accumulates */
  readonly activeReservations: number
  readonly reservedBytes: bigint
  readonly stagedBytes: bigint
  /** everything of this owner's that exists, in any state, but for their personal space */
  readonly storedBytes: bigint
  readonly personal: {
    /** what lies in their personal space now */
    readonly bytes: bigint
    /** what was put there since, whether or not it was taken away again */
    readonly uploaded: bigint
    /** and what is on its way there */
    readonly reserved: bigint
  }
  /** the same for the whole tenant, plus what its members have reserved */
  readonly tenantCommittedBytes: bigint
}

/** everything an institution's files weigh, and the tickets still out for it */
export const committedOf = (tenantId: string) =>
  db
    .query((k) =>
      k
        .selectNoFrom((eb) => [
          eb
            .selectFrom('Attachment')
            .select((q) => q.fn.coalesce(q.fn.sum<string>('size'), q.lit(0)).as('n'))
            .where('tenantId', '=', tenantId)
            .as('files'),
          eb
            .selectFrom('UploadReservation')
            .select((q) => q.fn.coalesce(q.fn.sum<string>('reservedBytes'), q.lit(0)).as('n'))
            .where('tenantId', '=', tenantId)
            .where('status', '=', 'issued')
            .as('tickets'),
        ])
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => bytesOf(row.files) + bytesOf(row.tickets)))

/**
 * Everything admission has to weigh, in one round trip.
 *
 * Written as one statement because it is asked inside the advisory locks:
 * six queries would hold them six times as long, and they are the point at
 * which every upload in a tenant is serialized.
 */
export const usageOf = (input: {
  tenantId: string
  ownerUserId: string
  rateWindowFrom: number
  /** since when what was put into the personal space counts */
  personalFrom: number
}) =>
  db
    .query((k) =>
      k
        .selectNoFrom((eb) => {
          const reservations = () =>
            eb.selectFrom('UploadReservation as r').where('r.tenantId', '=', input.tenantId)
          const attachments = () =>
            eb.selectFrom('Attachment as a').where('a.tenantId', '=', input.tenantId)
          const ownReservations = () =>
            reservations()
              .where('r.ownerUserId', '=', input.ownerUserId)
              .where('r.made', '=', false)
          const ownAttachments = () =>
            attachments().where('a.ownerUserId', '=', input.ownerUserId).where('a.made', '=', false)
          const count = () => eb.fn.countAll<string>().as('n')
          const personal = () => ownAttachments().where('a.personal', '=', true)
          type Files = ReturnType<typeof ownAttachments>
          const weight = (files: Files) =>
            files.select((q) => q.fn.coalesce(q.fn.sum<string>('a.size'), q.lit(0)).as('n'))
          return [
            ownReservations()
              .where('r.createdAt', '>=', at(input.rateWindowFrom))
              .select(count)
              .as('recentPrepares'),
            ownReservations()
              .where('r.status', '=', 'issued')
              .select(count)
              .as('activeReservations'),
            ownReservations()
              .where('r.status', '=', 'issued')
              .select((q) => q.fn.coalesce(q.fn.sum<string>('r.reservedBytes'), q.lit(0)).as('n'))
              .as('reservedBytes'),
            ownAttachments()
              .where('a.status', '=', 'staged')
              .select((q) => q.fn.coalesce(q.fn.sum<string>('a.size'), q.lit(0)).as('n'))
              .as('stagedBytes'),
            weight(ownAttachments().where('a.personal', '=', false)).as('storedBytes'),
            weight(personal().where('a.releasedAt', 'is', null)).as('personalBytes'),
            weight(personal().where('a.createdAt', '>=', at(input.personalFrom))).as(
              'personalUploaded',
            ),
            ownReservations()
              .where('r.personal', '=', true)
              .where('r.status', '=', 'issued')
              .select((q) => q.fn.coalesce(q.fn.sum<string>('r.reservedBytes'), q.lit(0)).as('n'))
              .as('personalReserved'),
            eb(
              attachments().select((q) =>
                q.fn.coalesce(q.fn.sum<string>('a.size'), q.lit(0)).as('n'),
              ),
              '+',
              reservations()
                .where('r.status', '=', 'issued')
                .select((q) =>
                  q.fn.coalesce(q.fn.sum<string>('r.reservedBytes'), q.lit(0)).as('n'),
                ),
            ).as('tenantCommittedBytes'),
          ]
        })
        .executeTakeFirstOrThrow(),
    )
    .pipe(
      Effect.map((row) => ({
        recentPrepares: Number(row.recentPrepares),
        activeReservations: Number(row.activeReservations),
        reservedBytes: bytesOf(String(row.reservedBytes)),
        stagedBytes: bytesOf(String(row.stagedBytes)),
        storedBytes: bytesOf(String(row.storedBytes)),
        personal: {
          bytes: bytesOf(String(row.personalBytes)),
          uploaded: bytesOf(String(row.personalUploaded)),
          reserved: bytesOf(String(row.personalReserved)),
        },
        tenantCommittedBytes: bytesOf(String(row.tenantCommittedBytes)),
      })),
    )

/** the id the object key is built from, minted where every other id is */
export const nextAttachmentId = db
  .query((k) => sql<{ id: string }>`select uuidv7() as id`.execute(k))
  .pipe(Effect.map(({ rows }) => rows[0]!.id))

export const insertReservation = (input: {
  tenantId: string
  ownerUserId: string
  attachmentId: string
  backend: string
  storageKey: string
  filename: string
  declaredMime: string
  reservedBytes: bigint
  made?: boolean
  personal?: boolean
  grantExpiresAt: number
  cleanupAfter: number
  now: number
}) =>
  db
    .query((k) =>
      k
        .insertInto('UploadReservation')
        .values({
          tenantId: input.tenantId,
          ownerUserId: input.ownerUserId,
          attachmentId: input.attachmentId,
          backend: input.backend,
          storageKey: input.storageKey,
          filename: input.filename,
          declaredMime: input.declaredMime,
          reservedBytes: input.reservedBytes,
          made: input.made ?? false,
          personal: input.personal ?? false,
          status: 'issued',
          grantExpiresAt: at(input.grantExpiresAt),
          cleanupAfter: at(input.cleanupAfter),
          createdAt: at(input.now),
        })
        .returning(['id'])
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String((row as { id: unknown }).id)))

export const reservationOf = (input: { tenantId: string; ownerUserId: string; id: string }) =>
  db
    .query((k) =>
      k
        .selectFrom('UploadReservation')
        .select(reservationColumns)
        .select(reservationInstants)
        .where('id', '=', input.id)
        .where('tenantId', '=', input.tenantId)
        .where('ownerUserId', '=', input.ownerUserId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row ? toReservation(row as Record<string, unknown>) : null)))

/**
 * Takes the ticket, or does not.
 *
 * Conditional on the state it was read in, so two completes of the same upload
 * cannot both write an attachment: the loser's update matches no row and it
 * reads back what the winner wrote. The cleanup condition is here too - a
 * ticket a sweeper holds is on its way to being deleted, and turning it into
 * an attachment would race that delete.
 */
/**
 * The reservation behind a bare id, for the upload door: the id arrived as
 * the whole credential, so there is no tenant or owner to scope by yet -
 * the row itself says whose it is.
 */
/** the ticket id shape, so a stranger's guess is a miss and not a crash */
const TICKET = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const reservationById = (id: string) =>
  !TICKET.test(id)
    ? Effect.succeed(null)
    : db
        .query((k) =>
          k
            .selectFrom('UploadReservation')
            .select(reservationColumns)
            .select(reservationInstants)
            .where('id', '=', id)
            .executeTakeFirst(),
        )
        .pipe(Effect.map((row) => (row ? toReservation(row as Record<string, unknown>) : null)))

export const completeReservation = (input: { id: string; now: number }) =>
  db
    .query((k) =>
      k
        .updateTable('UploadReservation')
        .set({ status: 'completed', completedAt: at(input.now) })
        .where('id', '=', input.id)
        .where('status', '=', 'issued')
        // any claim at all, however old. A lease that has run out says another
        // sweeper may take the work over, not that the first one has stopped:
        // its delete may still be in flight, and an attachment built on an
        // object that is about to disappear is worse than asking for a retry.
        .where('cleanupClaimedAt', 'is', null)
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const failReservation = (input: { id: string; now: number }) =>
  db.query((k) =>
    k
      .updateTable('UploadReservation')
      .set({ status: 'failed', failedAt: at(input.now) })
      .where('id', '=', input.id)
      .where('status', '=', 'issued')
      .execute(),
  )

export const insertAttachment = (input: {
  id: string
  tenantId: string
  ownerUserId: string
  backend: string
  filename: string
  declaredMime: string
  size: bigint
  integrityAlgorithm: string
  integrityValue: string
  etag: string | null
  storageKey: string
  storageVersion: string | null
  made: boolean
  personal: boolean
  now: number
}) =>
  db.query((k) =>
    k
      .insertInto('Attachment')
      .values({
        id: input.id,
        tenantId: input.tenantId,
        ownerUserId: input.ownerUserId,
        backend: input.backend,
        filename: input.filename,
        declaredMime: input.declaredMime,
        size: input.size,
        integrityAlgorithm: input.integrityAlgorithm,
        integrityValue: input.integrityValue,
        etag: input.etag,
        storageKey: input.storageKey,
        storageVersion: input.storageVersion,
        made: input.made,
        personal: input.personal,
        status: 'staged',
        createdAt: at(input.now),
      })
      .execute(),
  )

export const attachmentOf = (input: { tenantId: string; id: string }) =>
  db
    .query((k) =>
      k
        .selectFrom('Attachment')
        .select(attachmentColumns)
        .select(attachmentInstants)
        .where('id', '=', input.id)
        .where('tenantId', '=', input.tenantId)
        // one its owner took away is not there, whoever asks
        .where('releasedAt', 'is', null)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row ? toAttachment(row as Record<string, unknown>) : null)))

export const attachmentsOf = (input: { tenantId: string; ids: readonly string[] }) =>
  input.ids.length === 0
    ? Effect.succeed([])
    : db
        .query((k) =>
          k
            .selectFrom('Attachment')
            .select(attachmentColumns)
            .select(attachmentInstants)
            .where('tenantId', '=', input.tenantId)
            .where('id', 'in', input.ids)
            .where('releasedAt', 'is', null)
            .execute(),
        )
        .pipe(Effect.map((rows) => rows.map((row) => toAttachment(row as Record<string, unknown>))))

/** one content that several files hold: what it is told by, and the files */
export interface SharedContent {
  readonly content: string
  readonly attachmentIds: readonly string[]
}

/** the ones among these that hold the same bytes, a group for each content more than one of them has */
export const attachmentsAlike = (input: { tenantId: string; ids: readonly string[] }) =>
  input.ids.length < 2
    ? Effect.succeed<readonly SharedContent[]>([])
    : db
        .query((k) =>
          k
            .selectFrom('Attachment')
            .select(['integrityAlgorithm', 'integrityValue', 'size'])
            .select(sql<string[]>`array_agg(id order by id)`.as('ids'))
            .where('tenantId', '=', input.tenantId)
            .where((eb) => eb('id', '=', eb.fn.any(sql<string[]>`${[...input.ids]}::uuid[]`)))
            .groupBy(['integrityAlgorithm', 'integrityValue', 'size'])
            .having((eb) => eb(eb.fn.countAll(), '>', 1))
            .execute(),
        )
        .pipe(
          Effect.map((rows): readonly SharedContent[] =>
            rows.map((row) => ({
              content: `${row.integrityAlgorithm}:${row.integrityValue}:${String(row.size)}`,
              attachmentIds: row.ids,
            })),
          ),
        )

/**
 * staged to bound, if it is still staged and nobody is sweeping it.
 *
 * The whole of "this attachment has entered immutable history" is this one
 * conditional update; the caller runs it inside the transaction that writes
 * the revision, so an attachment is bound exactly when the thing referring to
 * it exists.
 */
export const bindAttachment = (input: {
  tenantId: string
  id: string
  ownerUserId: string
  now: number
}) =>
  db
    .query((k) =>
      k
        .updateTable('Attachment')
        .set({ status: 'bound', boundAt: at(input.now) })
        .where('id', '=', input.id)
        .where('tenantId', '=', input.tenantId)
        .where('ownerUserId', '=', input.ownerUserId)
        .where('status', '=', 'staged')
        .where('releasedAt', 'is', null)
        // as above: a claimed row is on its way out, and binding it would race
        // a delete this transaction cannot see
        .where('cleanupClaimedAt', 'is', null)
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Takes an attachment out of circulation.
 *
 * Only a bound one, because retiring is a statement about history: it says
 * "this was referred to, and nothing new may refer to it again". A staged
 * attachment has no history to speak of - nothing refers to it - so retiring
 * one would mean keeping a row and its bytes forever to record that somebody
 * uploaded a file and never used it. Letting the staged sweep have it is both
 * cheaper and truer.
 */
export const retireAttachment = (input: { tenantId: string; id: string }) =>
  db
    .query((k) =>
      k
        .updateTable('Attachment')
        .set({ status: 'retired' })
        .where('id', '=', input.id)
        .where('tenantId', '=', input.tenantId)
        .where('status', '=', 'bound')
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** a file as it lies in its owner's personal space */
export interface PersonalFile {
  readonly id: string
  readonly filename: string
  readonly declaredMime: string
  readonly size: bigint
  readonly createdAt: number
}

export type PersonalOrder = 'latest' | 'largest'

/** a page of what lies in somebody's personal space; what nobody used yet is not in it */
export const personalFiles = (input: {
  tenantId: string
  ownerUserId: string
  search: string
  order: PersonalOrder
  offset: number
  limit: number
}) => {
  const own = (k: Parameters<Parameters<typeof db.query>[0]>[0]) =>
    k
      .selectFrom('Attachment')
      .where('tenantId', '=', input.tenantId)
      .where('ownerUserId', '=', input.ownerUserId)
      .where('personal', '=', true)
      .where('status', '=', 'bound')
      .where('releasedAt', 'is', null)
      .$if(input.search !== '', (q) => q.where('filename', 'ilike', input.search))
  return Effect.gen(function* () {
    const { n } = yield* db.query((k) =>
      own(k)
        .select((eb) => eb.fn.countAll<string>().as('n'))
        .executeTakeFirstOrThrow(),
    )
    const rows = yield* db.query((k) =>
      own(k)
        .select(['id', 'filename', 'declaredMime', 'size'])
        .select(epoch('created_at').as('createdMs'))
        .orderBy(input.order === 'largest' ? 'size' : 'createdAt', 'desc')
        .orderBy('id', 'desc')
        .offset(input.offset)
        .limit(input.limit)
        .execute(),
    )
    return {
      total: Number(n),
      files: rows.map((row): PersonalFile => ({
        id: row.id,
        filename: row.filename,
        declaredMime: row.declaredMime,
        size: bytesOf(row.size),
        createdAt: msOf(row.createdMs) ?? 0,
      })),
    }
  })
}

/** takes files out of their owner's personal space; the ones that were there, with what they weigh */
export const releaseAttachments = (input: {
  tenantId: string
  ownerUserId: string
  ids: readonly string[]
  now: number
}) =>
  input.ids.length === 0
    ? Effect.succeed([])
    : db
        .query((k) =>
          k
            .updateTable('Attachment')
            .set({ releasedAt: at(input.now) })
            .where('tenantId', '=', input.tenantId)
            .where('ownerUserId', '=', input.ownerUserId)
            .where('personal', '=', true)
            .where('releasedAt', 'is', null)
            .where('id', 'in', input.ids)
            .returning(['id', 'size'])
            .execute(),
        )
        .pipe(Effect.map((rows) => rows.map(({ id, size }) => ({ id, size: bytesOf(size) }))))

/** takes ownership of files that were taken out of a personal space so long ago that they go for good */
export const claimReleasedAttachments = (input: {
  now: number
  releasedBefore: number
  claimCutoff: number
  limit: number
}) =>
  db
    .query((k) =>
      sql<{ id: string; backend: string; storage_key: string }>`
        update storage_attachments set cleanup_claimed_at = ${at(input.now)}
        where id in (
          select id from storage_attachments
          where released_at < ${at(input.releasedBefore)}
            and (cleanup_claimed_at is null or cleanup_claimed_at < ${at(input.claimCutoff)})
          order by released_at
          limit ${input.limit}
          for update skip locked
        )
        returning id, backend, storage_key
      `.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row): ClaimedAttachment => ({
          id: String(row.id),
          backend: String(row.backend),
          storageKey: String(row.storage_key),
        })),
      ),
    )

/** whether another row reads the same object, which then has to stay when this one goes */
export const isObjectShared = (input: ClaimedAttachment) =>
  db
    .query((k) =>
      k
        .selectFrom('Attachment')
        .select('id')
        .where('backend', '=', input.backend)
        .where('storageKey', '=', input.storageKey)
        .where('id', '!=', input.id)
        .limit(1)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** the row of one whose object has just been deleted, or is another's as well */
export const deleteReleasedAttachment = (input: { id: string; claimedAt: number }) =>
  db
    .query((k) =>
      k
        .deleteFrom('Attachment')
        .where('id', '=', input.id)
        .where('releasedAt', 'is not', null)
        .where('cleanupClaimedAt', '=', at(input.claimedAt))
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export interface ClaimedReservation {
  readonly id: string
  readonly backend: string
  readonly storageKey: string
}

/**
 * Takes ownership of some abandoned tickets, briefly.
 *
 * `skip locked` because several nodes run this: two sweepers should divide the
 * work rather than queue behind each other. The claim is a timestamp, not a
 * state - a node that dies holding one blocks the object for a lease and no
 * longer.
 */
export const claimAbandonedReservations = (input: {
  now: number
  claimCutoff: number
  limit: number
}) =>
  db
    .query((k) =>
      sql<{ id: string; backend: string; storage_key: string }>`
        update storage_upload_reservations set cleanup_claimed_at = ${at(input.now)}
        where id in (
          select id from storage_upload_reservations
          where status = 'issued'
            and cleanup_after <= ${at(input.now)}
            and (cleanup_claimed_at is null or cleanup_claimed_at < ${at(input.claimCutoff)})
          order by cleanup_after
          limit ${input.limit}
          for update skip locked
        )
        returning id, backend, storage_key
      `.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row): ClaimedReservation => ({
          id: String(row.id),
          backend: String(row.backend),
          storageKey: String(row.storage_key),
        })),
      ),
    )

/** the object is gone; the ticket stops holding quota */
export const expireReservation = (input: { id: string; now: number }) =>
  db
    .query((k) =>
      k
        .updateTable('UploadReservation')
        .set({ status: 'expired', expiredAt: at(input.now), cleanupClaimedAt: null })
        .where('id', '=', input.id)
        .where('status', '=', 'issued')
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export interface ClaimedAttachment {
  readonly id: string
  readonly backend: string
  readonly storageKey: string
}

/**
 * Takes ownership of attachments nobody kept.
 *
 * "Nobody kept" is `staged` past its ttl, and that is a complete statement of
 * it: binding happens in the same transaction as the thing that refers to the
 * attachment, so a staged row is one no immutable record mentions. Storage
 * never has to ask another plugin whether its own row is still needed.
 */
export const claimStagedAttachments = (input: {
  now: number
  stagedBefore: number
  claimCutoff: number
  limit: number
}) =>
  db
    .query((k) =>
      sql<{ id: string; backend: string; storage_key: string }>`
        update storage_attachments set cleanup_claimed_at = ${at(input.now)}
        where id in (
          select id from storage_attachments
          where status = 'staged'
            and released_at is null
            and created_at < ${at(input.stagedBefore)}
            and (cleanup_claimed_at is null or cleanup_claimed_at < ${at(input.claimCutoff)})
          order by created_at
          limit ${input.limit}
          for update skip locked
        )
        returning id, backend, storage_key
      `.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row): ClaimedAttachment => ({
          id: String(row.id),
          backend: String(row.backend),
          storageKey: String(row.storage_key),
        })),
      ),
    )

/**
 * Removes the row whose object has just been deleted.
 *
 * Conditional on still being staged and still being ours: an attachment that
 * got bound while the delete was in flight has already lost its object, and
 * deleting the row as well would lose the only record that it ever existed.
 */
export const deleteStagedAttachment = (input: { id: string; claimedAt: number }) =>
  db
    .query((k) =>
      k
        .deleteFrom('Attachment')
        .where('id', '=', input.id)
        .where('status', '=', 'staged')
        .where('cleanupClaimedAt', '=', at(input.claimedAt))
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** what storage knows about one object key, for deciding which of the store's revisions to keep */
export interface KeyFacts {
  /** the attachment written at the key, and the revision it completed with */
  readonly attachment: { readonly storageVersion: string | null } | undefined
  /** the ticket the key was issued under, and when writes to it can no longer arrive */
  readonly reservation:
    | { readonly status: ReservationStatus; readonly cleanupAfter: number }
    | undefined
}

/**
 * The attachment and the reservation behind each of these keys in one backend.
 *
 * Both tables hold one row per backend and key at most, so each key gets at
 * most one of each.
 */
export const factsForKeys = (input: { backend: string; keys: readonly string[] }) =>
  Effect.gen(function* () {
    if (input.keys.length === 0) return new Map<string, KeyFacts>()
    const attachments = yield* db.query((k) =>
      k
        .selectFrom('Attachment')
        .select(['storageKey', 'storageVersion'])
        .where('backend', '=', input.backend)
        .where('storageKey', 'in', [...input.keys])
        .execute(),
    )
    const reservations = yield* db.query((k) =>
      k
        .selectFrom('UploadReservation')
        .select(['storageKey', 'status'])
        .select(epoch('cleanup_after').as('cleanupAfterMs'))
        .where('backend', '=', input.backend)
        .where('storageKey', 'in', [...input.keys])
        .execute(),
    )
    const facts = new Map<string, KeyFacts>()
    for (const key of input.keys) facts.set(key, { attachment: undefined, reservation: undefined })
    for (const row of attachments) {
      const known = facts.get(row.storageKey)
      if (known === undefined) continue
      facts.set(row.storageKey, {
        ...known,
        attachment: { storageVersion: row.storageVersion ?? null },
      })
    }
    for (const row of reservations) {
      const known = facts.get(row.storageKey)
      if (known === undefined) continue
      facts.set(row.storageKey, {
        ...known,
        reservation: {
          status: String(row.status) as ReservationStatus,
          cleanupAfter: msOf(row.cleanupAfterMs) ?? 0,
        },
      })
    }
    return facts
  })

/** how many attachments name each of these backends, for the ones any attachment names */
export const attachmentCountsIn = (backends: readonly string[]) =>
  backends.length === 0
    ? Effect.succeed([] as readonly { readonly backend: string; readonly attachments: number }[])
    : db
        .query((k) =>
          k
            .selectFrom('Attachment')
            .select(({ fn }) => ['backend', fn.countAll<string>().as('attachments')])
            .where('backend', 'in', [...backends])
            .groupBy('backend')
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            rows.map((row) => ({ backend: row.backend, attachments: Number(row.attachments) })),
          ),
        )

/** what a backup needs of one attachment to fetch it as it completed and check it */
export interface ExportRow {
  readonly id: string
  readonly tenantId: string
  readonly backend: string
  readonly storageKey: string
  readonly storageVersion: string | null
  readonly size: bigint
  readonly integrityAlgorithm: string
  readonly integrityValue: string
}

/**
 * One page of the attachments a backup takes, in id order - which is the
 * order they were made in - leaving out those in the stores named: a store
 * whose files a backup already archives whole needs nothing fetched.
 */
export const attachmentsToExport = (input: {
  /** of one institution, or of all of them */
  readonly tenantId: string | undefined
  readonly except: readonly string[]
  readonly after: string | undefined
  readonly limit: number
}) =>
  db
    .query((k) => {
      let query = k
        .selectFrom('Attachment')
        .select([
          'id',
          'tenantId',
          'backend',
          'storageKey',
          'storageVersion',
          'size',
          'integrityAlgorithm',
          'integrityValue',
        ])
        .orderBy('id')
        .limit(input.limit)
      if (input.tenantId !== undefined) query = query.where('tenantId', '=', input.tenantId)
      if (input.except.length > 0) query = query.where('backend', 'not in', [...input.except])
      if (input.after !== undefined) query = query.where('id', '>', input.after)
      return query.execute()
    })
    .pipe(
      Effect.map((rows) =>
        rows.map((row): ExportRow => ({
          id: row.id,
          tenantId: row.tenantId,
          backend: row.backend,
          storageKey: row.storageKey,
          storageVersion: row.storageVersion ?? null,
          size: BigInt(row.size),
          integrityAlgorithm: row.integrityAlgorithm,
          integrityValue: row.integrityValue,
        })),
      ),
    )
