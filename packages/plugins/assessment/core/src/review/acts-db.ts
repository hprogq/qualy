import { type InferResult, type SelectQueryBuilder, sql } from 'kysely'
import { db, epoch, instant, isoUtc, msOrNull } from '../db/sql.ts'
import type { AskState, ReviewAct } from './act-kinds.ts'
import { heldThroughOpenAsk, mayActOn, OPEN_REVIEW_STATES, roundActor } from './reviewers-db.ts'
import { bareRoundsOf, found, type Query, roundsOf } from './rounds-db.ts'

// What reviewers did with the claims of a round, act by act: a judgment said
// on a round, a ballot cast in a sitting, an ask for more. Withdrawing an ask
// is told by what became of the ask, not as an act of its own.

/** where a row stands in the order: its instant exactly as stored, then its source and its id */
export type ActKey = readonly [at: string, source: string, id: string]

export interface ActRow {
  readonly id: string
  readonly act: ReviewAct
  readonly at: string
  readonly key: ActKey
  readonly instanceId: string
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitName: string | null
  readonly reason: string | null
  readonly comment: string | null
  /** a passing judgment that determined something else than was put to it, and why */
  readonly adjusted: string | null
  /** how the round stands now: null while it is still under way */
  readonly outcome: string | null
  /** whether this is the judgment the round ended with */
  readonly settled: boolean
  /** whether what the claim is determined as today is what this judgment settled */
  readonly stands: boolean
  readonly route: 'normal' | 'escalation'
  readonly ask: { readonly state: AskState; readonly dueAt: number | null } | null
  /** whether whoever is reading may open the round from here */
  readonly opens: boolean
  readonly payload: unknown
  readonly formConfig: unknown
  readonly displayConfig: unknown
}

export interface ActFilter {
  readonly tenantId: string
  readonly batchId: string
  /** whose acts, and who is reading them */
  readonly userId: string
  readonly act?: ReviewAct | undefined
  readonly itemId?: string | undefined
  /** from this instant on */
  readonly since?: number | undefined
  readonly search: string
}

/** the words of a judgment, and which way each goes */
const SAID = {
  pass: ['approved', 'opinion-approved'],
  refuse: ['rejected', 'opinion-rejected'],
  raise: ['escalated'],
} as const

