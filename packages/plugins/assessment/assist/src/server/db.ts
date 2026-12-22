import { Effect } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import { entities } from '../db/entities.ts'

// Assist's view of its own tables. Instants come in as parameters, as in the
// gateway: leases, retention and their tests run on a clock the caller owns.

export const db = Db.scope([...entities] as const)

const jsonb = (value: unknown) => sql<Record<string, unknown>>`${JSON.stringify(value)}::jsonb`

export interface RunRow {
  readonly id: string
  readonly tenantId: string
  readonly purpose: string
  /** set for question drafting only */
  readonly batchId: string | null
  /** set for a formula run only: the formula, and the draft revision it read */
  readonly functionId: string | null
  readonly baseDraftRevision: number | null
  /** the exchange it goes on: the first run's id; its own id for a run that began one */
  readonly conversationId: string
  readonly status: string
  readonly llmGeneration: number
  readonly createdByUserId: string
  readonly createdAt: Date
  readonly leaseGeneration: number
  readonly attempts: number
  readonly finishedAt: Date | null
  readonly errorCode: string | null
}

const runColumns = [
  'id',
  'tenantId',
  'purpose',
  'batchId',
  'functionId',
  'baseDraftRevision',
  'conversationId',
  'status',
  'llmGeneration',
  'createdByUserId',
  'createdAt',
  'leaseGeneration',
  'attempts',
  'finishedAt',
  'errorCode',
] as const

const asRun = (row: Record<string, unknown>): RunRow => ({
  id: String(row['id']),
  tenantId: String(row['tenantId']),
  purpose: String(row['purpose']),
  batchId: row['batchId'] == null ? null : String(row['batchId']),
  functionId: row['functionId'] == null ? null : String(row['functionId']),
  baseDraftRevision: row['baseDraftRevision'] == null ? null : Number(row['baseDraftRevision']),
  conversationId: String(row['conversationId'] ?? row['id']),
  status: String(row['status']),
  llmGeneration: Number(row['llmGeneration']),
  createdByUserId: String(row['createdByUserId']),
  createdAt: new Date(row['createdAt'] as Date),
  leaseGeneration: Number(row['leaseGeneration']),
  attempts: Number(row['attempts']),
  finishedAt: row['finishedAt'] == null ? null : new Date(row['finishedAt'] as Date),
  errorCode: (row['errorCode'] as string | null) ?? null,
})

export const insertRun = (input: {
  tenantId: string
  scope:
    | { readonly batchId: string }
    | {
        readonly functionId: string
        readonly baseDraftRevision: number
        /** the exchange it goes on; absent for a run that begins one */
        readonly conversationId?: string | undefined
      }
  purpose: string
  promptVersion: string
  llmGeneration: number
  createdByUserId: string
  at: Date
}) =>
  db
    .query((k) =>
      k
        .insertInto('AssistRun')
        .values({
          tenantId: input.tenantId,
          ...('batchId' in input.scope
            ? { batchId: input.scope.batchId }
            : {
                functionId: input.scope.functionId,
                baseDraftRevision: input.scope.baseDraftRevision,
                conversationId: input.scope.conversationId ?? null,
              }),
          purpose: input.purpose,
          promptVersion: input.promptVersion,
          llmGeneration: input.llmGeneration,
          createdByUserId: input.createdByUserId,
          createdAt: input.at,
        })
        .returning(runColumns)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(asRun))

export const insertInput = (input: {
  runId: string
  tenantId: string
  kind: 'text' | 'image' | 'formula'
  text: string | null
  mediaType: string | null
  bytes: Uint8Array | null
  digest: string
  size: number
}) =>
  db.query((k) =>
    k
      .insertInto('AssistInput')
      .values({
        runId: input.runId,
        tenantId: input.tenantId,
        kind: input.kind,
        text: input.text,
        mediaType: input.mediaType,
        bytes: input.bytes === null ? null : Buffer.from(input.bytes),
        digest: input.digest,
        size: input.size,
      })
      .execute(),
  )

export const inputOf = (runId: string) =>
  db.query((k) =>
    k
      .selectFrom('AssistInput')
      .select(['kind', 'text', 'mediaType', 'bytes'])
      .where('runId', '=', runId)
      .executeTakeFirst(),
  )

