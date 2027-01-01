import { Schema as S } from 'effect'
import { Tool } from 'effect/ai'
import { describe, expect, it } from 'vitest'
import { alwaysAsked, compileFeatures } from '@qualy/plugin-llm/plugin'
import { literal } from '@qualy/text'
import {
  Assistant,
  LIMITS,
  compileAbilities,
  type AbilityOptions,
  type AbilityTools,
} from '../src/capability.ts'
import { assistantFeature } from '../src/index.ts'
import { rooms, roomTools } from './support/rooms.ts'

/** what a feature carries, which only its owner reads */
const carried = <T>(feature: object) => (feature as { value: T }).value
const booking = carried<AbilityTools>(roomTools)

const said = { doing: literal('x'), label: literal('x') }
const plain = (
  code: string,
  overrides: Partial<AbilityOptions<string>> = {},
): AbilityOptions<string> => ({
  code,
  name: literal(code),
  permission: 'llm.tenant.manage',
  purpose: { id: `${code}.purpose`, label: literal('x') },
  data: [{ id: `${code}.data`, label: literal('x'), class: 'synthetic' }],
  objects: [],
  operations: {},
  guide: 'Nothing to know.',
  offers: literal('x'),
  ...overrides,
})
/** an ability with one tool that reads, or with those given */
const ability = (
  code: string,
  overrides: Partial<AbilityOptions<string>> = {},
  names: readonly string[] = [`read_${code.replace(/\W/g, '_')}`],
  about?: string,
) => {
  const declared = Assistant.capability(plain(code, overrides))
  const tools = Object.fromEntries(
    names.map((name) => [
      name,
      declared.read({
        name,
        description: 'Reads.',
        parameters: {},
        result: S.Struct({}),
        ...(about === undefined ? {} : { object: about }),
        say: () => said,
      }),
    ]),
  )
  return { ability: declared.ability, tools }
}
const refusal = (...all: Parameters<typeof compileAbilities>[0]) => {
  try {
    compileAbilities(all)
  } catch (error) {
    return (error as Error).message.replace('assistant abilities: ', '')
  }
  return null
}