/** the acts of one reviewer in a round, one line each, whichever table keeps them */
const actsOf = (k: Query, input: ActFilter) => {
  const { tenantId, batchId, userId } = input
  // The rounds of other people's claims: nobody judges their own. What a claim
  // says and whose it is are joined only to be searched in: every branch reads
  // these rounds, and postgres plans each table of each of them.
  const rounds = () =>
    (input.search === ''
      ? bareRoundsOf(k)
      : bareRoundsOf(k).where((eb) =>
          eb(
            'ri.id',
            'in',
            roundsOf(k)
              .select('ri.id')
              .where('ri.tenantId', '=', tenantId)
              .where('e.batchId', '=', batchId)
              .where((of) => found(of, input.search)),
          ),
        )
    )
      .where('ri.tenantId', '=', tenantId)
      .where('e.batchId', '=', batchId)
      .where('bp.userId', '<>', userId)
      .$if(input.itemId !== undefined, (query) => query.where('e.itemId', '=', input.itemId ?? ''))
  const word = (text: string) => sql<string>`${text}::text`
  const never = sql<boolean>`false`
  const noWord = sql<string | null>`null::text`
  const noTime = sql<Date | null>`null::timestamptz`

  const said = rounds()
    .innerJoin('ReviewEvent as re', (join) =>
      join.onRef('re.tenantId', '=', 'ri.tenantId').onRef('re.reviewInstanceId', '=', 'ri.id'),
    )
    .select((eb) => [
      're.id as id',
      word('said').as('source'),
      eb
        .case()
        .when('re.kind', 'in', [...SAID.pass])
        .then(word('pass'))
        .when('re.kind', 'in', [...SAID.refuse])
        .then(word('refuse'))
        .else(word('raise'))
        .end()
        .as('act'),
      'ri.id as roundId',
      eb.ref('re.createdAt').$castTo<Date>().as('at'),
      're.reason as reason',
      're.comment as comment',
      're.recognitionReason as adjusted',
      noWord.as('ask'),
      noTime.as('until'),
      // every step of the ordinary way says it with the same word: the round
      // ended with the last of them
      eb
        .and([
          eb('ri.outcome', '=', eb.ref('re.kind').$castTo<string>()),
          eb.not(
            eb.exists(
              eb
                .selectFrom('ReviewEvent as later')
                .select('later.id')
                .whereRef('later.tenantId', '=', 're.tenantId')
                .whereRef('later.reviewInstanceId', '=', 're.reviewInstanceId')
                .whereRef('later.kind', '=', 're.kind')
                .whereRef('later.createdAt', '>', 're.createdAt'),
            ),
          ),
        ])
        .$castTo<boolean>()
        .as('settled'),
    ])
    .where('re.actorId', '=', userId)
    .where('re.kind', 'in', [...SAID.pass, ...SAID.refuse, ...SAID.raise])
  const voted = rounds()
    .innerJoin('ReviewPanel as pnl', (join) =>
      join.onRef('pnl.tenantId', '=', 'ri.tenantId').onRef('pnl.reviewInstanceId', '=', 'ri.id'),
    )
    .innerJoin('ReviewVote as v', (join) =>
      join.onRef('v.tenantId', '=', 'pnl.tenantId').onRef('v.panelId', '=', 'pnl.id'),
    )
    .select((eb) => [
      'v.id as id',
      word('voted').as('source'),
      eb.case('v.decision').when('approve').then(word('pass')).else(word('refuse')).end().as('act'),
      'ri.id as roundId',
      eb.ref('v.createdAt').$castTo<Date>().as('at'),
      'v.reason as reason',
      'v.comment as comment',
      noWord.as('adjusted'),
      noWord.as('ask'),
      noTime.as('until'),
      // a sitting is one of the steps on the way, and never the last (policy.ts)
      never.as('settled'),
    ])
    .where('v.voterUserId', '=', userId)
  const asked = rounds()
    .innerJoin('ReviewSupplementRequest as sr', (join) =>
      join.onRef('sr.tenantId', '=', 'ri.tenantId').onRef('sr.reviewInstanceId', '=', 'ri.id'),
    )
    .select((eb) => [
      'sr.id as id',
      word('asked').as('source'),
      word('ask').as('act'),
      'ri.id as roundId',
      eb.ref('sr.createdAt').$castTo<Date>().as('at'),
      noWord.as('reason'),
      eb.ref('sr.instructions').$castTo<string | null>().as('comment'),
      noWord.as('adjusted'),
      eb.ref('sr.status').$castTo<string | null>().as('ask'),
      eb.ref('sr.dueAt').$castTo<Date | null>().as('until'),
      never.as('settled'),
    ])
    .where('sr.requestedBy', '=', userId)

  // One line type for every branch, read off the first rather than restated;
  // the constraint holds each branch's columns to it, whatever it joins.
  type Line = InferResult<typeof said>[number]
  type AnyLine = SelectQueryBuilder<any, any, Line>
  const asLine = <B extends AnyLine>(branch: B): AnyLine => branch
  return k
    .selectFrom(asLine(said).unionAll(asLine(voted)).unionAll(asLine(asked)).as('done'))
    .selectAll()
    .$if(input.act !== undefined, (query) => query.where('done.act', '=', input.act ?? ''))
    .$if(input.since !== undefined, (query) =>
      query.where('done.at', '>=', instant(input.since ?? 0)),
    )
}

/**
 * The latest of these acts, from a place in the list on.
 *
 * The page is taken first and only then told more of: what a reviewer did in
 * a round and the round itself are both long, and joined as wholes they are
 * held against each other line by line wherever postgres takes either for a
 * short one (five seconds for 361 acts in a round of 511, 2026-12-26).
 */