/** Only formula text is needed for conversation views and follow-up context. */
export const formulaInputsOf = (tenantId: string, runIds: readonly string[]) =>
  runIds.length === 0
    ? Effect.succeed([])
    : db.query((k) =>
        k
          .selectFrom('AssistInput')
          .select(['runId', 'text'])
          .where('tenantId', '=', tenantId)
          .where('kind', '=', 'formula')
          .where('runId', 'in', runIds)
          .execute(),
      )

/** the next step of a run, numbered after the last */
export const addStep = (input: { tenantId: string; runId: string; code: string; at: Date }) =>
  db.query((k) =>
    k
      .insertInto('AssistRunStep')
      .values((eb) => ({
        tenantId: input.tenantId,
        runId: input.runId,
        code: input.code,
        at: input.at,
        seq: eb
          .selectFrom('AssistRunStep')
          .select(sql<number>`coalesce(max(seq), 0) + 1`.as('next'))
          .where('runId', '=', input.runId),
      }))
      .execute(),
  )

export const stepsOf = (runIds: readonly string[]) =>
  runIds.length === 0
    ? Effect.succeed([])
    : db.query((k) =>
        k
          .selectFrom('AssistRunStep')
          .select(['runId', 'code', 'at'])
          .where('runId', 'in', runIds)
          .orderBy('runId')
          .orderBy('seq')
          .execute(),
      )

export const runOf = (tenantId: string, runId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssistRun')
        .select(runColumns)
        .where('tenantId', '=', tenantId)
        .where('id', '=', runId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? undefined : asRun(row))))

/**
 * The runs of a batch, or of one person's formula, started under one
 * generation, newest first, after a cursor.
 */
export const runsOf = (input: {
  tenantId: string
  scope:
    | { readonly batchId: string }
    | { readonly functionId: string; readonly createdByUserId: string }
  generation: number
  after: readonly [string, string] | undefined
  limit: number
}) =>
  db
    .query((k) => {
      let query = k
        .selectFrom('AssistRun')
        .select(runColumns)
        .where('tenantId', '=', input.tenantId)
        .where('llmGeneration', '=', input.generation)
      query =
        'batchId' in input.scope
          ? query.where('batchId', '=', input.scope.batchId)
          : query
              .where('functionId', '=', input.scope.functionId)
              .where('createdByUserId', '=', input.scope.createdByUserId)
      if (input.after !== undefined) {
        const [at, id] = input.after
        query = query.where(
          sql<boolean>`(created_at, id) < (${new Date(at)}::timestamptz, ${id}::uuid)`,
        )
      }
      return query
        .orderBy('createdAt', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute()
    })
    .pipe(Effect.map((rows) => rows.map(asRun)))

/** the exchange a run is part of, in SQL: its first run's id */
const conversationOf = sql<string>`coalesce(conversation_id, id)`

/** Serialize appends on the oldest retained turn, even when the original one expired. */
export const lockConversation = (first: RunRow) =>
  db.query((k) =>
    k
      .selectFrom('AssistRun')
      .select('id')
      .where('tenantId', '=', first.tenantId)
      .where('id', '=', first.id)
      .where('createdByUserId', '=', first.createdByUserId)
      .forUpdate()
      .executeTakeFirst(),
  )

/**
 * One person's exchanges on a formula under one generation, the one most
 * lately added to first, after a cursor of when that was and which.
 */
export const conversationsOf = (input: {
  tenantId: string
  functionId: string
  createdByUserId: string
  generation: number
  after: readonly [string, string] | undefined
  limit: number
}) =>
  db
    .query((k) => {
      let query = k
        .selectFrom('AssistRun')
        .select([conversationOf.as('conversation'), sql<Date>`max(created_at)`.as('lastAt')])
        .where('tenantId', '=', input.tenantId)
        .where('functionId', '=', input.functionId)
        .where('createdByUserId', '=', input.createdByUserId)
        .where('llmGeneration', '=', input.generation)
        .groupBy(conversationOf)
      if (input.after !== undefined) {
        const [at, id] = input.after
        query = query.having(
          sql<boolean>`(max(created_at), ${conversationOf}) < (${new Date(at)}::timestamptz, ${id}::uuid)`,
        )
      }
      return query
        .orderBy(sql`max(created_at)`, 'desc')
        .orderBy(conversationOf, 'desc')
        .limit(input.limit + 1)
        .execute()
    })
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => ({
          conversation: String(row.conversation),
          lastAt: new Date(row.lastAt),
        })),
      ),
    )

