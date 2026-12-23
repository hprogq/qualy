import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Migration, Migrator } from '@mikro-orm/migrations'
import type { EntitySchema, MigrationObject } from '@mikro-orm/core'
import { MikroORM } from '@mikro-orm/postgresql'
import { CompiledQuery, type DatabaseConnection } from 'kysely'
import { Client } from 'pg'
import { driverConnection } from './connection.ts'
import { QualyNamingStrategy } from './naming.ts'

// Applying the committed lineage, and nothing else.
//
// Ordering, the ledger, the transaction around each migration and the record
// of what ran are MikroORM's `Migrator`. None of that is worth owning.
//
// What is not MikroORM's is the file format. Its generator writes TypeScript
// modules that `import { Migration }`, and a lineage is generated into
// whatever directory an assembly points at - a temp workspace in a test, a
// deployment's config volume - where that import does not resolve. A lineage
// is also the last thing standing in a disaster, and `psql -f` has to be able
// to run it. So a migration here is a .sql file, handed to the migrator
// through `migrationsList`, which is the seam upstream provides for exactly
// this.
//
// Generation does not live here. It compares two databases and needs the whole
// assembly to say what the second one contains, so it belongs to the capability
// provider; this module is what an application process is allowed to run.
//
// One writer at a time. Two deployments of the same release racing to apply
// the same lineage, or a deployment beside a development boot that also
// applies, would each run the migrator's own transaction and one of them
// would fail halfway with a duplicate object. So a run that writes takes a
// database-scoped advisory lock first, on a session of its own. A second run
// WAITS for the first - it then finds nothing pending and reports itself up
// to date, which is what a boot racing a deploy, or two suites building a
// layer over one database, want - and only a wait past the bound is a
// refusal, naming the target. The lock lives where the side effect lives:
// in the database.

export { MIGRATIONS_FOLDER } from './defaults.ts'

export interface MigrationOptions {
  folder: string
  /** the entity set the lineage builds; the migrator needs metadata to connect */
  entities: readonly EntitySchema[]
}

/**
 * The advisory lock every migration run of a database takes: one fixed key,
 * derived from a name rather than configured, so two processes cannot be
 * told two different keys for one database.
 */
export const MIGRATION_LOCK_KEY = BigInt.asIntN(
  64,
  BigInt(`0x${createHash('sha256').update('qualy:migrations').digest('hex').slice(0, 15)}`),
).toString()

/**
 * How long a run waits for another run to release the lock before it gives
 * up. Long enough for any migration this lineage has ever carried, short
 * enough that a holder that died without releasing - a killed deploy whose
 * session postgres has not yet reaped - is a reported failure rather than a
 * hang. Overridable for a suite that asserts the refusal.
 */
export const MIGRATION_LOCK_TIMEOUT_VARIABLE = 'QUALY_MIGRATION_LOCK_TIMEOUT_MS'
const DEFAULT_LOCK_TIMEOUT_MS = 120_000

/** unset is the default; anything but whole milliseconds above 0 is refused, not ignored */
const lockTimeoutMs = (): number => {
  const raw = process.env[MIGRATION_LOCK_TIMEOUT_VARIABLE]
  if (raw === undefined || raw === '') return DEFAULT_LOCK_TIMEOUT_MS
  if (!/^\d{1,9}$/.test(raw) || Number(raw) === 0) {
    throw new Error(
      `${MIGRATION_LOCK_TIMEOUT_VARIABLE} must be a whole number of milliseconds above 0, not ${JSON.stringify(raw)}`,
    )
  }
  return Number(raw)
}

/**
 * The session limits a migration does not run under, each set to 0 (off) on
 * every session the migrator opens, right after it connects.
 *
 * The application's limits (`DATABASE_TIMEOUTS`) are for requests, and a
 * deployment loosens or tightens them with parameters on DATABASE_URL - the
 * url this module is handed too, where pg sends the same parameters as
 * startup settings - or on the database side with `ALTER ROLE ... SET`,
 * which a pooler that drops startup parameters needs. A session inherits
 * either way. A backfill that runs past the statement limit, DDL queued
 * behind a running server's lock past the lock limit, the lock session
 * sitting idle for the length of a migration, or a migration's transaction
 * outliving `transaction_timeout` (PostgreSQL 17 and later, a limit a DBA
 * sets on a role as a safety net and which ends the session outright) would
 * each end the run halfway. So the migrator sets its own values rather than
 * taking whatever the session came with; the one wait it does bound, on the
 * advisory lock, it bounds itself.
 */
const UNBOUNDED = [
  'statement_timeout',
  'lock_timeout',
  'idle_in_transaction_session_timeout',
  'idle_session_timeout',
  'transaction_timeout',
] as const

/** one statement setting every limit in `UNBOUNDED`, `lock_timeout` to `$1` */
const sessionLimits = `select ${UNBOUNDED.map((name) =>
  name === 'lock_timeout'
    ? `set_config('${name}', $1, false)`
    : `set_config('${name}', '0', false)`,
).join(', ')}`

