import { Effect } from 'effect'
import { sql } from 'kysely'
import type { FieldColumn } from '../claims-table/columns.ts'
import { inWrittenOrder } from '../claims-table/planning.ts'
import { db, epoch, msOf, uuids } from '../db/sql.ts'
import type { Query } from '../review/rounds-db.ts'
import { claimsIn, type ClaimScope } from './claims-db.ts'
import type { FindingKind } from './finding-kinds.ts'

// The claims of a round laid beside one another: by what one of their fields
// says, by who filed them, and by the files they were handed in with.

/** one of the claims something is found in */
export interface FoundClaim {
  readonly id: string
  /** what of it was compared: the determination it stands on, or the version handed in */
  readonly fact: string
}

/** where the answers of a field are kept, version by version */
const placesOf = (fields: readonly FieldColumn[], kept: 'held' | 'judged') => {
  const places = fields.flatMap((field) => field[kept])
  return sql`select * from unnest(
    ${uuids(places.map(({ revisionId }) => revisionId))}, ${places.map(({ at }) => at)}::text[]
  ) as place (revision, at)`
}

/** the claims passed, with what each stands determined as */
const passedIn = (k: Query, scope: ClaimScope) =>
  claimsIn(k, scope)
    .innerJoin('EntryRecognition as rec', (join) =>
      join.onRef('rec.tenantId', '=', 'e.tenantId').onRef('rec.id', '=', 'e.currentRecognitionId'),
    )
    .select([
      'e.id as id',
      'e.itemId as item',
      'rec.id as fact',
      'rec.createdAt as since',
      'er.itemRevisionId as revision',
      'er.payload as payload',
      'rec.values as determined',
      'rec.itemRevisionId as determined_by',
    ])
    .where('e.status', '=', 'approved')

/** which field claims are laid together by, and which they should then agree in */
export interface Pair {
  readonly by: FieldColumn
  readonly on: FieldColumn
}

export interface NamedAlike {
  readonly itemId: string
  readonly name: string
  readonly many: number
  /** each with what it was determined as; none where all of them agree */
  readonly claims: readonly (FoundClaim & { readonly said: string })[] | null
}

/** the claims passed under each of these questions that say the same in its first field, more than one of them */
export const claimsNamedAlike = (scope: ClaimScope, pairs: readonly Pair[]) =>
  pairs.length === 0
    ? Effect.succeed<readonly NamedAlike[]>([])
    : db.query(async (k) => {
        await inWrittenOrder(k as never)
        const by = pairs.map((pair) => pair.by)
        const on = pairs.map((pair) => pair.on)
        const { rows } = await sql<{
          item: string
          name: string
          many: number
          claims: NamedAlike['claims']
        }>`
          with claims as materialized (${passedIn(k, scope)}),
          named as (${placesOf(by, 'held')}),
          filed as (${placesOf(on, 'held')}),
          judged as (${placesOf(on, 'judged')}),
          said as (
            select c.id, c.item, c.fact, c.since, nullif(btrim(c.payload ->> n.at), '') as name,
                   coalesce(nullif(btrim(c.determined ->> j.at), ''),
                            nullif(btrim(c.payload ->> f.at), '')) as said
              from claims c
              join named n on n.revision = c.revision
              left join filed f on f.revision = c.revision
              left join judged j on j.revision = c.determined_by
          )
          select item, name, count(*)::int as many,
                 case when count(distinct said) > 1 then json_agg(
                   json_build_object('id', id, 'fact', fact, 'said', said) order by since, id) end as claims
            from said
           where name is not null and said is not null
           group by item, name
          having count(*) > 1`.execute(k)
        return rows.map(({ item, ...row }): NamedAlike => ({ ...row, itemId: item }))
      })

/** a claim beside another of the same person on the same question */
export interface BesideAnother extends FoundClaim {
  readonly itemId: string
  readonly participantId: string
  /** the version of the question it was filed under */
  readonly revisionId: string
  readonly payload: unknown
}

/**
 * The claims whose owner has filed more than one on the same question, where
 * the question allows it. One refused is out of it, and so is what the office
 * recorded, which nobody filed.
 */
