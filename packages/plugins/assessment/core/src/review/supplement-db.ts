import { Effect } from 'effect'
import { sql } from 'kysely'
import { db, epoch, instant, msOf, msOrNull } from '../db/sql.ts'

// Asking for more material, and what came of the asking.

/**
 * Whether this person may judge some open round of this claim right now.
 *
 * The door to the claim's whole history: reading how a filing got here is
 * part of judging it, and the one definition of "may review" answers that
 * too. Open rounds only - having judged something last term is not standing
 * to read it today.
 */
/** one asked-for piece of a supplement: text or file, nothing else */
export interface SupplementRequirement {
  key: string
  label: string
  kind: 'text' | 'file'
  required: boolean
}

/**
 * The requirements list off the jsonb - FAIL-CLOSED. An element this build
 * cannot read poisons the whole list: "I do not understand this ask" must
 * never be read as "this ask does not exist", or a newer instance's
 * requirement kind silently vanishes from an older one's completeness
 * check and the request closes as answered around it. Readers show what
 * they can; the answering write refuses outright.
 */
export const requirementsOf = (value: unknown): readonly SupplementRequirement[] | null => {
  if (!Array.isArray(value)) return null
  const readable: SupplementRequirement[] = []
  for (const one of value) {
    const record = (one ?? {}) as Record<string, unknown>
    const kind = record['kind']
    if (
      typeof record['key'] !== 'string' ||
      typeof record['label'] !== 'string' ||
      (kind !== 'text' && kind !== 'file')
    ) {
      return null
    }
    readable.push({
      key: record['key'],
      label: record['label'],
      kind,
      required: record['required'] === true,
    })
  }
  return readable
}

/**
 * What became of an ask. `superseded` is the round being ended over the
 * asker's head, `overdue` its deadline running out unanswered.
 */
export type SupplementStatus = 'open' | 'answered' | 'cancelled' | 'superseded' | 'overdue'

export interface SupplementRow {
  id: string
  requestNo: number
  status: SupplementStatus
  instructions: string
  /** what this build can read of the ask; the write path refuses the rest */
  requirements: readonly SupplementRequirement[]
  requestedBy: string
  requestedByName: string | null
  requestedAt: number
  /** until when it could be answered; null where no deadline was set */
  dueAt: number | null
  answeredAt: number | null
  cancelledAt: number | null
  response: {
    payload: unknown
    attachments: readonly { attachmentId: string; position: number }[]
    respondedAt: number
  } | null
}

/**
 * Every ask these rounds made, oldest first within each, with its answer.
 *
 * Batched over rounds because the claim's whole story asks for all of them
 * at once: a round at a time would put a query per round behind one screen.
 */
export const supplementsOfInstances = (tenantId: string, instanceIds: readonly string[]) =>
  Effect.gen(function* () {
    const byInstance = new Map<string, SupplementRow[]>()
    if (instanceIds.length === 0) return byInstance
    const requests = yield* db.query((k) =>
      k
        .selectFrom('ReviewSupplementRequest as sr')
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'sr.tenantId').onRef('u.id', '=', 'sr.requestedBy'),
        )
        .leftJoin('ReviewSupplementResponse as re', (join) =>
          join.onRef('re.tenantId', '=', 'sr.tenantId').onRef('re.requestId', '=', 'sr.id'),
        )
        .select([
          'sr.id',
          'sr.reviewInstanceId',
          'sr.requestNo',
          'sr.status',
          'sr.instructions',
          'sr.requirements',
          'sr.requestedBy',
          'u.displayName as requestedByName',
          're.id as responseId',
          're.payload as responsePayload',
        ])
        .select([
          epoch('sr.created_at').as('requestedMs'),
          epoch('sr.due_at').as('dueMs'),
          epoch('sr.answered_at').as('answeredMs'),
          epoch('sr.cancelled_at').as('cancelledMs'),
          epoch('re.created_at').as('respondedMs'),
        ])
        .where('sr.tenantId', '=', tenantId)
        .where('sr.reviewInstanceId', 'in', [...instanceIds])
        .orderBy('sr.requestNo')
        .execute(),
    )
    const responseIds = requests.flatMap((row) => (row.responseId === null ? [] : [row.responseId]))
    const cited =
      responseIds.length === 0
        ? []
        : yield* db.query((k) =>
            k
              .selectFrom('ReviewSupplementAttachment')
              .select(['responseId', 'attachmentId', 'position'])
              .where('tenantId', '=', tenantId)
              .where('responseId', 'in', responseIds)
              .orderBy('position')
              .execute(),
          )
    for (const row of requests) {
      const bucket = byInstance.get(row.reviewInstanceId) ?? []
      bucket.push({
        id: row.id,
        requestNo: row.requestNo,
        status: row.status as SupplementRow['status'],
        instructions: row.instructions,
        requirements: requirementsOf(row.requirements) ?? [],
        requestedBy: row.requestedBy,
        requestedByName: row.requestedByName,
        requestedAt: msOf(row.requestedMs),
        dueAt: msOrNull(row.dueMs),
        answeredAt: row.answeredMs == null ? null : msOf(row.answeredMs),
        cancelledAt: row.cancelledMs == null ? null : msOf(row.cancelledMs),
        response:
          row.responseId === null
            ? null
            : {
                payload: row.responsePayload,
                attachments: cited
                  .filter((one) => one.responseId === row.responseId)
                  .map((one) => ({ attachmentId: one.attachmentId, position: one.position })),
                respondedAt: msOf(row.respondedMs),
              },
      })
      byInstance.set(row.reviewInstanceId, bucket)
    }
    return byInstance
  })

