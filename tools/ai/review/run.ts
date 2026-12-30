// The claims of this folder put through the product's own steps against real
// models: reading their files, comparing what was filed, holding the points
// against them. What comes out is held against what is right, by set and by
// kind of organisation, with the worst of them beside the whole.
//
//   pnpm ai:review [--set second,third] [--only <regex>] [--times 1]
//                  [--model tokenhub/hy4-flash] [--against <file>] [--misses 40]
//
// To be run before a wording, a model or the way material is read is changed,
// and after: a change that does worse is none. It costs about a yuan for every
// hundred claims, needs the keys of the providers (`.env`) and a database to
// make a scratch one in, and is never part of CI. Nothing in the set is real,
// and nothing real may be put into it.

import '../../quality/messages-install.ts'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { Effect, Layer } from 'effect'
import { FetchHttpClient } from 'effect/http'
import { sql } from 'kysely'
import { readManifest } from '@qualy/assembly'
import type { BasisText, ClaimAtHand } from '@qualy/plugin-assessment/plugin'
import {
  askingOf,
  type Asking,
  CHECK,
  checking,
  conditionsFound,
  entities as checkEntities,
  materialOf,
  settingOf,
  valuesFound,
} from '@qualy/plugin-assessment-check/testkit'
import { createTestContext, databaseFor, runSql } from '@qualy/plugin-database/testkit'
import { Documents } from '@qualy/plugin-documents/server'
import { documentsInProcess } from '@qualy/plugin-documents/testkit'
import { entities as llmEntities } from '@qualy/plugin-llm/db'
import type { AiFeature } from '@qualy/plugin-llm/plugin'
import { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import { config as llmConfig, serviceLayer } from '@qualy/plugin-llm/testkit'
import type { Storage } from '@qualy/plugin-storage/server'
import { type AtomicSchema, DECIMAL_FORMAT, ENUM_LABELS, MAX_SCALE } from '@qualy/value-schema'
import { papersIn } from './papers.ts'
import { NOTHING, rate, type Result, scoreOf, type Tally } from './score.ts'
import { type Field, type Point, SET, type SetClaim } from './set.ts'

const { values: asked } = parseArgs({
  options: {
    set: { type: 'string' },
    only: { type: 'string' },
    times: { type: 'string', default: '1' },
    model: { type: 'string' },
    against: { type: 'string' },
    misses: { type: 'string', default: '40' },
  },
})
const root = path.resolve(import.meta.dirname, '../../..')
const folder = path.join(root, '.qualy/ai-review')
const sets = asked.set?.split(',')
const only = new RegExp(asked.only ?? '')
const claims = SET.claims.filter(
  ({ id, set }) => only.test(id) && (sets === undefined || sets.includes(set)),
)
if (claims.length === 0) throw new Error('no claim is called like that')

/** claims looked at side by side: more than the gateway lets through only wait there */
const AT_ONCE = 10
const TENANT = randomUUID()

// ---- a claim of the set, as the product would have it at hand ----

const schemaOf = ({ label, type, help, options }: Field): AtomicSchema => {
  const said = { title: label, ...(help === undefined ? {} : { description: help }) }
  switch (type) {
    case 'date':
      return { type: 'string', format: 'date', ...said }
    case 'number':
      return { type: 'string', format: DECIMAL_FORMAT, [MAX_SCALE]: 4, ...said }
    case 'yesno':
      return { type: 'boolean', ...said }
    case 'choice':
      return {
        type: 'string',
        enum: options!,
        [ENUM_LABELS]: Object.fromEntries(options!.map((one) => [one, one])),
        ...said,
      }
    default:
      return { type: 'string', ...said }
  }
}

const fileIds = new Map(
  [...new Set(claims.flatMap(({ files }) => files))].map((file) => [file, randomUUID()]),
)

const atHand = ({ id, question, person, as, filed, files }: SetClaim): ClaimAtHand => {
  const known = SET.people[person]!
  const valueOf = ({ key, type }: Field) =>
    filed[key] !== undefined && type === 'number' ? String(filed[key]) : filed[key]
  return {
    tenantId: TENANT,
    batchId: 'batch',
    batchName: '年度评定',
    entryId: id,
    instanceId: id,
    itemId: question.title,
    revisionId: 'revision',
    questionRevisionId: 'question',
    open: true,
    roundNo: 1,
    contested: false,
    range: { start: SET.range[0], end: SET.range[1] },
    question: {
      title: question.title,
      groups: [],
      guidance: null,
      rule: question.rule,
      fields: question.fields.map((field) => ({
        id: field.key,
        key: field.key,
        schema: schemaOf(field),
        value: valueOf(field),
      })),
      determinations: question.fields
        .filter(({ decided }) => decided === true)
        .map((field) => ({ id: field.key, schema: schemaOf(field), from: field.key })),
    },
    subject: {
      participantId: 'participant',
      userId: 'user',
      name: person,
      businessNo: as?.number ?? known.number,
      units: (as?.units ?? known.units).map((name) => ({ name, kind: '单位' })),
      movedTo: null,
      kind: known.kind,
    },
    note: null,
    files: files.map((file) => ({
      attachmentId: fileIds.get(file)!,
      field: 'files',
      answers: null,
    })),
    said: [],
  }
}

const basisOf = ({ question: { points, round = [] } }: SetClaim): readonly BasisText[] => {
  const texts = (some: readonly Point[], scope: BasisText['scope']) =>
    some.map(({ kind, text }, n): BasisText => ({
      // the scoring reads the number of a point back out of this
      id: `${scope}:${n + 1}`,
      kind,
      scope,
      name: null,
      source: null,
      text,
      version: '1',
    }))
  return [...texts(round, 'round'), ...texts(points, 'question')]
}

// ---- everything around the steps ----

const manifest = readManifest(path.join(root, 'qualy.yml'))
const declared = manifest.plugins.get('@qualy/plugin-llm')?.config as
  | { readonly profiles?: Readonly<Record<string, string>> }
  | undefined
const profiles = declared?.profiles ?? {}
const answering = {
  ...declared,
  profiles: {
    ...profiles,
    ...(asked.model === undefined ? {} : { [CHECK]: asked.model }),
  },
}
// it is, all of it: `claims.json` and `papers/`
process.env['QUALY_LLM_MADE_UP_DATA'] = 'true'

const ability = (checking as unknown as { readonly value: AiFeature }).value
/** an institution that opened everything there is: what it opens is not what is measured */
const everythingOpen = Layer.succeed(LlmFeatures, {
  declared: (code: string) => (code === ability.code ? ability : undefined),
  refusal: () => Effect.succeed(null),
} as unknown as LlmFeatures['Service'])

const papers = await papersIn(path.join(folder, 'papers'), [...fileIds.keys()])
const storage = {
  read: ({ attachmentId }: { attachmentId: string }) => {
    const [file] = [...fileIds].find(([, id]) => id === attachmentId)!
    return Effect.succeed({
      meta: {},
      body: (async function* () {
        yield new Uint8Array(fs.readFileSync(papers.get(file)!))
      })(),
    })
  },
} as unknown as Storage['Service']

const WORDS = {
  participant: '参评人',
  entry: '申报',
  item: '项目',
  reviewer: '审核人',
  identifier: '人员编号',
}

const askingFor = (spare = false) =>
  Effect.map(Llm, (llm): Asking =>
    askingOf(llm, {
      tenantId: TENANT,
      checkId: randomUUID(),
      spare,
      waitedFor: false,
      basis: () => Effect.succeed(true),
    }),
  )

/** what came to nothing is begun again by the other model, as the task it is part of would be */
const taken = <A, E extends { readonly _tag: string }, R>(
  attempt: (spare: boolean) => Effect.Effect<A, E, R>,
) =>
  attempt(false).pipe(
    Effect.catchIf(
      (error) => error._tag === 'TaskFailed',
      () => attempt(true),
    ),
  )

/** a file read before the claims that hold it are looked at: one that is known is not read again */
const readFirst = (file: string) =>
  taken((spare) =>
    Effect.gen(function* () {
      yield* materialOf({
        tenantId: TENANT,
        files: [{ attachmentId: fileIds.get(file)! }],
        storage,
        documents: yield* Documents,
        ask: yield* askingFor(spare),
      })
    }),
  )

const looked = (one: SetClaim) =>
  taken((spare) => lookedAt(one, spare)).pipe(
    Effect.catchCause((cause) =>
      Effect.succeed<Result>({
        id: one.id,
        error: String(cause).slice(0, 300),
        fields: [],
        values: [],
        conditions: [],
        notices: [],
      }),
    ),
  )

const lookedAt = (one: SetClaim, spare: boolean) =>
  Effect.gen(function* () {
    const claim = atHand(one)
    const documents = yield* Documents
    const ask = yield* askingFor(spare)
    const { held } = yield* materialOf({ ...claim, storage, documents, ask })
    const legible = held.filter(({ sheet }) => sheet.clear !== 'none')
    const none: Result = { id: one.id, fields: [], values: [], conditions: [], notices: [] }
    if (legible.length === 0) return none
    const setting = yield* settingOf({
      claim,
      basis: basisOf(one),
      held: legible,
      documents,
      words: WORDS,
      ask,
    })
    const [values, conditions] = yield* Effect.all(
      [valuesFound(setting), conditionsFound(setting)],
      {
        concurrency: 2,
      },
    )
    return { ...none, ...values, ...conditions }
  })

// ---- the run ----

const seconds = (since: number) => ((performance.now() - since) / 1000).toFixed(0)
const share = (part: number, whole: number) => {
  const of = rate(part, whole)
  return of === null ? '-' : `${(of * 100).toFixed(1)}%`
}
const row = (what: string, t: Tally) => ({
  what,
  claims: t.claims,
  right: share(t.right, t.marks),
  'surely wrong': share(t.wrong, t.marks),
  'mismatches caught': `${t.caught}/${t.mismatches}`,
  'false alarms': t.alarms,
  values: share(t.valuesRight, t.values),
  'values wrong': t.valuesWrong,
  'unmet found': `${t.unmetFound}/${t.unmet}`,
  'unmet wrongly': t.unmetWrong,
  'met found': `${t.metFound}/${t.met}`,
  remarks: `${t.remarksFound}/${t.remarks}`,
  'remarks idle': t.remarksIdle,
  failed: t.failed,
})

const db = await createTestContext('ai-review')
try {
  const layer = Layer.mergeAll(
    serviceLayer.pipe(
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(llmConfig(answering, { manifestDir: root })),
    ),
    everythingOpen,
    documentsInProcess,
  ).pipe(Layer.provideMerge(databaseFor(db.url, { entities: [...checkEntities, ...llmEntities] })))
  const { results, cost } = await Effect.runPromise(
    Effect.gen(function* () {
      const began = performance.now()
      yield* Effect.forEach([...fileIds.keys()], readFirst, { concurrency: AT_ONCE })
      console.log(`${fileIds.size} files read in ${seconds(began)} s`)
      const looking = performance.now()
      const results = yield* Effect.forEach(
        Array.from({ length: Number(asked.times) }, () => claims).flat(),
        looked,
        { concurrency: AT_ONCE },
      )
      console.log(`${results.length} claims looked at in ${seconds(looking)} s`)
      const { rows: cost } = yield* runSql<Record<string, unknown>>(sql`
        select step, profile, count(*)::int as calls,
          (count(*) filter (where status <> 'succeeded'))::int as failed,
          round(sum(cost_micros) / 1e6, 4)::float as yuan,
          percentile_cont(0.5) within group (order by latency_ms)::int as "median ms",
          percentile_cont(0.9) within group (order by latency_ms)::int as "90% ms"
        from llm_calls group by step, profile order by step, profile`)
      return { results, cost }
    }).pipe(Effect.provide(layer)) as Effect.Effect<{ results: Result[]; cost: object[] }>,
  )

  const score = scoreOf(claims, results)
  const areas = [...score.byArea].toSorted(
    ([, a], [, b]) => (rate(a.right, a.marks) ?? 1) - (rate(b.right, b.marks) ?? 1),
  )
  console.table([
    row('all', score.all),
    ...[...score.bySet].map(([name, tally]) => row(`set ${name}`, tally)),
    ...areas.map(([name, tally], n) => row(n === 0 ? `${name} (worst)` : name, tally)),
  ])
  console.table(cost)
  for (const miss of score.misses.slice(0, Number(asked.misses))) console.log(`- ${miss}`)
  // all of it is held against what it came to when the questions were last settled
  const against =
    asked.against ??
    (claims.length === SET.claims.length
      ? path.join(import.meta.dirname, 'baseline.json')
      : undefined)
  if (against !== undefined) {
    // one that is older may not have counted all of it
    const before = JSON.parse(fs.readFileSync(against, 'utf8')) as { all: Partial<Tally> }
    console.table([row('before', { ...NOTHING, ...before.all }), row('now', score.all)])
  }
  const out = path.join(folder, `${new Date().toISOString().replaceAll(/[:.]/g, '-')}.json`)
  fs.writeFileSync(
    out,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        profiles: answering.profiles,
        times: Number(asked.times),
        all: score.all,
        bySet: Object.fromEntries(score.bySet),
        byArea: Object.fromEntries(score.byArea),
        cost,
        results,
      },
      null,
      2,
    ),
  )
  console.log(`written to ${path.relative(root, out)}`)
} finally {
  await db.dispose()
}