export const actRows = (
  input: ActFilter & { readonly after?: ActKey | undefined; readonly limit: number },
) =>
  db.query(async (k) => {
    const rows = await k
      .with('acts', (of) => actsOf(of as unknown as Query, input))
      .with(
        (cte) => cte('page').materialized(),
        (of) =>
          of
            .selectFrom('acts')
            .selectAll()
            .$if(input.after !== undefined, (query) =>
              query.where((eb) => {
                const [at, source, id] = input.after ?? ['', '', '']
                return sql<boolean>`${eb.refTuple('acts.at', 'acts.source', 'acts.id')} < (
                  ${at}::timestamptz, ${source}::text, ${id}::uuid)`
              }),
            )
            .orderBy('acts.at', 'desc')
            .orderBy('acts.source', 'desc')
            .orderBy('acts.id', 'desc')
            .limit(input.limit),
      )
      .selectFrom('page')
      .innerJoinLateral(
        (eb) =>
          roundsOf(eb as unknown as Query)
            .select((of) => [
              'ri.state as state',
              'ri.outcome as outcome',
              'ri.currentRoute as route',
              'e.id as claimId',
              'e.itemId as questionId',
              'i.title as itemTitle',
              'su.displayName as participantName',
              'su.businessNo as businessNumber',
              'un.name as unitName',
              'er.payload as payload',
              'ir.formConfig as formConfig',
              'ir.displayConfig as displayConfig',
              of
                .exists(
                  of
                    .selectFrom('EntryRecognition as rec')
                    .select('rec.id')
                    .whereRef('rec.tenantId', '=', 'e.tenantId')
                    .whereRef('rec.id', '=', 'e.currentRecognitionId')
                    .whereRef('rec.reviewInstanceId', '=', 'ri.id'),
                )
                .as('determines'),
              // the way back in, decided here rather than guessed by the
              // browser: a round is a reviewer's to open only while it is under
              // way and the read rule admits them
              of
                .and([
                  of('ri.state', 'in', [...OPEN_REVIEW_STATES]),
                  heldThroughOpenAsk({
                    tenantId: of.ref('ri.tenantId'),
                    instanceId: of.ref('ri.id'),
                    state: of.ref('ri.state'),
                    userId: of.val(input.userId),
                  }),
                  mayActOn(roundActor(of, input.tenantId, input.userId)),
                ])
                .as('opens'),
            ])
            .where('ri.tenantId', '=', input.tenantId)
            .where('ri.id', '=', sql<string>`page."roundId"`)
            // one round by its key for every line, whatever postgres thinks of
            // the tables: without a bound it may read the tenant's rounds instead
            .limit(1)
            .as('of'),
        (join) => join.onTrue(),
      )
      .selectAll()
      .select((eb) => [
        isoUtc(eb.ref('page.at')).as('atIso'),
        eb.cast<string>('page.at', 'text').as('exactAt'),
        epoch('page.until').as('dueMs'),
      ])
      .orderBy('page.at', 'desc')
      .orderBy('page.source', 'desc')
      .orderBy('page.id', 'desc')
      .execute()
    return rows.map((row): ActRow => ({
      id: row.id,
      act: row.act as ReviewAct,
      at: row.atIso,
      key: [row.exactAt, row.source, row.id],
      instanceId: row.roundId,
      entryId: row.claimId,
      itemId: row.questionId,
      itemTitle: row.itemTitle,
      participantName: row.participantName,
      businessNo: row.businessNumber,
      unitName: row.unitName,
      reason: row.reason,
      comment: row.comment,
      adjusted: row.adjusted,
      outcome: row.outcome,
      settled: row.settled === true,
      stands: row.settled === true && row.determines === true,
      route: row.route as ActRow['route'],
      ask: row.ask === null ? null : { state: row.ask as AskState, dueAt: msOrNull(row.dueMs) },
      opens: row.opens === true,
      payload: row.payload,
      formConfig: row.formConfig,
      displayConfig: row.displayConfig,
    }))
  })

/** how many of each act there were on these days of the batch's own calendar */
export interface DayOfActs {
  readonly day: string
  readonly counts: Readonly<Partial<Record<ReviewAct, number>>>
}

/** what each of the days a page shows came to, over all of its acts and not only the page's */
export const actsByDay = (
  input: ActFilter & {
    readonly timezone: string
    /** the first and the last instant the page shows */
    readonly from: number
    readonly to: number
  },
) =>
  db.query(async (k) => {
    const clock = (at: ReturnType<typeof instant>) =>
      sql<string>`(${at} at time zone ${input.timezone})::date`
    const rows = await k
      .with('acts', (of) => actsOf(of as unknown as Query, input))
      .selectFrom((eb) =>
        eb
          .selectFrom('acts')
          .select([
            'act',
            sql<string>`to_char(acts.at at time zone ${input.timezone}, 'YYYY-MM-DD')`.as('day'),
          ])
          .where(
            sql<boolean>`(acts.at at time zone ${input.timezone})::date
                between ${clock(instant(input.from))} and ${clock(instant(input.to))}`,
          )
          .as('dated'),
      )
      .select((eb) => ['day', 'act', eb.fn.countAll<string>().as('many')])
      .groupBy(['day', 'act'])
      .orderBy('day', 'desc')
      .execute()
    const days = new Map<string, Partial<Record<ReviewAct, number>>>()
    for (const row of rows) {
      const held = days.get(row.day) ?? {}
      held[row.act as ReviewAct] = Number(row.many)
      days.set(row.day, held)
    }
    return [...days].map(([day, counts]): DayOfActs => ({ day, counts }))
  })

/** the questions these acts were about, for the list to be narrowed to one of them */
export const actedItemsOf = (input: ActFilter) =>
  db.query(async (k) => {
    const rows = await actsOf(k, { ...input, act: undefined, itemId: undefined, search: '' })
      .clearSelect()
      .innerJoin('ReviewInstance as ri', 'ri.id', 'done.roundId')
      .innerJoin('Entry as e', (join) =>
        join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
      )
      .select('e.itemId as itemId')
      .distinct()
      .execute()
    return rows.map((row) => row.itemId)
  })
