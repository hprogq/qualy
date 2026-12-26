import { AsyncLocalStorage } from 'node:async_hooks'
import type { Pool, PoolClient } from 'pg'
import { Clock, Context, Exit, Fiber, Metric, Option, References, Tracer } from 'effect'
import { AskedOnce, type Asked } from '@qualy/api-kit/asked-once'
import { exportMessage } from '@qualy/telemetry/redaction'
import { failureClassOf } from './constraints.ts'

// One client span per statement the server is sent.
//
// `query` and `transaction` see an opaque promise: a callback may run seven
// statements, and the span around it said only that the time went to the
// database. The driver's client is where every statement passes - Kysely's
// connection calls `client.query(sql, parameters)` (kysely
// dist/esm/dialect/postgres/postgres-driver.js), and MikroORM 7 runs its own
// queries and transaction control through that same Kysely client
// (repos/mikro-orm/packages/sql/src/AbstractSqlConnection.ts) - so each
// pooled client's `query` is timed there, once per statement.
//
// The span belongs to whoever asked: `query` and `transaction` hand the
// driver the asking fiber's span, tracer and clock through AsyncLocalStorage,
// read once when they call out, so a statement still running after its fiber
// moved on is still filed under the operation that started it. A statement
// with no such context - the migrator, the pool's own housekeeping - is not
// traced: it has no operation to belong to.
//
// What a span carries is the statement's text as the driver sends it: the
// template, `$1` where a value goes. Values travel as bind parameters and are
// never read here; the gate in tests/sql-text.test.ts holds the code to
// keeping values out of the text itself. A failure is described by its class
// alone - SQLSTATE, or a fixed name - never the server's message, which can
// quote the value that was refused.

interface StatementContext {
  readonly parent: Tracer.AnySpan | undefined
  readonly tracer: Tracer.Tracer
  readonly clock: Clock.Clock
  readonly traced: boolean
  readonly timed: boolean
  readonly annotations: Readonly<Record<string, unknown>>
  readonly services: Context.Context<never>
  /** what the request these are sent for has asked already; none where it may write */
  readonly asked: Asked | null
}

const statementContext = new AsyncLocalStorage<StatementContext>()

/**
 * Runs `run` with the current fiber's span as the parent of every statement
 * it sends. Called where an effect hands work to the driver, synchronously
 * on that fiber.
 */
export const forStatements = <A>(run: () => Promise<A>): Promise<A> => {
  const fiber = Fiber.getCurrent()
  if (fiber === undefined) return run()
  return statementContext.run(
    {
      parent: fiber.cache.span,
      tracer: fiber.getRef(Tracer.Tracer),
      clock: fiber.getRef(Clock.Clock),
      traced: fiber.getRef(References.TracerEnabled),
      timed: fiber.getRef(References.TracerTimingEnabled),
      annotations: fiber.getRef(References.TracerSpanAnnotations),
      services: fiber.context,
      asked: fiber.getRef(AskedOnce),
    },
    run,
  )
}

/**
 * The stable-semconv duration of every statement. Success and failure both
 * count; a failure carries its class as `error.type`, and its SQLSTATE as
 * `db.response.status_code` when it has one - a bounded vocabulary either
 * way, never the message.
 */
const operationDuration = Metric.histogram('db.client.operation.duration', {
  description: 'Duration of database client operations.',
  boundaries: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5, 10],
})

const OPERATIONS = new Set([
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'MERGE',
  'WITH',
  'VALUES',
  'BEGIN',
  'START',
  'COMMIT',
  'ROLLBACK',
  'SAVEPOINT',
  'RELEASE',
  'SET',
  'SHOW',
  'LOCK',
  'CALL',
  'LISTEN',
  'NOTIFY',
  'UNLISTEN',
  'TRUNCATE',
])

/** the statement's verb, from a fixed list, and the first table it names */
export const summaryOf = (text: string): { operation: string; summary: string } => {
  const verb = /^\s*([a-z]+)/i.exec(text)?.[1]?.toUpperCase()
  const operation = verb !== undefined && OPERATIONS.has(verb) ? verb : 'OTHER'
  const table = /\b(?:from|into|update|join)\s+"?([a-z_][a-z0-9_]*)"?/i.exec(text)?.[1]
  return { operation, summary: table === undefined ? operation : `${operation} ${table}` }
}

