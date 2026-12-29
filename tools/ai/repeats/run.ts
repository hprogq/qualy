// The claims of this folder, each held beside what its person handed in
// before by the product's own steps and a real model, and the answers held
// against what is right: which of them is the same thing, which belongs
// together with it, and which has nothing to do with it.
//
//   pnpm ai:repeats [--set second] [--only <regex>] [--times 1]
//                   [--model tokenhub/hy4-flash] [--misses 40]
//
// To be run before the wording or the model of this question is changed, and
// after. It costs a few cents, needs the keys of the providers (`.env`) and a
// database to make a scratch one in, and is never part of CI. Everybody and
// everything in the set is made up, and nothing real may be put into it. The
// question was written over the first set; the others had not been looked at.

import '../../quality/messages-install.ts'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { Effect, Layer } from 'effect'
import { FetchHttpClient } from 'effect/http'
import { sql } from 'kysely'
import { readManifest } from '@qualy/assembly'
import type { ClaimField } from '@qualy/plugin-assessment/plugin'
import {
  askingOf,
  CHECK,
  checking,
  entities as checkEntities,
  type Other,
  repeatsFound,
  shortlisted,
  toldOf,
} from '@qualy/plugin-assessment-check/testkit'
import { createTestContext, databaseFor, runSql } from '@qualy/plugin-database/testkit'
import { entities as llmEntities } from '@qualy/plugin-llm/db'
import type { AiFeature } from '@qualy/plugin-llm/plugin'
import { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import { config as llmConfig, serviceLayer } from '@qualy/plugin-llm/testkit'
import type { AtomicSchema } from '@qualy/value-schema'

type Relation = 'same' | 'stage' | 'series' | 'unclear' | 'other'
interface SetClaim {
  readonly title: string
  readonly round: string
  /** what was filed, by the name of the field; `@date` and `@number` say what it holds */
  readonly fields: Readonly<Record<string, string>>
  readonly lines: readonly string[]
  /** it came with the very file of the claim it is held beside */
  readonly file?: 'same'
}
interface Case {
  readonly id: string
  readonly set: string
  readonly area: string
  readonly person: string
  readonly number: string
  readonly now: SetClaim
  /** what they handed in before, each with what may be said of it, the best of it first */
  readonly others: readonly Judged[]
}
type Named = SetClaim & { readonly id: string }
type Judged = Named & { readonly is: readonly Relation[] }
/** a case as it is kept: some have a long record in common, and say of what is not named that it is another thing */
type Kept = Omit<Case, 'others'> & {
  readonly others?: readonly Judged[]
  readonly among?: string
  readonly is?: Readonly<Record<string, readonly Relation[]>>
}

const { values: asked } = parseArgs({
  options: {
    set: { type: 'string' },
    only: { type: 'string' },
    times: { type: 'string', default: '1' },
    model: { type: 'string' },
    misses: { type: 'string', default: '40' },
  },
})
const here = import.meta.dirname
const root = path.resolve(here, '../../..')
const kept = JSON.parse(fs.readFileSync(path.join(here, 'claims.json'), 'utf8')) as {
  readonly pools: Readonly<Record<string, readonly Named[]>>
  readonly cases: readonly Kept[]
}
const all = kept.cases.map(({ others, among, is, ...one }): Case => ({
  ...one,
  others:
    others ?? kept.pools[among!]!.map((other) => ({ ...other, is: is?.[other.id] ?? ['other'] })),
}))
const sets = asked.set?.split(',')
const only = new RegExp(asked.only ?? '')
const cases = all.filter(({ id, set }) => only.test(id) && (sets?.includes(set) ?? true))
if (cases.length === 0) throw new Error('no case is called like that')

const AT_ONCE = 8
const TENANT = randomUUID()
const WORDS = {
  participant: '参评人',
  entry: '申报',
  item: '项目',
  reviewer: '审核人',
  identifier: '编号',
}

const fieldsOf = (fields: SetClaim['fields']): readonly ClaimField[] =>
  Object.entries(fields).map(([called, value]) => {
    const [title = called, kind] = called.split('@')
    const schema: AtomicSchema =
      kind === 'date' ? { type: 'string', format: 'date', title } : { type: 'string', title }
    return { id: title, key: title, schema, value }
  })
const told = ({ title, fields, lines }: SetClaim) =>
  toldOf({ title, fields: fieldsOf(fields), note: null }, lines)

const manifest = readManifest(path.join(root, 'qualy.yml'))
const declared = manifest.plugins.get('@qualy/plugin-llm')?.config as
  | { readonly profiles?: Readonly<Record<string, string>> }
  | undefined
const answering = {
  ...declared,
  profiles: {
    ...declared?.profiles,
    ...(asked.model === undefined ? {} : { [`${CHECK}:repeats`]: asked.model }),
  },
}
// it is, all of it: `claims.json`
process.env['QUALY_LLM_MADE_UP_DATA'] = 'true'

const ability = (checking as unknown as { readonly value: AiFeature }).value
const everythingOpen = Layer.succeed(LlmFeatures, {
  declared: (code: string) => (code === ability.code ? ability : undefined),
  refusal: () => Effect.succeed(null),
} as unknown as LlmFeatures['Service'])

interface Answer {
  readonly id: string
  readonly other: string
  readonly is: readonly Relation[]
  readonly said: Relation | 'not held beside it' | 'failed'
  readonly why: string | null
}

const looked = (one: Case) =>
  Effect.gen(function* () {
    const ask = askingOf(yield* Llm, {
      tenantId: TENANT,
      checkId: randomUUID(),
      spare: false,
      waitedFor: true,
      basis: () => Effect.succeed(true),
    })
    const person = { name: one.person, number: one.number }
    const claim = told(one.now)
    const others = one.others.map((other): Other => ({
      entryId: other.id,
      batchId: other.round,
      revisionId: 'revision',
      round: other.round === one.now.round ? null : other.round,
      sameFile: other.file === 'same',
      told: told(other),
    }))
    const near = yield* shortlisted({ claim, others, person, ask })
    const { repeats } = yield* repeatsFound({ claim, others: near, person, words: WORDS, ask })
    return one.others.map(({ id, is }): Answer => {
      const found = repeats.find(({ entryId }) => entryId === id)
      return {
        id: one.id,
        other: id,
        is,
        said:
          found?.says ??
          (near.some(({ entryId }) => entryId === id) ? 'other' : 'not held beside it'),
        why: found?.note?._tag === 'said' ? found.note.words : null,
      }
    })
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.succeed(
        one.others.map(({ id, is }): Answer => ({
          id: one.id,
          other: id,
          is,
          said: 'failed',
          why: String(cause).slice(0, 200),
        })),
      ),
    ),
  )

const share = (part: number, whole: number) =>
  whole === 0 ? '-' : `${part}/${whole} ${((part / whole) * 100).toFixed(1)}%`
const row = (what: string, some: readonly Answer[]) => {
  const same = some.filter(({ is }) => is[0] === 'same')
  const never = some.filter(({ is }) => !is.includes('same'))
  // one that is not even held beside the claim is taken for another thing
  const rightly = ({ is, said }: Answer) =>
    is.includes(said === 'not held beside it' ? 'other' : (said as Relation))
  return {
    what,
    pairs: some.length,
    right: share(some.filter(rightly).length, some.length),
    // the one thing somebody is warned of
    'repeats found': share(same.filter(({ said }) => said === 'same').length, same.length),
    'repeats at least in doubt': share(
      same.filter(({ said }) => said === 'same' || said === 'unclear').length,
      same.length,
    ),
    'near ones left out': some.filter(
      ({ is, said }) => said === 'not held beside it' && !is.includes('other'),
    ).length,
    'warned of nothing': never.filter(({ said }) => said === 'same').length,
    failed: some.filter(({ said }) => said === 'failed').length,
  }
}

const db = await createTestContext('ai-repeats')
try {
  const layer = Layer.merge(
    serviceLayer.pipe(
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(llmConfig(answering, { manifestDir: root })),
    ),
    everythingOpen,
  ).pipe(Layer.provideMerge(databaseFor(db.url, { entities: [...checkEntities, ...llmEntities] })))
  const { answers, cost } = await Effect.runPromise(
    Effect.gen(function* () {
      const began = performance.now()
      const answers = yield* Effect.forEach(
        Array.from({ length: Number(asked.times) }, () => cases).flat(),
        looked,
        { concurrency: AT_ONCE },
      )
      console.log(
        `${answers.length} claims in ${((performance.now() - began) / 1000).toFixed(0)} s`,
      )
      const { rows: cost } = yield* runSql<Record<string, unknown>>(sql`
        select step, profile, count(*)::int as calls,
          (count(*) filter (where status <> 'succeeded'))::int as failed,
          round(sum(cost_micros) / 1e6, 4)::float as yuan,
          percentile_cont(0.5) within group (order by latency_ms)::int as "median ms"
        from llm_calls group by step, profile order by step, profile`)
      return { answers: answers.flat(), cost }
    }).pipe(Effect.provide(layer)) as Effect.Effect<{ answers: Answer[]; cost: object[] }>,
  )
  const by = (of: (one: Case) => string) => {
    const kinds = new Map<string, Answer[]>()
    for (const answer of answers) {
      const kind = of(cases.find(({ id }) => id === answer.id)!)
      kinds.set(kind, [...(kinds.get(kind) ?? []), answer])
    }
    return [...kinds]
  }
  console.table([
    row('all', answers),
    ...by(({ set }) => set).map(([set, some]) => row(`set ${set}`, some)),
  ])
  console.table(cost)
  const misses = answers.filter(
    ({ is, said }) => !is.includes(said === 'not held beside it' ? 'other' : (said as Relation)),
  )
  for (const { id, other, is, said, why } of misses.slice(0, Number(asked.misses)))
    console.log(`- ${id}/${other}: ${said}, not ${is.join(' or ')}${why ? ` - ${why}` : ''}`)
  const folder = path.join(root, '.qualy/ai-repeats')
  fs.mkdirSync(folder, { recursive: true })
  const out = path.join(folder, `${new Date().toISOString().replaceAll(/[:.]/g, '-')}.json`)
  fs.writeFileSync(out, JSON.stringify({ profiles: answering.profiles, cost, answers }, null, 2))
  console.log(`written to ${path.relative(root, out)}`)
} finally {
  await db.dispose()
}
