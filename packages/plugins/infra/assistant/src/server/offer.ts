import type { SupportedLocale } from '@qualy/i18n-contract'
import { render, type Text } from '@qualy/text'
import { operationId, type AbilityCatalog, type Ask } from '../capability.ts'
import type { Entry, Offer } from '../view.ts'
import type { Standing } from './transcript.ts'

// What somebody can have done by pressing it: where nothing has been said
// yet (here.ts), and once something was done.

export const offerOf = (
  ability: string | null,
  { icon, label, says = label, hint, fill, wants, material }: Ask,
  locale: SupportedLocale,
  due = false,
): Offer => {
  const say = (words: Text) => render(words, { locale })
  return {
    ability,
    icon,
    label: say(label),
    says: say(says),
    hint: hint ? say(hint) : null,
    write: fill || wants ? { fill: fill ? say(fill) : '', wants: wants ? say(wants) : null } : null,
    material: material ? { from: material.from, act: say(material.act) } : null,
    due,
  }
}

/**
 * What is worth doing now: as the ability whose change was done last says.
 * Only right after it, before they write again, and never beside something
 * that still waits for them.
 */
export const nextAfter = (
  entries: readonly Entry[],
  changes: readonly {
    readonly number: number
    readonly ability: string
    readonly operation: string
  }[],
  catalog: Pick<AbilityCatalog, 'abilities'>,
  standing: ReadonlyMap<string, Standing>,
  locale: SupportedLocale,
): readonly Offer[] => {
  const cards = entries.flatMap((entry) => (entry.kind === 'change' ? [entry] : []))
  if (cards.some(({ status }) => status === 'pending')) return []
  const since = entries.findLastIndex(({ kind }) => kind === 'user')
  const last = entries
    .slice(since + 1)
    .findLast((entry) => entry.kind === 'change' && entry.status === 'done')
  const change =
    last?.kind === 'change' ? changes.find(({ number }) => number === last.change) : undefined
  if (!change || !standing.get(change.ability)?.usable) return []
  const { after = {} } = catalog.abilities.get(change.ability) ?? {}
  return Object.entries(after)
    .filter(([id]) => operationId(change.ability, id) === change.operation)
    .flatMap(([, asks]) => asks ?? [])
    .map((ask) => offerOf(change.ability, ask, locale))
}