/** the body under the database's migration lock, waiting its turn, or a refusal that names the target */
async function withMigrationLock<A>(url: string, body: () => Promise<A>): Promise<A> {
  const client = new Client({ connectionString: url })
  await client.connect()
  try {
    // `lock_timeout` bounds the wait on the advisory lock itself, in
    // milliseconds; nothing else on this session is bounded
    await client.query(sessionLimits, [String(Math.round(lockTimeoutMs()))])
    try {
      await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK_KEY])
    } catch (error) {
      // 55P03 lock_not_available: the wait ran out
      if ((error as { code?: string }).code === '55P03') {
        const target = new URL(url)
        throw new Error(
          `another migration run has held the lock on ${target.host}${target.pathname} for ${String(lockTimeoutMs())}ms; if it is still running, wait for it and retry - if it died, its session will be released by the server`,
          { cause: error },
        )
      }
      throw error
    }
    try {
      return await body()
    } finally {
      await client.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {})
    }
  } finally {
    await client.end().catch(() => {})
  }
}

/**
 * The lineage on disk, as migrations the migrator can run.
 *
 * A folder that is not there is a misconfiguration, not an empty lineage:
 * reading it as empty lets a process start against a database nothing ever
 * built and report itself up to date.
 *
 * The whole file is one statement to the driver. Postgres takes a
 * multi-statement query, the migration is already inside a transaction, and a
 * separator convention in the file would be one more thing to get right - the
 * previous format had one, inherited, and nothing but the migrator ever read
 * it.
 */
export function migrationsIn(folder: string): MigrationObject[] {
  if (!fs.existsSync(folder)) {
    throw new Error(`there is no migration lineage at ${folder}`)
  }
  return fs
    .readdirSync(folder)
    .filter((entry) => entry.endsWith('.sql'))
    .sort()
    .map((name) => {
      const sql = fs.readFileSync(path.join(folder, name), 'utf8')
      return {
        name,
        class: class extends Migration {
          override up(): void {
            this.addSql(sql)
          }
        },
      }
    })
}

/**
 * The database has to be there already.
 *
 * `Migrator.init()` calls `ensureDatabase()` unconditionally, and that CREATES
 * the database through the management connection when it is missing - so a
 * typo in DATABASE_URL turned every entry point here into a server-mutating
 * write, including the boot path whose whole contract is to validate and
 * refuse. Worse than the stray database is what follows: the lineage applies
 * cleanly to it, the application comes up green and empty, and nothing ever
 * says the name was wrong. Every scratch database in this repository is
 * created explicitly by the code that owns it, so nothing needs the implicit
 * creation and refusing costs one connection.
 *
 * The connection is to the target itself: a missing database is the server
 * refusing it by name (3D000). Asking the `postgres` database instead made
 * every start - the validate-only production one included - depend on a
 * database the deployment never named, which a pooler configured for the
 * application's database alone, or a role without CONNECT on `postgres`,
 * refused with an error about the wrong database.
 */
