import { defineEntity } from '@mikro-orm/core'
import { sql } from 'kysely'
import { Effect, Exit, Layer, Tracer } from 'effect'
import { HttpServerRequest } from 'effect/http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { askingOnce } from '@qualy/api-kit/asked-once'
import { entityManager, kyselyOf, query, transaction, type Orm } from '../src/server/index.ts'
import { createTestContext, databaseFor, postgresAvailable } from '../src/testkit.ts'

// What one reading request asks of the database twice is asked once.
//
// Told by the statements the server is sent, one client span each: a second
// asking in the same words with the same values is answered from the first,
// in rows of its own, until something is written, across no transaction's
// edge, and never once the request has been answered.

const p = defineEntity.properties

const Tenant = defineEntity({
  name: 'Tenant',
  tableName: 'tenants',
  properties: {
    id: p.uuid().primary().defaultRaw('uuidv7()'),
    slug: p.string().length(63),
    name: p.string().length(255),
    enabled: p.boolean(),
  },
})
const entities = [Tenant] as const

const recorder = () => {
  const texts: string[] = []
  const layer = Layer.succeed(
    Tracer.Tracer,
    Tracer.make({
      span(options) {
        const span = new Tracer.NativeSpan(options)
        const note = span.attribute.bind(span)
        span.attribute = (key, value) => {
          if (key === 'db.query.text') texts.push(String(value))
          note(key, value)
        }
        return span
      },
    }),
  )
  return { texts, layer }
}

const named = (slug: string) =>
  Effect.gen(function* () {
    const em = yield* entityManager<typeof entities>()
    return yield* query(() =>
      kyselyOf(em).selectFrom('Tenant').select(['slug', 'name']).where('slug', '=', slug).execute(),
    )
  })
const run = (text: string) =>
  Effect.gen(function* () {
    const em = yield* entityManager<typeof entities>()
    return yield* query(() => sql.raw(text).execute(kyselyOf(em)))
  })
const rename = (slug: string, name: string) =>
  run(`update tenants set name = '${name}' where slug = '${slug}'`)

const asRequest = (method: string, headers: Record<string, string> = {}) =>
  Effect.provideService(HttpServerRequest.HttpServerRequest, {
    method,
    headers,
  } as unknown as HttpServerRequest.HttpServerRequest)

describe.runIf(postgresAvailable)('a question asked twice in one request', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>
  beforeAll(async () => {
    db = await createTestContext('asked-once')
  })
  afterAll(async () => {
    await db?.dispose()
  })

  /** the names of what is read, and how many times the tenants were asked for */
  const asked = async <A, E>(body: Effect.Effect<A, E, Orm>, request = asRequest('GET')) => {
    const { texts, layer } = recorder()
    const exit = await Effect.runPromiseExit(
      askingOnce(body).pipe(
        request,
        Effect.withSpan('request'),
        Effect.provide(Layer.mergeAll(databaseFor(db.url, { entities }), layer)),
      ),
    )
    if (Exit.isFailure(exit)) throw new Error(String(exit.cause))
    return {
      value: exit.value,
      reads: texts.filter((text) => text.startsWith('select') && text.includes('"tenants"')).length,
    }
  }
  const seeded = (slug: string) =>
    run(`insert into tenants (slug, name, enabled) values ('${slug}', '${slug}', true)`)

  it('answers the second from the first, in rows of its own', async () => {
    const { value, reads } = await asked(
      Effect.gen(function* () {
        yield* seeded('twice')
        const first = yield* named('twice')
        const second = yield* named('twice')
        // whoever was given rows may do with them as they like
        ;(first[0] as { name: string }).name = 'changed by its reader'
        return { first, second, third: yield* named('twice'), other: yield* named('nobody') }
      }),
    )
    expect(value.second).toEqual([{ slug: 'twice', name: 'twice' }])
    expect(value.third).toEqual(value.second)
    expect(value.other).toEqual([])
    expect(reads).toBe(2)
  })

  it('asks again once something has been written', async () => {
    const { value, reads } = await asked(
      Effect.gen(function* () {
        yield* seeded('written')
        yield* named('written')
        yield* rename('written', 'two')
        return yield* named('written')
      }),
    )
    expect(value).toEqual([{ slug: 'written', name: 'two' }])
    expect(reads).toBe(2)
  })

  it('keeps what a transaction was told to the transaction', async () => {
    const { reads } = await asked(
      Effect.gen(function* () {
        yield* seeded('inside')
        yield* named('inside')
        yield* transaction(
          Effect.andThen(named('inside'), Effect.andThen(named('inside'), named('inside'))),
          { isolation: 'repeatable read', readOnly: true },
        )
        yield* named('inside')
      }),
    )
    // once before it and for after it as well, and once in it
    expect(reads).toBe(2)
  })

  it('keeps nothing for a request that may write, or for a socket', async () => {
    const twice = Effect.andThen(named('nobody'), named('nobody'))
    expect((await asked(twice, asRequest('POST'))).reads).toBe(2)
    expect((await asked(twice, asRequest('GET', { upgrade: 'websocket' }))).reads).toBe(2)
  })

  it('keeps nothing once the request has been answered', async () => {
    const { texts, layer } = recorder()
    await Effect.runPromise(
      Effect.gen(function* () {
        // what goes on after the answer, as a body that streams does
        const later = yield* askingOnce(
          Effect.andThen(
            named('nobody'),
            Effect.map(Effect.context<Orm>(), (services) =>
              Effect.provide(Effect.andThen(named('nobody'), named('nobody')), services),
            ),
          ),
        ).pipe(asRequest('GET'))
        yield* later
      }).pipe(
        Effect.withSpan('request'),
        Effect.provide(Layer.mergeAll(databaseFor(db.url, { entities }), layer)),
      ),
    )
    expect(texts.filter((text) => text.includes('"tenants"')).length).toBe(3)
  })

  it('sends again what does more than look, and what failed', async () => {
    const { texts, layer } = recorder()
    await Effect.runPromise(
      askingOnce(
        Effect.gen(function* () {
          for (const text of [
            'select slug from tenants for update',
            'select pg_advisory_unlock_all()',
            'select 1 / 0',
          ]) {
            yield* Effect.exit(run(text))
            yield* Effect.exit(run(text))
          }
        }),
      ).pipe(
        asRequest('GET'),
        Effect.withSpan('request'),
        Effect.provide(Layer.mergeAll(databaseFor(db.url, { entities }), layer)),
      ),
    )
    expect(texts.length).toBe(6)
  })
})