/** the runs of some exchanges, oldest first; at most `limit` of the newest of each */
export const runsOfConversations = (input: {
  tenantId: string
  createdByUserId: string
  generation: number
  functionId?: string
  conversations: readonly string[]
  limit: number
}) =>
  input.conversations.length === 0
    ? Effect.succeed([] as RunRow[])
    : db
        .query((k) =>
          k
            .selectFrom((inner) => {
              let query = inner
                .selectFrom('AssistRun')
                .select([
                  ...runColumns,
                  sql<number>`row_number() over (partition by ${conversationOf} order by created_at desc, id desc)`.as(
                    'newest',
                  ),
                ])
                .where('tenantId', '=', input.tenantId)
                .where('createdByUserId', '=', input.createdByUserId)
                .where('llmGeneration', '=', input.generation)
                .where('functionId', 'is not', null)
                .where(conversationOf, 'in', input.conversations)
              if (input.functionId !== undefined)
                query = query.where('functionId', '=', input.functionId)
              return query.as('runs')
            })
            .selectAll()
            .where('newest', '<=', input.limit)
            .orderBy('createdAt')
            .orderBy('id')
            .execute(),
        )
        .pipe(Effect.map((rows) => rows.map((row) => asRun(row as Record<string, unknown>))))

/**
 * Takes the oldest run nobody holds: queued, or running under a lease that
 * ran out. The lease moves to a new generation, so whoever held it before
 * can tell, when it comes back, that the run is no longer theirs.
 */
export const claimRun = (input: {
  owner: string
  now: Date
  leaseMs: number
  maxAttempts: number
  /** the purposes this worker knows how to do; a run of any other is left alone */
  purposes: readonly string[]
}) =>
  db
    .query((k) =>
      k
        .updateTable('AssistRun')
        .set((eb) => ({
          status: 'running',
          leaseOwner: input.owner,
          leaseGeneration: eb('leaseGeneration', '+', 1),
          leaseExpiresAt: new Date(input.now.getTime() + input.leaseMs),
          attempts: eb('attempts', '+', 1),
          startedAt: sql`coalesce(started_at, ${input.now}::timestamptz)`,
        }))
        .where('id', '=', (eb) =>
          eb
            .selectFrom('AssistRun')
            .select('id')
            .where((inner) =>
              inner.or([
                inner('status', '=', 'queued'),
                inner.and([
                  inner('status', '=', 'running'),
                  inner('leaseExpiresAt', '<', input.now),
                ]),
              ]),
            )
            .where('attempts', '<', input.maxAttempts)
            .where('purpose', 'in', input.purposes)
            .orderBy('createdAt')
            .limit(1)
            .forUpdate()
            .skipLocked(),
        )
        .returning(runColumns)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? undefined : asRun(row))))

/**
 * Runs whose lease ran out once too often: given up, not retried forever,
 * and kept no longer than a run that ended under its worker.
 */
export const abandonExhausted = (input: { now: Date; maxAttempts: number; expiresAt: Date }) =>
  db.query((k) =>
    k
      .updateTable('AssistRun')
      .set({
        status: 'failed',
        errorCode: 'abandoned',
        finishedAt: input.now,
        expiresAt: input.expiresAt,
        leaseOwner: null,
        leaseExpiresAt: null,
      })
      .where('status', 'in', ['queued', 'running'])
      .where('attempts', '>=', input.maxAttempts)
      .where((eb) =>
        eb.or([eb('leaseExpiresAt', 'is', null), eb('leaseExpiresAt', '<', input.now)]),
      )
      .returning(['id'])
      .execute(),
  )

/**
 * Keeps a run's lease, if the caller still holds it: the same generation, a
 * lease not yet run out, and a run nobody ended meanwhile. Answers whether
 * it did; a worker that lost it stops.
 */
export const renewLease = (input: {
  runId: string
  leaseGeneration: number
  now: Date
  leaseMs: number
}) =>
  db
    .query((k) =>
      k
        .updateTable('AssistRun')
        .set({ leaseExpiresAt: new Date(input.now.getTime() + input.leaseMs) })
        .where('id', '=', input.runId)
        .where('status', '=', 'running')
        .where('leaseGeneration', '=', input.leaseGeneration)
        .where('leaseExpiresAt', '>', input.now)
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/**
 * Locks the run for the caller's transaction if the caller still holds it,
 * and answers whether it does: what a worker writes is written under the
 * lease it was taken under, or not at all.
 */
export const holdRun = (input: { runId: string; leaseGeneration: number; now: Date }) =>
  db
    .query((k) =>
      k
        .selectFrom('AssistRun')
        .select('id')
        .where('id', '=', input.runId)
        .where('status', '=', 'running')
        .where('leaseGeneration', '=', input.leaseGeneration)
        .where('leaseExpiresAt', '>', input.now)
        .forUpdate()
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** how many steps of this code a run has taken, across every worker that held it */
export const countSteps = (runId: string, code: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssistRunStep')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('runId', '=', runId)
        .where('code', '=', code)
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.count)))

