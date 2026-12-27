import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { walkSources } from '../lib/walk.ts'

// An alias that swallows a column.
//
// MikroORM turns the rows a Kysely query answers back into property names by
// a map of field names, and into that map goes, for every aliased table,
// `<alias>_<field>` as well (@mikro-orm/sql plugin/transformer.js,
// `buildFieldToPropertyMap`). A unit joined with the one over it as `parent`
// therefore had its own `parent_id` taken for the parent's `id` and written
// over the row's: the recycle bin listed every unit under its parent's id, and
// putting one back asked for the wrong one. Nothing fails - the row has an id,
// and it is a real one - so the shape is refused here, over the source.

const ROOT = path.resolve(import.meta.dirname, '../..')

const snake = (name: string) => name.replace(/[A-Z]/g, (one) => `_${one.toLowerCase()}`)
const camel = (name: string) => name.replace(/_([a-z])/g, (_, one: string) => one.toUpperCase())

interface Field {
  readonly fieldName?: string
  readonly joinColumns?: readonly string[]
}
interface Entity {
  readonly meta?: { readonly className?: string; readonly properties?: Record<string, Field> }
}

/** every entity of the product, with the columns it is stored in */
const columnsOf = async () => {
  const found = new Map<string, ReadonlySet<string>>()
  for (const file of walkSources(path.join(ROOT, 'packages/plugins'))) {
    if (!/\/src\/db\/.*entities/.test(file)) continue
    const values: unknown[] = Object.values((await import(file)) as Record<string, unknown>)
    for (const value of values.flat() as Entity[]) {
      const { className, properties } = value?.meta ?? {}
      if (className === undefined || properties === undefined) continue
      const columns = Object.entries(properties).map(
        ([name, field]) => field.fieldName ?? field.joinColumns?.[0] ?? snake(name),
      )
      found.set(className, new Set(columns))
    }
  }
  return found
}

const swallowed = (source: string, columns: ReadonlyMap<string, ReadonlySet<string>>) => {
  const all = new Set([...columns.values()].flatMap((of) => [...of]))
  return [...source.matchAll(/'([A-Z][A-Za-z]+) as ([a-z][A-Za-z0-9_]*)'/g)].flatMap((hit) =>
    [...(columns.get(hit[1]!) ?? [])]
      .map((column) => `${hit[2]!}_${column}`)
      .filter(
        (column) =>
          all.has(column) &&
          // read anywhere in the file under its own name: which statement it
          // is in is not worth a parser, and another alias costs nothing
          new RegExp(`'(?:[A-Za-z0-9_]+\\.)?${camel(column)}'`).test(source),
      )
      .map((column) => `'${hit[1]!} as ${hit[2]!}' swallows ${column}`),
  )
}

describe('the names tables are joined under', () => {
  it('knows the case it is here for', async () => {
    const columns = await columnsOf()
    expect(columns.get('OrgNode')?.has('parent_id')).toBe(true)
    expect(swallowed(`k.leftJoin('OrgNode as parent').select('n.parentId')`, columns)).toEqual([
      "'OrgNode as parent' swallows parent_id",
    ])
    expect(swallowed(`k.leftJoin('OrgNode as above').select('n.parentId')`, columns)).toEqual([])
  })

  it('takes no column of another table for its own', async () => {
    const columns = await columnsOf()
    const offenders: string[] = []
    for (const file of walkSources(path.join(ROOT, 'packages'))) {
      if (/\/(?:tests|client)\//.test(file)) continue
      for (const one of swallowed(fs.readFileSync(file, 'utf8'), columns)) {
        offenders.push(`${path.relative(ROOT, file)}: ${one}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
