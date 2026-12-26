import { Clock, Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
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
  /** whose it is */
  readonly person: string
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
      'e.participantId as person',
      'rec.id as fact',
      'rec.createdAt as since',
      'er.itemRevisionId as revision',
      'er.payload as payload',
      'rec.values as determined',
      'rec.itemRevisionId as determined_by',
    ])
    .where('e.status', '=', 'approved')

/** the fields of a question its claims are laid together by, and the ones they are compared in */
export interface Laid {
  readonly itemId: string
  readonly by: readonly FieldColumn[]
  readonly on: readonly FieldColumn[]
}

/** how far claims that say the same were determined alike in one field */
export interface Agreement {
  readonly itemId: string
  readonly column: string
  /** how many names more than one claim has, and how many of those were determined differently */
  readonly compared: number
  readonly differing: number
}

export interface NamedAlike {
  readonly itemId: string
  /** what they say alike, without what two ways of writing it differ in */
  readonly key: string
  /** the words themselves field by field, as most of them were written, and every way there is */
  readonly words: readonly string[]
  readonly spellings: readonly (readonly string[])[]
  /** each with what it was determined as */
  readonly claims: readonly (FoundClaim & { readonly said: string })[]
}

/** what stands between the parts of a name, which nobody writes */
const BETWEEN = '\u001f'

/** a number as it is, whichever way it was written: 0.5 and 0.50 are one */
const measuredAs = (said: RawBuilder<unknown>, measured: RawBuilder<unknown>) =>
  sql`case when ${measured} and ${said} ~ '^-?[0-9]+([.][0-9]+)?$'
           then trim_scale(${said}::numeric)::text else ${said} end`

/** whatever stands around words and between them */
const MARK =
  '[][[:space:]!"$%&\'()*,./:;<=>?@\\\\^_`{|}~“”‘’《》〈〉「」『』【】〔〕、。—–·・‧～…-]'
/** as far back as four figures alone are taken for a year */
const YEARS_BACK = 10

/**
 * What names of one thing differ in without meaning another: an edition, a
 * year, and the marks and spaces around them.
 *
 * Whatever a figure may number is left alone, for two rooms are two things:
 * four figures by themselves are a year only where they may be a recent one,
 * and not where they number a grade, a class or a room, or stand among other
 * figures. So is what tells two languages of one name apart, C++ and C.
 */
const besidesTheName = (thisYear: number): readonly string[] => {
  const counted = '[0-9零〇一二三四五六七八九十百]+'
  const recent = Array.from({ length: YEARS_BACK + 2 }, (_, back) => thisYear + 1 - back).join('|')
  return [
    `(第?\\s*${counted}|首)\\s*[届屆]|第\\s*${counted}\\s*[次期]`,
    '(?<![0-9])((19|20)?[0-9]{2}\\s*[-—–~至/]\\s*)?(19|20)?[0-9]{2}\\s*学年度?',
    '(?<![0-9])(19|20)[0-9]{2}\\s*年度?',
    `(?<![0-9]|[0-9]${MARK}{1,3}|[楼栋幢座号室舍寓]\\s*)(${recent})` +
      `(?![0-9]|${MARK}{1,3}[0-9]|\\s*(级|号|班(?!级)|室(?!内)))`,
    `(${MARK}|(?<![a-z0-9+#])[+#])+`,
  ]
}

/**
 * Words somebody wrote, as far as they say which thing is meant. A space
 * between figures stays: 12-305 and 123-05 are two rooms.
 */
const plainly = (said: RawBuilder<unknown>, thisYear: number) => {
  const without = (text: RawBuilder<unknown>, pattern: string, by: string) =>
    sql`regexp_replace(${text}, ${pattern}, ${by}, 'g')`
  const whole = sql`lower(normalize(${said}, NFKC))`
  const name = besidesTheName(thisYear).reduce<RawBuilder<unknown>>(
    (text, pattern) => without(text, pattern, ' '),
    whole,
  )
  return sql`coalesce(nullif(${without(name, '(?<![0-9]) | (?![0-9])', '')}, ''), ${whole})`
}

/**
 * The claims passed, each beside what it says in the fields it is laid
 * together by and what it was determined as in every field it is compared in.
 *
 * A field says what it was determined as, or what was filed where nobody
 * determined it, as it does on every list of claims. Only the field that is
 * compared is taken as it was filed, where claims are laid together by it as
 * well: what was filed alike and determined differently is what is looked for.
 */