describe('an ability of the assistant', () => {
  it('is one declaration, of which the gateway gets its half', () => {
    const catalog = compileFeatures([assistantFeature, carried(rooms)])
    const declared = catalog.find((item) => item.code === 'rooms.booking')
    expect(declared).toEqual(rooms.ability.declaration)
    expect(declared).toMatchObject({
      kind: 'conversation',
      operations: [
        { id: 'rooms.booking.book', reach: 'own' },
        { id: 'rooms.booking.move', reach: 'own' },
        { id: 'rooms.booking.release', reach: 'own', undo: null },
        { id: 'rooms.booking.invite', reach: 'shared' },
      ],
    })
    // the guide and the words are the assistant's; no institution is asked about them
    expect(declared).not.toHaveProperty('guide')
    expect(declared).not.toHaveProperty('objects')
    // whether somebody is asked each time follows from what the operation does
    if (declared?.kind !== 'conversation') throw new Error('not a conversation ability')
    expect(declared.operations.filter(alwaysAsked).map(({ id }) => id)).toEqual([
      'rooms.booking.release',
      'rooms.booking.invite',
    ])
  })

  it('has tools a model can read, with the platform’s own parameters on what changes things', () => {
    const { tools, objects } = compileAbilities([booking])
    expect([...tools.keys()]).toEqual([
      'search_rooms',
      'read_booking',
      'book_room',
      'book_rooms',
      'move_booking',
      'release_booking',
      'invite_guests',
    ])
    expect(objects.get('booking')).toBe('rooms.booking')
    const parameters = (name: string) =>
      Tool.getJsonSchema(tools.get(name)!.definition.tool) as {
        properties: Record<string, { description?: string }>
        required: string[]
      }
    expect(Object.keys(parameters('search_rooms').properties)).toEqual(['query'])
    const book = parameters('book_room')
    expect(Object.keys(book.properties)).toEqual(['room', 'time', 'note', 'replaces', 'remaining'])
    expect(book.required).toEqual(['room', 'time', 'note'])
    expect(JSON.stringify(book.properties.note)).toContain('for the person')
  })

  it('may not take the platform’s place', () => {
    const named = (name: string) => () =>
      rooms.operation('book', {
        name: 'book_again',
        description: 'x',
        parameters: { [name]: S.String },
        result: S.Struct({}),
        object: 'booking',
        card: S.Struct({}),
        facts: () => [],
        say: () => said,
      })
    expect(named('note')).toThrow('names a parameter "note"')
    expect(named('replaces')).toThrow('names a parameter "replaces"')
    expect(named('remaining')).toThrow('names a parameter "remaining"')
    expect(refusal(ability('one.a', {}, ['ask_user']))).toContain('a tool "ask_user" already')
    expect(refusal(ability('one.a', { guide: 'First use ask_user.' }))).toContain(
      'speaks of ask_user',
    )
  })

  it.each([
    ['a tool of the same name', [ability('one.a', {}, ['x']), ability('two.b', {}, ['x'])]],
    ['tools given twice', [ability('one.a'), ability('one.a', {}, ['y'])]],
    ['no tools', [ability('one.a', {}, [])]],
    [
      'more tools than a model should choose from',
      [
        ability(
          'one.a',
          {},
          Array.from({ length: LIMITS.tools + 1 }, (_, i) => `t${i}`),
        ),
      ],
    ],
    ['a name a provider refuses', [ability('one.a', {}, ['Read One'])]],
    ['no guide', [ability('one.a', { guide: ' ' })]],
    ['a guide too long', [ability('one.a', { guide: 'x'.repeat(LIMITS.guideBytes + 1) })]],
    [
      'more to go on with than is read at a glance',
      [
        ability('one.a', {
          after: {
            book: Array.from({ length: LIMITS.after + 1 }, () => ({
              icon: 'x',
              label: literal('x'),
            })),
          },
        }),
      ],
    ],
    ['an object of no ability', [ability('one.a', {}, ['x'], 'desk')]],
    [
      'an object of two abilities',
      ['one.a', 'two.b'].map((code) => ability(code, { objects: ['desk'] })),
    ],
    [
      'an operation nothing carries out',
      [
        ability('one.a', {
          operations: { drop: { label: literal('x'), undo: null, reach: 'own' } },
        }),
      ],
    ],
  ])('is refused before anything runs: %s', (_, all) => {
    expect(refusal(...all)).toMatch(/\S/)
  })

  it('may be about what belongs to another ability', () => {
    const desks = ability('desks.a', { objects: ['desk'] })
    expect(refusal(desks, ability('plans.b', {}, ['plan_desk'], 'desk'))).toBeNull()
  })

  const reading = (
    description: string,
    parameters: Record<string, S.Codec<unknown, unknown>> = {},
  ) => {
    const declared = Assistant.capability(plain('one.a'))
    const x = declared.read({
      name: 'x',
      description,
      parameters,
      result: S.Struct({}),
      say: () => said,
    })
    return { ability: declared.ability, tools: { x } }
  }

  // a model gives "4" for the number, whatever it is told
  it('takes no parameter that may be a number or one of some words', () => {
    const refused = (parameter: S.Codec<unknown, unknown>) =>
      refusal(reading('Reads.', { in: S.Struct({ it: S.optional(parameter) }) }))
    expect(refused(S.Union([S.Literal('any'), S.Int]))).toContain('only ever given words')
    expect(refused(S.Number)).toContain('only ever given words')
    expect(refused(S.Int)).toBeNull()
    expect(refused(S.NullOr(S.Finite))).toBeNull()
    expect(refused(S.Union([S.String, S.Finite]))).toBeNull()
  })

  it('counts what a description says in bytes', () => {
    const described = (description: string) => reading(description)
    expect(refusal(described('字'.repeat(LIMITS.descriptionBytes / 3)))).toBeNull()
    expect(refusal(described('字'.repeat(LIMITS.descriptionBytes / 3 + 1)))).toContain('described')
    expect(refusal(described(''))).toContain('described')
  })
})