export interface FormulaRoundRow {
  readonly id: string
  readonly runId: string
  readonly generation: number
  readonly source: string
  readonly answer: Record<string, unknown>
  readonly verdict: Record<string, unknown> | null
  readonly evaluationError: string | null
  readonly createdAt: Date
}

export const insertFormulaRound = (input: {
  tenantId: string
  runId: string
  generation: number
  source: string
  answer: unknown
  verdict: unknown
  evaluationError: string | null
  at: Date
}) =>
  db.query((k) =>
    k
      .insertInto('AssistFormulaRound')
      .values({
        tenantId: input.tenantId,
        runId: input.runId,
        generation: input.generation,
        source: input.source,
        answer: jsonb(input.answer),
        verdict: input.verdict === null ? null : jsonb(input.verdict),
        evaluationError: input.evaluationError,
        createdAt: input.at,
      })
      .execute(),
  )

/** Only the last answer shown to the author, without the source or repair attempts. */
export const formulaSummariesOf = (tenantId: string, runIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('AssistFormulaRound')
      .distinctOn('runId')
      .select(['runId', sql<string | null>`answer ->> 'summary'`.as('summary')])
      .where('tenantId', '=', tenantId)
      .where('runId', 'in', runIds)
      .orderBy('runId')
      .orderBy('generation', 'desc')
      .execute(),
  )

/** rounds in generation order within each run, or one round by its id */
export const formulaRoundsOf = (
  tenantId: string,
  by:
    | { readonly runId: string }
    | { readonly roundId: string }
    | { readonly runIds: readonly string[] },
) =>
  db
    .query((k) => {
      const query = k
        .selectFrom('AssistFormulaRound')
        .select([
          'id',
          'runId',
          'generation',
          'source',
          'answer',
          'verdict',
          'evaluationError',
          'createdAt',
        ])
        .where('tenantId', '=', tenantId)
      const selected =
        'runIds' in by
          ? query.where('runId', 'in', by.runIds)
          : 'runId' in by
            ? query.where('runId', '=', by.runId)
            : query.where('id', '=', by.roundId)
      return selected.orderBy('generation').execute()
    })
    .pipe(
      Effect.map((rows) =>
        rows.map((row): FormulaRoundRow => ({
          id: String(row.id),
          runId: String(row.runId),
          generation: Number(row.generation),
          source: row.source,
          answer: row.answer,
          verdict: row.verdict ?? null,
          evaluationError: row.evaluationError ?? null,
          createdAt: new Date(row.createdAt),
        })),
      ),
    )

/**
 * Ends a run, if the caller still holds it: the same lease generation, and
 * a lease that has not run out. Answers whether it did; a late worker's
 * outcome is not written over anybody else's.
 */
export const finishRun = (input: {
  runId: string
  leaseGeneration: number
  now: Date
  status: 'succeeded' | 'failed' | 'cancelled'
  errorCode: string | null
  expiresAt: Date
}) =>
  db
    .query((k) =>
      k
        .updateTable('AssistRun')
        .set({
          status: input.status,
          errorCode: input.errorCode,
          finishedAt: input.now,
          expiresAt: input.expiresAt,
          leaseOwner: null,
          leaseExpiresAt: null,
        })
        .where('id', '=', input.runId)
        .where('status', '=', 'running')
        .where('leaseGeneration', '=', input.leaseGeneration)
        .where('leaseExpiresAt', '>', input.now)
        .returning(['id'])
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

export const insertCandidate = (input: {
  tenantId: string
  batchId: string
  runId: string
  position: number
  at: Date
}) =>
  db
    .query((k) =>
      k
        .insertInto('AssistCandidate')
        .values({
          tenantId: input.tenantId,
          batchId: input.batchId,
          runId: input.runId,
          position: input.position,
          createdAt: input.at,
        })
        .returning(['id'])
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => String(row.id)))