const laidTogether = (
  k: Query,
  scope: ClaimScope,
  questions: readonly Laid[],
  thisYear: number,
) => {
  const by = questions.flatMap(({ itemId, by: fields }) =>
    fields.map((field, part) => ({
      ...field,
      itemId,
      name: String(part),
      part,
      all: fields.length,
    })),
  )
  const on = questions.flatMap(({ itemId, by: beside, on: fields }) =>
    fields.map((field) => ({
      ...field,
      itemId,
      name: field.key,
      // the part of the name that is taken as it was filed, and none with -1
      filed: beside.findIndex(({ key }) => key === field.key),
    })),
  )
  const places = (fields: readonly (typeof by | typeof on)[number][], kept: 'held' | 'judged') => {
    const all = fields.flatMap(({ itemId, name, [kept]: at }) =>
      at.map((one) => ({ ...one, itemId, name })),
    )
    return sql`select * from unnest(
      ${uuids(all.map(({ itemId }) => itemId))}, ${all.map(({ name }) => name)}::text[],
      ${uuids(all.map(({ revisionId }) => revisionId))}, ${all.map(({ at }) => at)}::text[]
    ) as place (item, name, revision, at)`
  }
  const figure = sql`kind = 'number'`
  return sql`
    claims as materialized (${passedIn(k, scope)}),
    parts as (
      select * from unnest(
        ${uuids(by.map(({ itemId }) => itemId))}, ${by.map(({ name }) => name)}::text[],
        ${by.map(({ part }) => part)}::int[], ${by.map(({ all }) => all)}::int[],
        ${by.map(({ kind }) => kind)}::text[]
      ) as one (item, name, part, parts, kind)
    ),
    part_filed as (${places(by, 'held')}),
    part_judged as (${places(by, 'judged')}),
    compared as (
      select * from unnest(
        ${uuids(on.map(({ itemId }) => itemId))}, ${on.map(({ name }) => name)}::text[],
        ${on.map(({ kind }) => kind)}::text[], ${on.map(({ filed }) => filed)}::int[]
      ) as one (item, col, kind, as_filed)
    ),
    filed as (${places(on, 'held')}),
    judged as (${places(on, 'judged')}),
    -- Everything read of a claim later on goes along with it from here, and no
    -- step joins back to the claims: how many there are is not known before
    -- they are read, and a planner that takes them for a handful goes through
    -- all of them again for every row it has.
    filled as materialized (
      select id, item, fact, person, since, revision, determined_by, payload, determined_as,
             part, parts, kind = 'text' as wordy,
             ${measuredAs(sql`filed`, figure)} as filed,
             ${measuredAs(sql`coalesce(determined, filed)`, figure)} as stands
        from (
          select c.id, c.item, c.fact, c.person, c.since, c.revision, c.determined_by, c.payload,
                 c.determined as determined_as, p.part, p.parts, p.kind,
                 nullif(btrim(c.payload ->> f.at), '') as filed,
                 nullif(btrim(c.determined ->> j.at), '') as determined
            from claims c
            join parts p on p.item = c.item
            left join part_filed f on f.item = c.item and f.name = p.name and f.revision = c.revision
            left join part_judged j on j.item = c.item and j.name = p.name and j.revision = c.determined_by
        ) one
    ),
    named as materialized (
      select f.id, f.item, f.fact, f.person, f.since, f.revision, f.determined_by, f.payload,
             f.determined_as, w.as_filed, f.part, f.parts, f.wordy,
             case when f.part = w.as_filed then f.filed else f.stands end as said
        from filled f
        join (select distinct item, as_filed from compared) w on w.item = f.item
    ),
    -- a name is worked out once, however many claims it stands on, and looked
    -- up by the words it was worked out from
    plain as materialized (
      select jsonb_object_agg(one.said, ${plainly(sql`one.said`, thisYear)}) as names
        from (select distinct said from named where wordy and said is not null) one
    ),
    -- a claim that leaves one of them blank is laid beside no other; words are
    -- held against each other byte by byte, and never put in anybody's order
    alike as materialized (
      select n.id, n.as_filed, any_value(n.item) as item, any_value(n.fact) as fact,
             any_value(n.person) as person, any_value(n.since) as since,
             any_value(n.revision) as revision, any_value(n.determined_by) as determined_by,
             any_value(n.payload) as payload, any_value(n.determined_as) as determined,
             string_agg(case when n.wordy then (select names from plain) ->> n.said else n.said end,
                        ${BETWEEN}::text order by n.part)
               collate "C" as name,
             (jsonb_agg(n.said order by n.part)::text) collate "C" as words
        from named n
       group by n.id, n.as_filed
      having count(n.said) = min(n.parts)
    ),
    said as (
      select one.*, (${measuredAs(sql`one.said`, sql`one.kind = 'number'`)}) collate "C" as value
        from (
          select a.id, a.item, a.fact, a.person, a.since, a.name, a.words, o.col, o.kind,
                 coalesce(nullif(btrim(a.determined ->> j.at), ''),
                          nullif(btrim(a.payload ->> f.at), '')) as said
            from alike a
            join compared o on o.item = a.item and o.as_filed = a.as_filed
            left join filed f on f.item = a.item and f.name = o.col and f.revision = a.revision
            left join judged j on j.item = a.item and j.name = o.col and j.revision = a.determined_by
        ) one
       where one.said is not null
    )`
}