/** the same for one round, which is what the workbench reads */
export const supplementsOf = (tenantId: string, instanceId: string) =>
  supplementsOfInstances(tenantId, [instanceId]).pipe(
    Effect.map((byInstance) => byInstance.get(instanceId) ?? []),
  )

/** one request with the round it belongs to, for the answer and cancel doors */
export interface SupplementRequestRow {
  id: string
  reviewInstanceId: string
  requestNo: number
  status: SupplementStatus
  instructions: string
  /** null when this build cannot read the stored contract; answering refuses */
  requirements: readonly SupplementRequirement[] | null
  requestedBy: string
  /** until when it may be answered; null where no deadline was set */
  dueAt: number | null
}

export const supplementRequestOf = (tenantId: string, requestId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewSupplementRequest')
        .select([
          'id',
          'reviewInstanceId',
          'requestNo',
          'status',
          'instructions',
          'requirements',
          'requestedBy',
        ])
        .select([epoch('due_at').as('dueMs')])
        .where('tenantId', '=', tenantId)
        .where('id', '=', requestId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row) =>
        row === undefined
          ? null
          : ({
              id: row.id,
              reviewInstanceId: row.reviewInstanceId,
              requestNo: row.requestNo,
              status: row.status as SupplementRequestRow['status'],
              instructions: row.instructions,
              requirements: requirementsOf(row.requirements),
              requestedBy: row.requestedBy,
              dueAt: msOrNull(row.dueMs),
            } satisfies SupplementRequestRow),
      ),
    )

/** who is holding the open ask on this round, if anybody is */
export const openAskRequesterOf = (tenantId: string, instanceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewSupplementRequest')
        .select('requestedBy')
        .where('tenantId', '=', tenantId)
        .where('reviewInstanceId', '=', instanceId)
        .where('status', '=', 'open')
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row?.requestedBy ?? null))

export const nextSupplementNo = (tenantId: string, instanceId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewSupplementRequest')
        .select((eb) => eb(eb.fn.coalesce(eb.fn.max('requestNo'), eb.lit(0)), '+', 1).as('next'))
        .where('tenantId', '=', tenantId)
        .where('reviewInstanceId', '=', instanceId)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.next)))

export const insertSupplementRequest = (input: {
  tenantId: string
  reviewInstanceId: string
  requestNo: number
  requestedBy: string
  instructions: string
  requirements: readonly SupplementRequirement[]
  /** until when it may be answered; null for as long as the round goes on */
  dueAt: number | null
}) =>
  db
    .query((k) =>
      sql<{ id: string }>`
        insert into review_supplement_requests
          (tenant_id, review_instance_id, request_no, requested_by, instructions, requirements,
           due_at)
        values (${input.tenantId}, ${input.reviewInstanceId}, ${input.requestNo},
                ${input.requestedBy}, ${input.instructions},
                ${sql.val(JSON.stringify(input.requirements))}::jsonb,
                ${input.dueAt === null ? null : instant(input.dueAt)})
        returning id
      `.execute(k),
    )
    .pipe(Effect.map(({ rows }) => String(rows[0]!.id)))

/**
 * The round pausing itself to ask, or picking work back up. Conditional on
 * the state it is leaving, so two reviewers pressing at once cannot both
 * succeed - the loser is told the round has moved.
 */
