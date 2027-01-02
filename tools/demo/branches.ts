import { type ChildProcess, fork } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { deserialize, serialize } from 'node:v8'
import { Pool } from 'pg'

// Parts of the story that have nothing to do with each other, told at once.
//
// A semester is played by calling the product a hundred thousand times, one
// call after another: who did what when is known by when each call ran, so
// nothing else may write beside it. Semesters do not read one another, only
// the school as it stood when they began. So each is given a copy of the
// database as it stands at that point of the story and a process of its own,
// and what it wrote there is brought back when all of them are done.

/** the processes that are playing: all of them go when one of them fails */
const playing = new Set<ChildProcess>()

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`
const literal = (text: string) => `'${text.replaceAll("'", "''")}'`

const databaseOf = (url: string) => new URL(url).pathname.slice(1)
const at = (url: string, database: string) => {
  const other = new URL(url)
  other.pathname = `/${database}`
  return other.toString()
}

/** the same server, outside the database a copy is taken of */
const admin = async <A>(url: string, work: (pool: Pool) => Promise<A>): Promise<A> => {
  const pool = new Pool({ connectionString: at(url, 'postgres'), max: 1 })
  try {
    return await work(pool)
  } finally {
    await pool.end()
  }
}

export interface Branch<A> {
  readonly name: string
  readonly url: string
  /** the first transaction of its own: what was written since is what it did */
  readonly since: string
  readonly done: Promise<A>
}

/** a copy of the database under another name, for somebody to go on from later */
export const copyAs = (url: string, name: string): Promise<void> =>
  admin(url, async (pool) => {
    await pool.query(`create database ${quote(name)} template ${quote(databaseOf(url))}`)
  })

/**
 * Copies the database, which nothing may be connected to, and has `script`
 * play `input` on the copy. What it answers and what it is given are anything
 * a structured clone carries.
 */
export const branch = async <A>(
  url: string,
  name: string,
  script: URL,
  input: unknown,
): Promise<Branch<A>> => {
  const database = `${databaseOf(url)}_${name}`.toLowerCase().replaceAll(/[^a-z0-9_]/g, '_')
  await admin(url, async (pool) => {
    await pool.query(`drop database if exists ${quote(database)} with (force)`)
    await pool.query(`create database ${quote(database)} template ${quote(databaseOf(url))}`)
  })
  const own = at(url, database)
  const pool = new Pool({ connectionString: own, max: 1 })
  const since = (await pool.query<{ id: string }>('select pg_current_xact_id()::text as id'))
    .rows[0]!.id
  await pool.end()
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-demo-branch-'))
  const given = path.join(folder, 'input')
  const answer = path.join(folder, 'answer')
  fs.writeFileSync(given, serialize({ url: own, input }), { mode: 0o600 })
  const done = new Promise<A>((resolve, reject) => {
    const child = fork(script, [given, answer], { stdio: 'inherit' })
    playing.add(child)
    child.once('error', reject)
    child.once('exit', (code) => {
      playing.delete(child)
      if (code !== 0) for (const other of playing) other.kill()
      if (code !== 0)
        reject(new Error(`${name} ended with ${String(code)}; its copy is ${database}`))
      else resolve(deserialize(fs.readFileSync(answer)) as A)
      fs.rmSync(folder, { recursive: true, force: true })
    })
  })
  // said again where it is waited for; until then it is not an accident of this process
  done.catch(() => undefined)
  return { name, url: own, since, done }
}

/** what a branch was given, read by the script that plays it; `answered` is its last act */
export const played = <I>() => {
  const [given, answer] = process.argv.slice(2) as [string, string]
  const { url, input } = deserialize(fs.readFileSync(given)) as { url: string; input: I }
  return {
    url,
    input,
    answered: (what: unknown) => fs.writeFileSync(answer, serialize(what), { mode: 0o600 }),
  }
}

interface Column {
  readonly table: string
  readonly name: string
  readonly type: string
  readonly key: boolean
  /** numbered by the database in the order rows arrive, and named by nothing */
  readonly numbered: boolean
}

/** the lineage, and what every start of the product writes the same */
const NOT_OF_THE_STORY = ['mikro_orm_migrations', 'permissions']

/**
 * Brings back what a branch wrote: every row it made, and every row it
 * changed of those it found. Returns how many it changed, by table, for
 * whoever calls to say whether two branches may have changed the same.
 */
export const bringBack = async (
  pool: Pool,
  { url, since }: Pick<Branch<unknown>, 'url' | 'since'>,
): Promise<ReadonlyMap<string, number>> => {
  const changed = new Map<string, number>()
  const client = await pool.connect()
  try {
    await client.query('create extension if not exists dblink')
    const columns = (
      await client.query<Column>(
        `
        select c.relname as table, a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
               a.attnum = any(k.conkey) as key, a.attidentity = 'a' as numbered
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
          join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          join pg_constraint k on k.conrelid = c.oid and k.contype = 'p'
         where c.relkind = 'r' and a.attgenerated = '' and c.relname <> all($1)
         order by c.relname, a.attnum`,
        [NOT_OF_THE_STORY],
      )
    ).rows
    await client.query('begin')
    // rows come as they were written, references and all
    await client.query('set local session_replication_role = replica')
    const local = new URL(url)
    const connection = `host=localhost port=5432 dbname=${databaseOf(url)} user=${local.username} password=${local.password}`
    for (const table of new Set(columns.map((column) => column.table))) {
      const all = columns.filter((column) => column.table === table)
      const numbered = all.some((column) => column.numbered)
      const own = all.filter((column) => !column.numbered)
      const names = own.map((column) => quote(column.name)).join(', ')
      const keys = own.filter((column) => column.key).map((column) => quote(column.name))
      const rest = own.filter((column) => !column.key).map((column) => quote(column.name))
      const order = numbered
        ? ` order by ${all
            .filter((column) => column.numbered)
            .map((column) => quote(column.name))
            .join(', ')}`
        : ''
      const asked = `select ${names} from ${quote(table)} where xmin::text::bigint >= ${since}${order}`
      const result = await client.query<{ made: boolean; n: string }>(`
        with brought as (
          insert into ${quote(table)} (${names})
          select ${names} from dblink(${literal(connection)}, ${literal(asked)})
            as own(${own.map((column) => `${quote(column.name)} ${column.type}`).join(', ')})
          ${
            numbered
              ? ''
              : `on conflict (${keys.join(', ')}) do ${
                  rest.length === 0
                    ? 'nothing'
                    : `update set ${rest.map((name) => `${name} = excluded.${name}`).join(', ')}`
                }`
          }
          returning xmax = 0 as made)
        select made, count(*) as n from brought group by made`)
      const again = result.rows.find((row) => !row.made)
      if (again !== undefined) changed.set(table, Number(again.n))
    }
    await client.query('commit')
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
  return changed
}

/** the copies are of no use once what they hold is back, and the extension is not the product's */
export const tidyBranches = async (
  url: string,
  branches: readonly Pick<Branch<unknown>, 'url'>[],
): Promise<void> => {
  const pool = new Pool({ connectionString: url, max: 1 })
  await pool.query('drop extension if exists dblink')
  await pool.end()
  await admin(url, async (server) => {
    for (const { url: own } of branches) {
      await server.query(`drop database if exists ${quote(databaseOf(own))} with (force)`)
    }
  })
}