export const insertRevision = (input: {
  tenantId: string
  candidateId: string
  revision: number
  proposal: unknown
  scoreGroupId: string | null
  policyItemId: string | null
  author: 'model' | 'person'
  createdByUserId: string | null
  at: Date
}) =>
  db.query((k) =>
    k
      .insertInto('AssistCandidateRevision')
      .values({
        tenantId: input.tenantId,
        candidateId: input.candidateId,
        revision: input.revision,
        proposal: jsonb(input.proposal) as never,
        scoreGroupId: input.scoreGroupId,
        policyItemId: input.policyItemId,
        author: input.author,
        createdByUserId: input.createdByUserId,
        createdAt: input.at,
      })
      .execute(),
  )

export interface CandidateRow {
  readonly id: string
  readonly runId: string
  readonly batchId: string
  readonly position: number
  readonly revision: number
  readonly proposal: unknown
  /** the pre-adoption ItemProposal (v1 or baseRevision), when the latest revision holds a confirmed-v1 summary */
  readonly baseProposal: unknown
  readonly scoreGroupId: string | null
  readonly policyItemId: string | null
  readonly author: string
  readonly adoptedItemId: string | null
  readonly adoptedItemRevisionId: string | null
  readonly adoptedBaseRevision: number | null
  readonly adoptedRevision: number | null
  readonly adoptedSubmissionDigest: string | null
  readonly adoptedCreatedMeta: Record<string, unknown> | null
  readonly adoptedAt: Date | null
}

/**
 * Locks the candidate row for the caller's transaction, scoped by tenant.
 *
 * Kept separate from `candidatesOf`: under PostgreSQL's Read Committed
 * isolation, a single `SELECT ... FOR UPDATE OF c` that also joins the
 * latest revision subquery and adoption row evaluates those joins against
 * the pre-wait snapshot, so a waiter wakes up holding the lock with stale
 * revision and adoption data. Lock first, then read in a second statement.
 */
export const lockCandidate = (tenantId: string, candidateId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('AssistCandidate')
        .select('id')
        .where('tenantId', '=', tenantId)
        .where('id', '=', candidateId)
        .forUpdate()
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => row !== undefined))

/** candidates with their latest revision and adoption, by run or by id */
export const candidatesOf = (
  tenantId: string,
  by: { readonly runId: string } | { readonly candidateId: string },
) =>
  db
    .query((k) => {
      let query = k
        .selectFrom('AssistCandidate as c')
        .innerJoin('AssistCandidateRevision as r', (join) =>
          join
            .onRef('r.candidateId', '=', 'c.id')
            // the latest revision only
            .on(
              sql<boolean>`r.revision = (select max(latest.revision) from assist_candidate_revisions latest where latest.candidate_id = c.id)`,
            ),
        )
        .leftJoin('AssistAdoption as a', 'a.candidateId', 'c.id')
        .leftJoin('AssistCandidateRevision as base_r', (join) =>
          join
            .onRef('base_r.candidateId', '=', 'c.id')
            .on(sql<boolean>`base_r.revision = coalesce(a.base_revision, 1)`),
        )
        .select([
          'c.id',
          'c.runId',
          'c.batchId',
          'c.position',
          'r.revision',
          'r.proposal',
          'base_r.proposal as baseProposal',
          'r.scoreGroupId',
          'r.policyItemId',
          'r.author',
          'a.itemId as adoptedItemId',
          'a.itemRevisionId as adoptedItemRevisionId',
          'a.baseRevision as adoptedBaseRevision',
          'a.revision as adoptedRevision',
          'a.submissionDigest as adoptedSubmissionDigest',
          'a.createdMeta as adoptedCreatedMeta',
          'a.adoptedAt',
        ])
        .where('c.tenantId', '=', tenantId)
      query =
        'runId' in by
          ? query.where('c.runId', '=', by.runId)
          : query.where('c.id', '=', by.candidateId)
      return query.orderBy('c.position').execute()
    })
    .pipe(
      Effect.map((rows) =>
        rows.map((row): CandidateRow => ({
          id: String(row.id),
          runId: String(row.runId),
          batchId: String(row.batchId),
          position: Number(row.position),
          revision: Number(row.revision),
          proposal: row.proposal,
          baseProposal: row.baseProposal ?? null,
          scoreGroupId: row.scoreGroupId ?? null,
          policyItemId: row.policyItemId ?? null,
          author: row.author,
          adoptedItemId: row.adoptedItemId ?? null,
          adoptedItemRevisionId: row.adoptedItemRevisionId ?? null,
          adoptedBaseRevision:
            row.adoptedBaseRevision == null ? null : Number(row.adoptedBaseRevision),
          adoptedRevision: row.adoptedRevision == null ? null : Number(row.adoptedRevision),
          adoptedSubmissionDigest: row.adoptedSubmissionDigest ?? null,
          adoptedCreatedMeta: row.adoptedCreatedMeta ?? null,
          adoptedAt: row.adoptedAt == null ? null : new Date(row.adoptedAt),
        })),
      ),
    )

