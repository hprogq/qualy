import { Context, Effect, Exit, Layer } from 'effect'
import { describe, expect, it } from 'vitest'
import { literal } from '@qualy/text'
import { compileObjects, UiObjects, type ObjectDeclaration } from '../src/objects.ts'

// What a thing on a page is called, asked of whoever owns it.

const ID = '0199a0b0-0000-7000-8000-000000000001'
const OTHER = '0199a0b0-0000-7000-8000-000000000002'
const reader = {
  principal: { tenantId: 't', userId: 'u', sessionId: 's' },
  locale: 'zh-CN',
} as const

class Shelf extends Context.Service<Shelf, ReadonlyMap<string, string>>()('test/Shelf') {}
const book = (more: Partial<ObjectDeclaration<Shelf>> = {}): ObjectDeclaration<Shelf> => ({
  type: 'library.book',
  label: literal('Book'),
  icon: 'book-a',
  bind: Effect.map(Shelf, (shelf) => (id, { principal }) => {
    const name = shelf.get(id)
    if (principal.userId !== 'u') return Effect.fail('not theirs')
    return Effect.succeed(name === undefined ? undefined : { name })
  }),
  ...more,
})
const over = (...declared: readonly ObjectDeclaration<Shelf>[]) =>
  compileObjects(
    declared.map((value, at) => ({ pluginId: `@qualy/plugin-${String(at)}`, value })),
  ).pipe(Layer.provide(Layer.succeed(Shelf, new Map([[ID, 'On rooms']]))))
const ask = <A, E>(
  declared: readonly ObjectDeclaration<Shelf>[],
  what: (objects: UiObjects['Service']) => Effect.Effect<A, E>,
) => Effect.runPromise(Effect.flatMap(UiObjects, what).pipe(Effect.provide(over(...declared))))

describe('the kinds of thing there are pages about', () => {
  it('are said once, in the words of the plugin that owns them', async () => {
    const [kind] = await ask([book({ person: true })], ({ kinds }) =>
      Effect.succeed([...kinds.values()]),
    )
    expect(kind).toEqual({
      type: 'library.book',
      label: literal('Book'),
      icon: 'book-a',
      person: true,
    })
  })

  it('has one of them called by its name, for somebody who may see it', async () => {
    const at = { type: 'library.book', id: ID }
    await ask([book()], ({ glance }) =>
      Effect.gen(function* () {
        expect(yield* glance(at, reader)).toEqual({ name: 'On rooms' })
        // one that is not there, one that is not theirs, and what nobody owns are all the same
        expect(yield* glance({ ...at, id: OTHER }, reader)).toBeUndefined()
        const stranger = { ...reader, principal: { ...reader.principal, userId: 'v' } }
        expect(yield* glance(at, stranger)).toBeUndefined()
        expect(yield* glance({ type: 'library.shelf', id: ID }, reader)).toBeUndefined()
      }),
    )
  })

  it('does not ask for what no address of the product can name', async () => {
    const asked: string[] = []
    const heard = book({
      bind: Effect.succeed((id) => Effect.sync(() => void asked.push(id))),
    })
    await ask([heard], ({ glance }) =>
      Effect.forEach(['', "1' or '1'='1", ID.slice(1), ID], (id) =>
        glance({ type: 'library.book', id }, reader),
      ),
    )
    expect(asked).toEqual([ID])
  })

  it('goes without a name where reading it breaks', async () => {
    const broken = book({ bind: Effect.succeed(() => Effect.die(new Error('no such column'))) })
    expect(
      await ask([broken], ({ glance }) => glance({ type: 'library.book', id: ID }, reader)),
    ).toBeUndefined()
  })

  it.each([
    ['two plugins declare the same one', [book(), book()]],
    ['its name could not stand in an address', [book({ type: 'Library Book' })]],
  ])('are refused before anything runs where %s', async (_, declared) => {
    const built = await Effect.runPromise(
      Effect.exit(Effect.scoped(Layer.build(over(...declared)))),
    )
    expect(Exit.isFailure(built)).toBe(true)
  })
})