const yearNow = Clock.currentTimeMillis.pipe(Effect.map((now) => new Date(now).getUTCFullYear()))

/** of every field claims may be compared in, how far those that say the same agree */
export const agreementIn = Effect.fnUntraced(function* (
  scope: ClaimScope,
  questions: readonly Laid[],
) {
  if (questions.length === 0) return []
  const thisYear = yield* yearNow
  return yield* db.query(async (k): Promise<readonly Agreement[]> => {
    await inWrittenOrder(k as never)
    const { rows } = await sql<{
      item: string
      col: string
      compared: number
      differing: number
    }>`
      with ${laidTogether(k, scope, questions, thisYear)}
      select item, col, count(*)::int as compared,
             count(*) filter (where kinds > 1)::int as differing
        from (
          select item, col, name, count(distinct value) as kinds
            from said group by item, col, name having count(*) > 1
        ) one
       group by item, col`.execute(k)
    return rows.map(({ item, col, ...row }) => ({ ...row, itemId: item, column: col }))
  })
})

/** the claims that say the same and were determined differently, question by question in one field of each */
export const claimsNamedAlike = Effect.fnUntraced(function* (
  scope: ClaimScope,
  questions: readonly Laid[],
) {
  if (questions.length === 0) return []
  const thisYear = yield* yearNow
  return yield* db.query(async (k): Promise<readonly NamedAlike[]> => {
    await inWrittenOrder(k as never)
    const { rows } = await sql<{
      item: string
      name: string
      words: string
      spellings: string[]
      claims: NamedAlike['claims']
    }>`
      with ${laidTogether(k, scope, questions, thisYear)}
      select item, name, mode() within group (order by words) as words,
             array_agg(distinct words) as spellings,
             json_agg(json_build_object('id', id, 'fact', fact, 'person', person, 'said', said)
                      order by since, id) as claims
        from said
       group by item, name
      having count(*) > 1 and count(distinct value) > 1`.execute(k)
    const written = (words: string) => JSON.parse(words) as readonly string[]
    return rows.map(({ item, name, words, spellings, claims }) => ({
      itemId: item,
      key: name,
      words: written(words),
      spellings: spellings.map(written),
      claims,
    }))
  })
})

/** a claim beside another of the same person on the same question */
export interface BesideAnother extends FoundClaim {
  readonly itemId: string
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
    return rows.map(({ question, version, ...row }) => ({
      ...row,
      itemId: question,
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
      .select(['e.id as id', 'er.id as fact', 'e.participantId as person', 'e.itemId as question'])
      .where('i.status', '=', 'active')
      .where('e.status', '<>', 'rejected')
    const rows = await k
      .with('standing', () => standing)
      .selectFrom('standing')
      .innerJoin('EntryRevisionAttachment as era', (join) =>
        join.onRef('era.revisionId', '=', 'standing.fact').on('era.tenantId', '=', scope.tenantId),
      )
      .select([
        'standing.id',
        'standing.fact',
        'standing.person',
        'standing.question',
        'era.attachmentId as file',
      ])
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
            'standing.person',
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