export const claimsBesideAnother = (scope: ClaimScope) =>
  db.query(async (k): Promise<readonly BesideAnother[]> => {
    await inWrittenOrder(k as never)
    const rows = await k
      .with('filed', () =>
        claimsIn(k, scope)
          .select((eb) => [
            'e.id as id',
            'er.id as fact',
            'e.itemId as question',
            'e.participantId as person',
            'er.itemRevisionId as version',
            'er.payload as payload',
            eb.fn
              .countAll<string>()
              .over((over) => over.partitionBy(['e.itemId', 'e.participantId']))
              .as('beside'),
          ])
          .where('i.status', '=', 'active')
          .where('e.status', '<>', 'rejected')
          .where('e.source', 'in', ['self', 'proxy'])
          .where((eb) => eb.or([eb('i.maxEntries', 'is', null), eb('i.maxEntries', '>', 1)])),
      )
      .selectFrom('filed')
      .select(['id', 'fact', 'question', 'person', 'version', 'payload'])
      .where('beside', '>', '1')
      .orderBy('id')
      .execute()
    return rows.map(({ question, person, version, ...row }) => ({
      ...row,
      itemId: question,
      participantId: person,
      revisionId: version,
    }))
  })

/** a file handed in with a claim: with the claim itself, or when asked for more */
export interface FiledFile extends FoundClaim {
  readonly itemId: string
  readonly attachmentId: string
}

/** every file handed in with a claim that still stands or may */
export const filesHandedIn = (scope: ClaimScope) =>
  db.query(async (k): Promise<readonly FiledFile[]> => {
    await inWrittenOrder(k as never)
    const standing = claimsIn(k, scope)
      .select(['e.id as id', 'er.id as fact', 'e.itemId as question'])
      .where('i.status', '=', 'active')
      .where('e.status', '<>', 'rejected')
    const rows = await k
      .with('standing', () => standing)
      .selectFrom('standing')
      .innerJoin('EntryRevisionAttachment as era', (join) =>
        join.onRef('era.revisionId', '=', 'standing.fact').on('era.tenantId', '=', scope.tenantId),
      )
      .select(['standing.id', 'standing.fact', 'standing.question', 'era.attachmentId as file'])
      .union((of) =>
        of
          .selectFrom('standing')
          .innerJoin('ReviewInstance as asked', (join) =>
            join
              .onRef('asked.entryId', '=', 'standing.id')
              .on('asked.tenantId', '=', scope.tenantId),
          )
          .innerJoin('ReviewSupplementRequest as sr', (join) =>
            join
              .onRef('sr.tenantId', '=', 'asked.tenantId')
              .onRef('sr.reviewInstanceId', '=', 'asked.id'),
          )
          .innerJoin('ReviewSupplementResponse as re', (join) =>
            join.onRef('re.tenantId', '=', 'sr.tenantId').onRef('re.requestId', '=', 'sr.id'),
          )
          .innerJoin('ReviewSupplementAttachment as rsa', (join) =>
            join.onRef('rsa.tenantId', '=', 're.tenantId').onRef('rsa.responseId', '=', 're.id'),
          )
          .select([
            'standing.id',
            'standing.fact',
            'standing.question',
            'rsa.attachmentId as file',
          ]),
      )
      .execute()
    return rows.map(({ question, file, ...row }) => ({
      ...row,
      itemId: question,
      attachmentId: file,
    }))
  })

/** the claims determined as something else than was filed, in one field or in any of a question's */
export interface Moved {
  readonly itemId: string
  /** null for a question as a whole, each claim counted once */
  readonly column: string | null
  readonly many: number
  /** the latest of them */
  readonly claimIds: readonly string[]
}