export const setInstanceSupplementState = (input: {
  tenantId: string
  instanceId: string
  from: 'active' | 'awaiting_supplement'
  to: 'active' | 'awaiting_supplement'
}) =>
  db
    .query((k) =>
      k
        .updateTable('ReviewInstance')
        .set({ state: input.to })
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.instanceId)
        .where('state', '=', input.from)
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** closes the ask, exactly once; the loser of a race writes nothing */
export const closeSupplementRequest = (input: {
  tenantId: string
  requestId: string
  outcome: 'answered' | 'cancelled' | 'overdue'
  cancelledBy?: string
}) =>
  db
    .query((k) =>
      k
        .updateTable('ReviewSupplementRequest')
        .set(
          input.outcome === 'answered'
            ? { status: 'answered', answeredAt: sql`now()` }
            : input.outcome === 'overdue'
              ? // when it ran out is its deadline, which it already says
                { status: 'overdue' }
              : {
                  status: 'cancelled',
                  cancelledAt: sql`now()`,
                  cancelledBy: input.cancelledBy ?? null,
                },
        )
        .where('tenantId', '=', input.tenantId)
        .where('id', '=', input.requestId)
        .where('status', '=', 'open')
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const insertSupplementResponse = (input: {
  tenantId: string
  requestId: string
  payload: unknown
  respondedBy: string
}) =>
  db
    .query((k) =>
      sql<{ id: string }>`
        insert into review_supplement_responses (tenant_id, request_id, payload, responded_by)
        values (${input.tenantId}, ${input.requestId},
                ${sql.val(JSON.stringify(input.payload))}::jsonb, ${input.respondedBy})
        returning id
      `.execute(k),
    )
    .pipe(Effect.map(({ rows }) => String(rows[0]!.id)))

export const insertSupplementAttachments = (input: {
  tenantId: string
  responseId: string
  attachmentIds: readonly string[]
}) =>
  input.attachmentIds.length === 0
    ? Effect.void
    : db.query((k) =>
        k
          .insertInto('ReviewSupplementAttachment')
          .values(
            input.attachmentIds.map(
              (attachmentId, position) =>
                ({
                  tenantId: input.tenantId,
                  responseId: input.responseId,
                  attachmentId,
                  position,
                }) as never,
            ),
          )
          .execute(),
      )

export const supplementAttachmentHistory = (tenantId: string, entryId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewSupplementAttachment as rsa')
        .innerJoin('ReviewSupplementResponse as re', (join) =>
          join.onRef('re.tenantId', '=', 'rsa.tenantId').onRef('re.id', '=', 'rsa.responseId'),
        )
        .innerJoin('ReviewSupplementRequest as sr', (join) =>
          join.onRef('sr.tenantId', '=', 're.tenantId').onRef('sr.id', '=', 're.requestId'),
        )
        .innerJoin('ReviewInstance as ri', (join) =>
          join.onRef('ri.tenantId', '=', 'sr.tenantId').onRef('ri.id', '=', 'sr.reviewInstanceId'),
        )
        .select(['rsa.attachmentId'])
        .where('rsa.tenantId', '=', tenantId)
        .where('ri.entryId', '=', entryId)
        .execute(),
    )
    .pipe(Effect.map((rows) => new Set(rows.map((row) => String(row.attachmentId)))))

/**
 * The one open ask on the round an entry is currently in, for the entry
 * screens: this is how the person who filed learns they are being asked.
 * Answerability is exactly this join - request open AND round still waiting -
 * so a round that was cancelled or re-routed under an open ask stops
 * offering it without anybody sweeping.
 */
export interface OpenSupplementRow {
  entryId: string
  requestId: string
  instanceId: string
  requestNo: number
  instructions: string
  requirements: readonly SupplementRequirement[]
  /** who asked, by name: the card says whose request this is */
  requestedByName: string | null
  requestedAt: number
  /** until when it may be answered; null where no deadline was set */
  dueAt: number | null
}

export const openSupplementsOfEntries = (tenantId: string, entryIds: readonly string[]) =>
  entryIds.length === 0
    ? Effect.succeed([] as readonly OpenSupplementRow[])
    : db
        .query((k) =>
          k
            .selectFrom('ReviewSupplementRequest as sr')
            .innerJoin('ReviewInstance as ri', (join) =>
              join
                .onRef('ri.tenantId', '=', 'sr.tenantId')
                .onRef('ri.id', '=', 'sr.reviewInstanceId'),
            )
            .leftJoin('User as u', (join) =>
              join.onRef('u.tenantId', '=', 'sr.tenantId').onRef('u.id', '=', 'sr.requestedBy'),
            )
            .select([
              'ri.entryId',
              'sr.id as requestId',
              'sr.reviewInstanceId as instanceId',
              'sr.requestNo',
              'sr.instructions',
              'sr.requirements',
              'u.displayName as requestedByName',
            ])
            .select([epoch('sr.created_at').as('requestedMs'), epoch('sr.due_at').as('dueMs')])
            .where('sr.tenantId', '=', tenantId)
            .where('sr.status', '=', 'open')
            .where('ri.state', '=', 'awaiting_supplement')
            .where('ri.entryId', 'in', [...entryIds])
            .execute(),
        )
        .pipe(
          Effect.map((rows) =>
            rows.map((row): OpenSupplementRow => ({
              entryId: row.entryId,
              requestId: row.requestId,
              instanceId: row.instanceId,
              requestNo: row.requestNo,
              instructions: row.instructions,
              requirements: requirementsOf(row.requirements) ?? [],
              requestedByName: row.requestedByName,
              requestedAt: msOf(row.requestedMs),
              dueAt: msOrNull(row.dueMs),
            })),
          ),
        )
