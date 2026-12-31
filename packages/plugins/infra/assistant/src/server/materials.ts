import { Context, Effect, Layer } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { Plugin } from '@qualy/plugin-kit'
import type { Principal } from '@qualy/rbac-contract'
import { render } from '@qualy/text'
import {
  MaterialDeclarations,
  type DeclaredMaterial,
  type MaterialDefinition,
  type MaterialText,
} from '../capability.ts'
import type { Send } from '../input.ts'
import { Conversations } from './conversations.ts'
import { refuse } from './db.ts'

// What of the product can go along with a message, besides a file
// (docs/architecture/assistant.md, 3.6).

interface BoundMaterial extends Pick<MaterialDefinition, 'icon' | 'label'> {
  readonly ability: string
  readonly read: Effect.Success<MaterialDefinition['read']>
}
export class Materials extends Context.Service<
  Materials,
  /** by the item of the slot it is chosen in, in the order of the plugins */
  ReadonlyMap<string, BoundMaterial>
>()('@qualy/plugin-assistant/Materials') {}

export const compileMaterials = <R>(declared: readonly DeclaredMaterial<R>[]) =>
  Effect.gen(function* () {
    const bound = new Map<string, BoundMaterial>()
    for (const { ability, material } of declared) {
      const { id, icon, label, read } = material
      if (bound.has(id)) return yield* Effect.die(new Error(`${id} is declared twice`))
      bound.set(id, { ability, icon, label, read: yield* read })
    }
    return bound
  })

export const materialsProvider = Plugin.provideExtension(MaterialDeclarations, {
  compile: (declared) =>
    Layer.effect(Materials, compileMaterials(declared.map(({ value }) => value))),
})

/** those this reader can use now */
const openTo = Effect.fnUntraced(function* (as: Principal, locale: SupportedLocale) {
  const abilities = yield* (yield* Conversations).usable(as, locale)
  return [...(yield* Materials)].filter(([, { ability }]) =>
    abilities.some(({ code }) => code === ability),
  )
})

/** what can go along with a message, for the menu it is chosen from */
export const materialsFor = Effect.fn('Assistant.materials')(function* (
  as: Principal,
  locale: SupportedLocale,
) {
  return (yield* openTo(as, locale)).map(([id, { icon, label }]) => ({
    id: id as MaterialDefinition['id'],
    icon,
    label: render(label, { locale }),
  }))
})

export interface Brought extends MaterialText {
  readonly icon: string
  /** as what it was chosen, and in which window */
  readonly from: string
  readonly id: string
}
/**
 * The texts of what was chosen to go along. Whoever sends it saw it there a
 * moment ago: that some of it is not there for them now is said, rather than
 * a message sent that leaves it out.
 */
export const broughtBy = Effect.fn('Assistant.brought')(function* (
  as: Principal,
  locale: SupportedLocale,
  chosen: NonNullable<Send['materials']>,
) {
  if (!chosen.length) return []
  const open = new Map(yield* openTo(as, locale))
  const read = yield* Effect.forEach(
    [...new Set(chosen.map(({ from }) => from))],
    Effect.fnUntraced(function* (from) {
      const material = open.get(from)
      const wanted = chosen.filter((one) => one.from === from)
      const texts = material
        ? yield* material
            .read(wanted, { principal: as, locale })
            .pipe(Effect.catch(() => refuse('attachment')))
        : []
      if (!material || texts.length < wanted.length) return yield* refuse('attachment')
      const { icon } = material
      return texts.map((one, at): Brought => ({ ...one, icon, from, id: wanted[at]!.id }))
    }),
  )
  return read.flat()
})