async function assertDatabaseExists(url: string): Promise<void> {
  const client = new Client({ connectionString: url })
  try {
    await client.connect()
  } catch (error) {
    // 3D000 invalid_catalog_name
    if ((error as { code?: string }).code === '3D000') {
      const target = new URL(url)
      const name = decodeURIComponent(target.pathname.replace(/^\//, ''))
      throw new Error(
        `there is no database named ${name} on ${target.host}. Check DATABASE_URL; create it deliberately if it really is new.`,
        { cause: error },
      )
    }
    throw error
  } finally {
    await client.end().catch(() => {})
  }
}

/**
 * A connection with a migrator on it, closed whatever happens to the body.
 *
 * Migrations run before anything else exists, so this opens its own ORM rather
 * than borrowing the application's - and it takes one connection, because the
 * lineage is a sequence. A full pool held during layer construction is a pool
 * every suite in a parallel run is also holding.
 *
 * Every connection the pool opens has the limits in `UNBOUNDED` switched off
 * before its first statement: `onCreateConnection` is awaited once per new
 * connection, ahead of any query on it (kysely 0.29 PostgresDriver
 * `acquireConnection`, which @mikro-orm/postgresql 7.2 hands the option to).
 */
export async function withMigrator<A>(
  url: string,
  options: MigrationOptions,
  body: (migrator: Migrator, orm: MikroORM) => Promise<A>,
): Promise<A> {
  await assertDatabaseExists(url)
  const orm = await MikroORM.init({
    entities: [...options.entities] as EntitySchema[],
    ...driverConnection(url),
    onCreateConnection: async (connection) => {
      await (connection as DatabaseConnection).executeQuery(CompiledQuery.raw(sessionLimits, ['0']))
    },
    namingStrategy: QualyNamingStrategy,
    discovery: { warnWhenNoEntities: false },
    pool: { min: 1, max: 1 },
    extensions: [Migrator],
    migrations: { migrationsList: migrationsIn(options.folder), snapshot: false },
  })
  try {
    return await body(orm.migrator as Migrator, orm)
  } finally {
    await orm.close()
  }
}

export interface MigrationResult {
  applied: number
  elapsed: number
}

/** the names a ledger holds from before `lineage` starts, so from a history it is not part of */
const formerHistory = (executed: readonly string[], lineage: readonly MigrationObject[]) => {
  const first = lineage[0]?.name
  return first === undefined ? [] : executed.filter((name) => name < first)
}

/**
 * Stops at a database that an earlier history built.
 *
 * A lineage can be folded into one new start (docs/architecture/database.md),
 * and that start creates every table. On a database the former history built
 * it would fail on the first of them, with an error about a table and nothing
 * about why; and a start that only validates would call it one migration
 * behind, which it can never catch up with.
 *
 * Names from after this lineage are another matter and are let through: a
 * release finds them on a database a later one has migrated, which is what a
 * rollback runs on.
 */
const assertOneHistory = (
  url: string,
  executed: readonly string[],
  lineage: readonly MigrationObject[],
): void => {
  const former = formerHistory(executed, lineage)
  if (former.length === 0) return
  const target = new URL(url)
  throw new Error(
    `${target.host}${target.pathname} was built by an earlier migration history: its ledger holds ${String(former.length)} migration(s) from before ${lineage[0]!.name}, where this one starts. It cannot be brought forward. Point DATABASE_URL at an empty database, or keep using the release that built it.`,
  )
}

/** the names the ledger holds, or undefined where there is no ledger; writes nothing */
const ledgerOf = async (migrator: Migrator, orm: MikroORM): Promise<string[] | undefined> => {
  const { tableName, schemaName } = migrator.getStorage().getTableName()
  const qualified = schemaName === undefined ? tableName : `${schemaName}.${tableName}`
  const connection = orm.em.getConnection()
  const present = await connection.execute<{ here: string | null }[]>(
    `select to_regclass('${qualified}')::text as here`,
  )
  if (present[0]?.here == null) return undefined
  const executed = await connection.execute<{ name: string }[]>(`select name from ${qualified}`)
  return executed.map((row) => row.name)
}

/**
 * Records the whole lineage as applied, without running any of it.
 *
 * For a database that already holds the schema the lineage builds but has no
 * record of it: one that predates the ledger, or one whose lineage was
 * squashed underneath it. The caller is responsible for having checked that
 * the schema actually matches - this only writes the ledger, and writing it
 * over a database that does not match hides the mismatch instead of fixing it.
 * What the ledger holds of a former history goes with it: the schema is the
 * same, and one history has built it from here on.
 */
export const adoptMigrations = (url: string, options: MigrationOptions): Promise<string[]> =>
  withMigrationLock(url, () =>
    withMigrator(url, options, async (migrator) => {
      const storage = migrator.getStorage()
      await storage.ensureTable()
      const lineage = migrationsIn(options.folder)
      const executed = new Set(await storage.executed())
      for (const name of formerHistory([...executed], lineage)) {
        await storage.unlogMigration({ name })
      }
      const pending = lineage.filter((entry) => !executed.has(entry.name))
      for (const entry of pending) {
        await storage.logMigration({ name: entry.name })
      }
      return pending.map((entry) => entry.name)
    }),
  )

/**
 * How many committed migrations this database has not run yet, read without
 * writing anything.
 *
 * The migrator's own `getPending` reaches `getExecutedMigrations`, which
 * calls `ensureTable` first (@mikro-orm/migrations 7.2.0,
 * MigrationStorage.js:37-38) - so asking the question CREATED the ledger.
 * A validate-only start is the one path whose whole purpose is to leave the
 * database exactly as it found it, and production's default is exactly that
 * path. A database with no ledger has run nothing, which is the answer its
 * absence already gives.
 */
export const pendingMigrations = (url: string, options: MigrationOptions): Promise<number> =>
  withMigrator(url, options, async (migrator, orm) => {
    const lineage = migrationsIn(options.folder)
    const executed = (await ledgerOf(migrator, orm)) ?? []
    assertOneHistory(url, executed, lineage)
    const ran = new Set(executed)
    return lineage.filter((entry) => !ran.has(entry.name)).length
  })

export const runMigrations = async (
  url: string,
  options: MigrationOptions,
): Promise<MigrationResult> => {
  const started = performance.now()
  // the database has to be there before a lock session can be opened on it,
  // and the refusal for a missing one is the one that names DATABASE_URL
  await assertDatabaseExists(url)
  const applied = await withMigrationLock(url, () =>
    withMigrator(url, options, async (migrator, orm) => {
      assertOneHistory(url, (await ledgerOf(migrator, orm)) ?? [], migrationsIn(options.folder))
      return (await migrator.up()).length
    }),
  )
  return { applied, elapsed: Math.round(performance.now() - started) }
}