export const adoptionByKey = (tenantId: string, key: string) =>
  db.query((k) =>
    k
      .selectFrom('AssistAdoption')
      .select(['candidateId', 'itemId'])
      .where('tenantId', '=', tenantId)
      .where('idempotencyKey', '=', key)
      .executeTakeFirst(),
  )

export const adoptionByItem = (tenantId: string, itemId: string) =>
  db.query((k) =>
    k
      .selectFrom('AssistAdoption as a')
      .innerJoin('AssistCandidate as c', 'c.id', 'a.candidateId')
      .select([
        'a.candidateId',
        'c.runId',
        'c.batchId',
        'a.baseRevision',
        'a.revision as adoptedRevision',
        'a.itemId',
        'a.itemRevisionId',
        'a.createdMeta',
        'a.adoptedAt',
      ])
      .where('a.tenantId', '=', tenantId)
      .where('a.itemId', '=', itemId)
      .executeTakeFirst(),
  )

export const candidateRevisionsOf = (tenantId: string, candidateId: string) =>
  db.query((k) =>
    k
      .selectFrom('AssistCandidateRevision')
      .select(['revision', 'proposal', 'author'])
      .where('tenantId', '=', tenantId)
      .where('candidateId', '=', candidateId)
      .orderBy('revision')
      .execute(),
  )

export const insertAdoption = (input: {
  tenantId: string
  candidateId: string
  revision: number
  baseRevision: number | null
  idempotencyKey: string
  itemId: string
  itemRevisionId: string | null
  submissionDigest: string | null
  createdMeta: Record<string, unknown> | null
  adoptedByUserId: string
  at: Date
}) =>
  db.query((k) =>
    k
      .insertInto('AssistAdoption')
      .values({
        tenantId: input.tenantId,
        candidateId: input.candidateId,
        revision: input.revision,
        baseRevision: input.baseRevision,
        idempotencyKey: input.idempotencyKey,
        itemId: input.itemId,
        itemRevisionId: input.itemRevisionId,
        submissionDigest: input.submissionDigest,
        createdMeta: input.createdMeta === null ? null : (jsonb(input.createdMeta) as never),
        adoptedByUserId: input.adoptedByUserId,
        adoptedAt: input.at,
      })
      .execute(),
  )

/** the generations unfinished or unexpired runs were started under, per tenant */
export const liveGenerations = () =>
  db.query((k) =>
    k
      .selectFrom('AssistRun')
      .select(['tenantId', 'llmGeneration'])
      .distinct()
      .where((eb) =>
        eb.or([eb('expiresAt', 'is not', null), eb('status', 'in', ['queued', 'running'])]),
      )
      .execute(),
  )

/**
 * Brings forward the retention of a generation that ended: what it produced
 * goes no later than thirty days after models were turned off, and what was
 * still queued or running under it stops.
 */
export const shortenGeneration = (input: {
  tenantId: string
  generation: number
  deadline: Date
  now: Date
}) =>
  Effect.gen(function* () {
    yield* db.query((k) =>
      k
        .updateTable('AssistRun')
        .set({
          status: 'cancelled',
          errorCode: 'tenant-disabled',
          finishedAt: input.now,
          expiresAt: input.deadline,
          leaseOwner: null,
          leaseExpiresAt: null,
        })
        .where('tenantId', '=', input.tenantId)
        .where('llmGeneration', '=', input.generation)
        .where('status', 'in', ['queued', 'running'])
        .execute(),
    )
    yield* db.query((k) =>
      k
        .updateTable('AssistRun')
        .set({
          expiresAt: input.deadline,
        })
        .where('tenantId', '=', input.tenantId)
        .where('llmGeneration', '=', input.generation)
        .where('status', 'not in', ['queued', 'running'])
        .where('expiresAt', '>', input.deadline)
        .execute(),
    )
  })

