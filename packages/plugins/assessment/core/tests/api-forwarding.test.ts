import fs from 'node:fs'
import { Schema, type SchemaAST } from 'effect'
import { describe, expect, it } from 'vitest'
import { assessmentApiGroup } from '../src/api.ts'

// Every field the wire accepts has to reach the service.
//
// A payload field the endpoint declares and the handler forgets is the
// quietest bug this boundary can produce: the request succeeds, the caller
// is told it worked, and what they sent is gone. It happened with an
// administrative record's determination - the office said "provincial", the
// handler passed everything except that, and the plan's defaults were stored
// under their name.
//
// What an endpoint accepts is asked of the contract. What its handler does
// with it is read as text, because the failure is a missing line of code and
// text is what a missing line is absent from.

const HANDLERS = new URL('../src/server/http/', import.meta.url)

/** whether there is only one thing this can say */
const settled = (ast: SchemaAST.AST): boolean =>
  ast._tag === 'Literal' ||
  (ast._tag === 'Union' && ast.types.length === 1 && settled(ast.types[0]!))

/**
 * The fields of a payload, those of every shape it may take. One that can only
 * have one value says nothing the endpoint's name does not.
 */
const fieldsOf = (ast: SchemaAST.AST): readonly string[] =>
  ast._tag === 'Union'
    ? ast.types.flatMap(fieldsOf)
    : ast._tag === 'Objects'
      ? ast.propertySignatures.filter(({ type }) => !settled(type)).map(({ name }) => String(name))
      : []

const declared: ReadonlyMap<string, readonly string[]> = new Map(
  Object.values(assessmentApiGroup.endpoints).flatMap(({ identifier, payload }) => {
    const schemas = [...payload.values()].flatMap((one) => one.schemas)
    const fields = new Set(schemas.flatMap((schema: Schema.Top) => fieldsOf(schema.ast)))
    return fields.size === 0 ? [] : [[identifier, [...fields]] as const]
  }),
)

/** the text of every handler, by the endpoint it answers */
const handlers: ReadonlyMap<string, string> = new Map(
  fs
    .readdirSync(HANDLERS)
    .map((file) => fs.readFileSync(new URL(file, HANDLERS), 'utf8'))
    .flatMap((source) =>
      source.split(/^ {2}(?=[A-Za-z]+: Effect\.fn\()/m).flatMap((text) => {
        const name = /^([A-Za-z]+): Effect\.fn\(/.exec(text)?.[1]
        return name === undefined ? [] : [[name, text] as const]
      }),
    ),
)

/**
 * Whether a handler hands the whole payload over rather than picking fields.
 *
 * That form cannot drop anything, so there is nothing to check: the risk is
 * entirely in the picking, where a field is forwarded by being named and
 * forgotten by not being named.
 */
const passesEverything = (body: string): boolean => /(?:\.\.\.|[(,]\s*)payload[,)]/.test(body)

describe('the http boundary', () => {
  it('forwards every payload field its endpoint declares', () => {
    const dropped = [...declared].flatMap(([name, fields]) => {
      const body = handlers.get(name)
      if (body === undefined) return [`${name} has no handler`]
      if (passesEverything(body)) return []
      return fields
        .filter((field) => !body.includes(`payload.${field}`))
        .map((field) => `${name}.${field}`)
    })
    expect(dropped).toEqual([])
  })

  it('reads both sides, so an empty comparison cannot pass for agreement', () => {
    expect(declared.size).toBeGreaterThan(30)
    expect(declared.get('createEntry')).toContain('recognition')
    expect(declared.get('updateItem')).toContain('expectedRevisionId')
    expect(handlers.size).toBeGreaterThan(90)
  })
})