// ---- a question asked twice in one request that reads ----

/** more of an answer than this is not kept: it is not what the parts of a page share */
const KEPT_ROWS = 400

/** a statement that only looks, and would be told the same if it looked again now */
const LOOKS = /^\s*(?:select|with)\b/i
const DOES_MORE =
  /\bfor\s+(?:no\s+key\s+)?(?:update|share)\b|\bfor\s+key\s+share\b|\b(?:insert\s+into|update|delete\s+from|merge\s+into)\b|\b(?:pg_(?:try_)?advisory\w*|pg_notify|pg_sleep|nextval|setval|set_config|random|gen_random_uuid|uuidv[47]|clock_timestamp)\s*\(/i
/** what only says how the statements around it are run */
const FRAMES = /^\s*(?:begin|start|commit|end|rollback|abort|savepoint|release|set|show)\b/i

type Manner = 'looks' | 'frames' | 'writes'
const manners = new Map<string, Manner>()
const mannerOf = (text: string): Manner => {
  const known = manners.get(text)
  if (known !== undefined) return known
  const manner = FRAMES.test(text)
    ? 'frames'
    : LOOKS.test(text) && !DOES_MORE.test(text)
      ? 'looks'
      : 'writes'
  // the texts are templates, as many as the code has; a list of values makes more of them
  if (manners.size > 4_000) manners.clear()
  manners.set(text, manner)
  return manner
}

interface Told {
  readonly rows: readonly Readonly<Record<string, unknown>>[]
}
const isTold = (result: unknown): result is Told =>
  typeof result === 'object' && result !== null && Array.isArray((result as Told).rows)

/** a value nobody can change under somebody else who was told the same */
const copyOf = (value: unknown): unknown =>
  typeof value !== 'object' || value === null || value instanceof Date || ArrayBuffer.isView(value)
    ? value
    : structuredClone(value)

/** the answer again, as rows of its own: whoever is given rows may write their own names into them */
const again = (told: Told): Told => {
  const rows = told.rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([name, value]) => [name, copyOf(value)])),
  )
  return Object.assign(Object.create(Object.getPrototypeOf(told) as object) as Told, told, { rows })
}

/**
 * The answers a client's open transaction has given. It sees a moment of its
 * own, so what was asked before it began is not its answer, nor its answer
 * anybody's after it.
 */
const within = new WeakMap<PoolClient, Map<string, Promise<unknown>> | null>()

/** an answer this request was given already, or the statement sent and its answer kept */
const askOnce = (
  client: PoolClient,
  asked: Asked,
  text: string,
  values: unknown,
  send: () => Promise<unknown>,
): Promise<unknown> => {
  const answers = within.get(client) ?? (within.has(client) ? null : asked.answers)
  if (answers === null) return send()
  let key: string
  try {
    key = `${text}\n${JSON.stringify(values ?? [])}`
  } catch {
    // a value that cannot be told from another by its words
    return send()
  }
  const known = answers.get(key)
  if (known !== undefined) {
    return known.then((told) => (told === undefined ? send() : again(told as Told)))
  }
  const running = send()
  // taken down before whoever asked is given it
  const kept = running.then((result) =>
    isTold(result) && result.rows.length <= KEPT_ROWS ? again(result) : undefined,
  )
  answers.set(key, kept)
  kept.catch(() => {
    if (answers.get(key) === kept) answers.delete(key)
  })
  return running
}

/** keeps up with what a statement does to what has been answered so far */
const follow = (client: PoolClient, asked: Asked | null, text: string, manner: Manner): void => {
  if (manner === 'frames') {
    if (/^\s*(?:begin|start)\b/i.test(text)) {
      within.set(client, asked?.open === true ? new Map() : null)
    } else if (/^\s*(?:commit|end|rollback(?!\s+to)|abort)\b/i.test(text)) within.delete(client)
    return
  }
  if (manner !== 'writes') return
  asked?.answers.clear()
  within.get(client)?.clear()
}