/**
 * Gives an expiry to runs that ended without one, counted from when they
 * ended: runs whose input is still kept - given up on, or cancelled when
 * models were turned off, before either set one - and every run on a
 * formula, which keeps nothing past its expiry. A question run purged and
 * kept for what was adopted from it has no input left and is not touched.
 */
export const expireUnmarked = (input: { now: Date; retentionDays: number }) =>
  db.query((k) =>
    k
      .updateTable('AssistRun')
      .set({
        expiresAt: sql`coalesce(finished_at, ${input.now}::timestamptz) + make_interval(days => ${input.retentionDays})`,
      })
      .where('status', 'not in', ['queued', 'running'])
      .where('expiresAt', 'is', null)
      .where((eb) =>
        eb.or([
          eb('functionId', 'is not', null),
          eb.exists(
            eb
              .selectFrom('AssistInput as i')
              .select(sql<number>`1`.as('one'))
              .whereRef('i.runId', '=', 'AssistRun.id'),
          ),
        ]),
      )
      .execute(),
  )

/**
 * Deletes one batch of what has expired: the input copy, the steps and the
 * formula rounds of every expired run, the question candidates nobody
 * adopted, and the run itself unless something of it became a question. A
 * run kept for its adoptions keeps the adopted candidates and loses its
 * expiry, so it is not visited again. A formula a round became lives on in
 * the formula's own draft history, so nothing of a formula run is kept.
 */
export const purgeExpired = (input: { now: Date; limit: number }) =>
  Effect.gen(function* () {
    const expired = yield* db.query((k) =>
      k
        .selectFrom('AssistRun')
        .select(['id'])
        .where('expiresAt', '<', input.now)
        .orderBy('expiresAt')
        .orderBy('id')
        .limit(input.limit)
        .execute(),
    )
    const ids = expired.map((row) => String(row.id))
    if (ids.length === 0) return 0
    yield* db.query((k) => k.deleteFrom('AssistInput').where('runId', 'in', ids).execute())
    yield* db.query((k) => k.deleteFrom('AssistRunStep').where('runId', 'in', ids).execute())
    yield* db.query((k) => k.deleteFrom('AssistFormulaRound').where('runId', 'in', ids).execute())
    // Lock candidates in deterministic id order BEFORE reading adoptions: under
    // READ COMMITTED, waiting for an in-flight adoption to release its candidate
    // lock must be followed by a separate statement that observes the committed
    // adoption row rather than deleting revisions/candidates from a stale check.
    const locked = yield* db.query((k) =>
      k
        .selectFrom('AssistCandidate')
        .select('id')
        .where('runId', 'in', ids)
        .orderBy('id')
        .forUpdate()
        .execute(),
    )
    const lockedIds = locked.map((row) => String(row.id))
    if (lockedIds.length > 0) {
      const adoptedRows = yield* db.query((k) =>
        k
          .selectFrom('AssistAdoption')
          .select('candidateId')
          .where('candidateId', 'in', lockedIds)
          .execute(),
      )
      const adoptedIds = new Set(adoptedRows.map((row) => String(row.candidateId)))
      const doomed = lockedIds.filter((id) => !adoptedIds.has(id))
      if (doomed.length > 0) {
        yield* db.query((k) =>
          k.deleteFrom('AssistCandidateRevision').where('candidateId', 'in', doomed).execute(),
        )
        yield* db.query((k) => k.deleteFrom('AssistCandidate').where('id', 'in', doomed).execute())
      }
    }
    yield* db.query((k) =>
      k
        .deleteFrom('AssistRun')
        .where('id', 'in', ids)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('AssistCandidate as c')
                .select(sql<number>`1`.as('one'))
                .whereRef('c.runId', '=', 'AssistRun.id'),
            ),
          ),
        )
        .execute(),
    )
    yield* db.query((k) =>
      k.updateTable('AssistRun').set({ expiresAt: null }).where('id', 'in', ids).execute(),
    )
    return ids.length
  })

export const retireRuns = (at: Date) =>
  db.query((k) =>
    k
      .updateTable('AssistRun')
      .set({
        status: 'cancelled',
        errorCode: 'feature-retired',
        finishedAt: at,
        leaseOwner: null,
        leaseExpiresAt: null,
      })
      .where('status', 'in', ['queued', 'running'])
      .execute(),
  )
