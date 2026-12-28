import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import type { AskError, Asking } from '../charters/asking.ts'
import { shelf } from '../charters/access.ts'
import { distinctGrams } from './grams.ts'

// Finding the clauses that answer a question, among all those somebody may
// refer to.
//
// Two ways, because each is blind where the other sees: letters find a name,
// a number and an abbreviation, and meaning finds the same thing said in
// other words. What either found is put in one order by how far up each had
// it, and where a model can be asked it reads the best of them against the
// question and says which answers. Without any model the letters do it alone.

export interface Found {
  readonly clauseId: string
  readonly editionId: string
  /** what of it was found, as it is searched */
  readonly words: string
}

/** as many from either way, and as many of both that are read against the question */
const EACH = 60
const READ = 30

interface Hit extends Found {
  readonly id: string
}

/** where to look: every clause of some editions, and some clauses by themselves */
interface Among {
  /** the ids of editions, as a query yields them */
  readonly editions: RawBuilder<unknown>
  readonly clauses?: RawBuilder<unknown> | undefined
}
const within = ({ editions, clauses }: Among) =>
  clauses === undefined
    ? sql`p.edition_id in (${editions})`
    : sql`(p.edition_id in (${editions}) or p.clause_id in (${clauses}))`

/** passages among these with letters of the question in them, the most telling first */
export const byLetters = (tenantId: string, among: Among, question: string) => {
  const grams = distinctGrams(question)
  if (grams.length === 0) return Effect.succeed<readonly Hit[]>([])
  // how telling a pair of letters is comes from how few passages have it, and
  // a short passage that has it says more of it than a long one
  return shelf.query((k) =>
    sql<Hit>`
      with asked as (select unnest(${[...grams]}::text[]) as gram),
      here as (
        select p.id, p.clause_id, p.edition_id, p.words, p.grams, cardinality(p.grams) as many
        from charter_passages p
        where p.tenant_id = ${tenantId} and ${within(among)}
      ),
      whole as (select greatest(count(*), 1)::float as n, coalesce(avg(many), 1)::float as usual from here),
      hits as (
        select h.id, a.gram, h.many from here h
        join asked a on h.grams && ${[...grams]}::text[] and a.gram = any(h.grams)
      ),
      rare as (select gram, count(*)::float as n from hits group by gram)
      select h.id, h.clause_id as "clauseId", h.edition_id as "editionId", h.words
      from here h
      join (
        select hits.id, sum(
          ln(1 + (whole.n - rare.n + 0.5) / (rare.n + 0.5))
            * 2.2 / (1 + 1.2 * (0.25 + 0.75 * hits.many / whole.usual))
        ) as worth
        from hits join rare using (gram) cross join whole
        group by hits.id
      ) scored on scored.id = h.id
      order by scored.worth desc, h.id
      limit ${EACH}
    `
      .execute(k as never)
      .then(({ rows }) => rows as readonly Hit[]),
  )
}

const asVector = (values: readonly number[]) => `[${values.join(',')}]`

/** passages that mean something near it, as one model reckons */
export const byMeaning = (
  tenantId: string,
  among: Among,
  placed: { readonly vector: readonly number[]; readonly profile: string },
) =>
  shelf.query((k) =>
    sql<Hit>`
      select p.id, p.clause_id as "clauseId", p.edition_id as "editionId", p.words
      from charter_passages p
      where p.tenant_id = ${tenantId} and ${within(among)}
        and p.vector_by = ${placed.profile} and p.vector is not null
      order by p.vector <=> ${asVector(placed.vector)}::vector
      limit ${EACH}
    `
      .execute(k as never)
      .then(({ rows }) => rows as readonly Hit[]),
  )

/** one order out of several: what each of them had far up is far up */
export const joinedOrders = <T extends { readonly id: string }>(
  orders: readonly (readonly T[])[],
): readonly T[] => {
  const worth = new Map<string, { one: T; sum: number }>()
  for (const order of orders) {
    for (const [at, one] of order.entries()) {
      const found = worth.get(one.id) ?? { one, sum: 0 }
      found.sum += 1 / (60 + at)
      worth.set(one.id, found)
    }
  }
  return [...worth.values()].toSorted((a, b) => b.sum - a.sum).map(({ one }) => one)
}

/** every clause once, by the best of its passages */
const eachClause = (hits: readonly Hit[], most: number): readonly Found[] => {
  const seen = new Set<string>()
  const found: Found[] = []
  for (const { clauseId, editionId, words } of hits) {
    if (seen.has(clauseId)) continue
    seen.add(clauseId)
    found.push({ clauseId, editionId, words })
    if (found.length === most) break
  }
  return found
}

/**
 * The clauses that answer a question, the best first. `ask` is null where no
 * model is to be asked: while somebody is still typing, for one.
 */
export const findClauses = Effect.fn('Library.find')(function* (
  input: Among & {
    readonly tenantId: string
    readonly question: string
    readonly most: number
    readonly ask: Asking | null
  },
) {
  const { tenantId, question, most, ask } = input
  const letters = yield* byLetters(tenantId, input, question)
  if (ask === null) return eachClause(letters, most)
  // whichever of the models is not to be had, the search goes on without it
  const otherwise = <A, R>(asked: Effect.Effect<A, AskError, R>, instead: A) =>
    asked.pipe(
      Effect.catchTags({
        Unasked: () => Effect.succeed(instead),
        TaskFailed: () => Effect.succeed(instead),
        TaskPostponed: () => Effect.succeed(instead),
      }),
    )
  const placed = yield* otherwise(ask.place([question]), null)
  const vector = placed?.vectors[0]
  const meaning =
    vector === undefined || placed === null
      ? []
      : yield* byMeaning(tenantId, input, { vector, profile: placed.profile })
  const joined = joinedOrders([letters, meaning]).slice(0, READ)
  if (joined.length < 2) return eachClause(joined, most)
  const ranked = yield* otherwise(
    ask.order(
      question,
      joined.map(({ words }) => words),
      joined.length,
    ),
    [],
  )
  const ordered = ranked.length === 0 ? joined : ranked.flatMap(({ index }) => joined[index] ?? [])
  return eachClause(ordered, most)
})