const DB = { 'db.system.name': 'postgresql', unit: 's' } as const

type Query = PoolClient['query']

const instrumented = new WeakSet<PoolClient>()

/** times every statement a client sends, for the rest of its life */
const instrument = (client: PoolClient): void => {
  if (instrumented.has(client)) return
  instrumented.add(client)
  const original = client.query.bind(client) as (...args: unknown[]) => unknown
  const where = client as unknown as { database?: string; host?: string; port?: number }
  client.query = ((...args: unknown[]) => {
    const context = statementContext.getStore()
    const first = args[0]
    const text =
      typeof first === 'string'
        ? first
        : typeof first === 'object' && first !== null && 'text' in first
          ? (first as { text?: unknown }).text
          : undefined
    const manner = typeof text === 'string' ? mannerOf(text) : 'writes'
    if (typeof text === 'string') follow(client, context?.asked ?? null, text, manner)
    // a callback, a cursor, or no operation to belong to: as the driver had it
    if (
      context === undefined ||
      typeof text !== 'string' ||
      typeof args[args.length - 1] === 'function' ||
      (typeof first === 'object' && first !== null && 'submit' in first)
    ) {
      return original(...args)
    }
    const send = (): Promise<unknown> => {
      const started = performance.now()
      const { operation, summary } = summaryOf(text)
      let span: Tracer.Span | undefined
      try {
        if (context.traced && context.parent !== undefined) {
          span = context.tracer.span({
            name: summary,
            parent: Option.some(context.parent),
            annotations: Context.empty(),
            links: [],
            startTime: context.timed ? context.clock.currentTimeNanosUnsafe() : 0n,
            kind: 'client',
            root: false,
            sampled: context.parent.sampled,
          })
          for (const key in context.annotations) span.attribute(key, context.annotations[key])
          span.attribute('db.system.name', 'postgresql')
          if (where.database !== undefined) span.attribute('db.namespace', where.database)
          if (where.host !== undefined) span.attribute('server.address', where.host)
          if (where.port !== undefined) span.attribute('server.port', where.port)
          span.attribute('db.operation.name', operation)
          span.attribute('db.query.summary', summary)
          span.attribute('db.query.text', text)
        }
      } catch {
        // telemetry that cannot describe a statement does not stop it
        span = undefined
      }
      const settle = (failure: unknown) => {
        try {
          const failed = failure !== undefined
          const kind = failed ? failureClassOf(failure) : undefined
          const attributes = {
            ...DB,
            'db.operation.name': operation,
            ...(kind === undefined ? {} : { 'error.type': kind.type }),
            ...(kind?.sqlstate === undefined ? {} : { 'db.response.status_code': kind.sqlstate }),
          }
          Metric.withAttributes(operationDuration, attributes).updateUnsafe(
            (performance.now() - started) / 1000,
            context.services,
          )
          if (span === undefined) return
          if (kind !== undefined) {
            span.attribute('error.type', kind.type)
            if (kind.sqlstate !== undefined)
              span.attribute('db.response.status_code', kind.sqlstate)
          }
          span.end(
            context.timed ? context.clock.currentTimeNanosUnsafe() : 0n,
            kind === undefined ? Exit.void : Exit.fail(statementFailed(kind.type)),
          )
        } catch {
          // as above: the statement's outcome is the driver's, not this
        }
      }
      const running = original(...args) as Promise<unknown>
      return running.then(
        (result) => {
          settle(undefined)
          return result
        },
        (error: unknown) => {
          settle(error)
          throw error
        },
      )
    }
    const { asked } = context
    if (manner !== 'looks' || asked === null || !asked.open) return send()
    const values = typeof first === 'string' ? args[1] : (first as { values?: unknown }).values
    return askOnce(client, asked, text, values, send)
  }) as Query
}

/** a statement's failure as a span may carry it: its class, and nothing it was told */
const statementFailed = (type: string): Error => {
  const message = `a database statement failed (${type})`
  const error = new Error(message)
  error.name = 'StatementFailed'
  return Object.assign(error, { [exportMessage]: message })
}

/** instruments every client the pool opens */
export const instrumentPool = (pool: Pool): void => {
  pool.on('connect', instrument)
}