export const claimsMoved = (
  scope: ClaimScope,
  questions: readonly { readonly itemId: string; readonly fields: readonly FieldColumn[] }[],
  few: number,
) => {
  const fields = questions.flatMap(({ itemId, fields: all }) =>
    all.flatMap((field) =>
      field.judged.length === 0 || field.staff ? [] : [{ itemId, ...field }],
    ),
  )
  const places = (kept: 'held' | 'judged') => {
    const all = fields.flatMap((field) =>
      field[kept].map((one) => ({ ...one, item: field.itemId, key: field.key })),
    )
    return sql`select * from unnest(
      ${uuids(all.map(({ item }) => item))}, ${all.map(({ key }) => key)}::text[],
      ${uuids(all.map(({ revisionId }) => revisionId))}, ${all.map(({ at }) => at)}::text[]
    ) as place (item, col, revision, at)`
  }
  return fields.length === 0
    ? Effect.succeed<readonly Moved[]>([])
    : db.query(async (k) => {
        await inWrittenOrder(k as never)
        const { rows } = await sql<{
          item: string
          col: string | null
          many: number
          ids: string[]
        }>`
          with claims as materialized (${passedIn(k, scope)}),
          filed as (${places('held')}),
          judged as (${places('judged')}),
          kinds as (
            select * from unnest(
              ${uuids(fields.map(({ itemId }) => itemId))}, ${fields.map(({ key }) => key)}::text[],
              ${fields.map(({ kind }) => kind)}::text[]
            ) as one (item, col, kind)
          ),
          beside as (
            select c.id, c.item, c.since, f.col, kinds.kind,
                   nullif(btrim(c.payload ->> f.at), '') as was,
                   nullif(btrim(c.determined ->> j.at), '') as now
              from claims c
              join filed f on f.item = c.item and f.revision = c.revision
              join judged j on j.item = c.item and j.col = f.col and j.revision = c.determined_by
              join kinds on kinds.item = f.item and kinds.col = f.col
          )
          select item, col, count(distinct id)::int as many,
                 (array_agg(id order by since desc, id))[1:${few}::int] as ids
            from beside
           where case when kind = 'number' and was ~ '^-?[0-9]+([.][0-9]+)?$' and now ~ '^-?[0-9]+([.][0-9]+)?$'
                   then was::numeric <> now::numeric else was <> now end
           group by grouping sets ((item, col), (item))`.execute(k)
        return rows.map(({ item, col, many, ids }): Moved => ({
          itemId: item,
          column: col,
          many,
          claimIds: ids,
        }))
      })
}

/** what was noted as looked at, and what each of them consisted of then */
export interface CheckedRow {
  readonly kind: FindingKind
  readonly finding: string
  readonly covers: ReadonlySet<string>
  readonly checkedAt: number
  readonly byName: string | null
}

export const checkedIn = (tenantId: string, batchId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('CheckedFinding as c')
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'c.tenantId').onRef('u.id', '=', 'c.checkedBy'),
        )
        .select(['c.kind', 'c.finding', 'c.covers', 'u.displayName as byName'])
        .select([epoch('c.checked_at').as('checkedMs')])
        .where('c.tenantId', '=', tenantId)
        .where('c.batchId', '=', batchId)
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): CheckedRow => ({
          kind: row.kind as FindingKind,
          finding: row.finding,
          covers: new Set(row.covers),
          checkedAt: msOf(row.checkedMs),
          byName: row.byName,
        })),
      ),
    )

/** notes that somebody has looked at it, as it consists of these facts */
export const noteChecked = (input: {
  readonly tenantId: string
  readonly batchId: string
  readonly kind: FindingKind
  readonly finding: string
  readonly covers: readonly string[]
  readonly checkedBy: string
}) =>
  db.query((k) =>
    k
      .insertInto('CheckedFinding')
      .values({
        tenantId: input.tenantId,
        batchId: input.batchId,
        kind: input.kind,
        finding: input.finding,
        covers: uuids(input.covers),
        checkedBy: input.checkedBy,
      })
      .onConflict((conflict) =>
        conflict.columns(['tenantId', 'batchId', 'kind', 'finding']).doUpdateSet({
          covers: uuids(input.covers),
          checkedBy: input.checkedBy,
          checkedAt: sql<Date>`now()`,
        }),
      )
      .execute(),
  )

/** takes the note back, for it to be raised as before */
export const uncheck = (input: {
  readonly tenantId: string
  readonly batchId: string
  readonly kind: FindingKind
  readonly finding: string
}) =>
  db.query((k) =>
    k
      .deleteFrom('CheckedFinding')
      .where('tenantId', '=', input.tenantId)
      .where('batchId', '=', input.batchId)
      .where('kind', '=', input.kind)
      .where('finding', '=', input.finding)
      .execute(),
  )
