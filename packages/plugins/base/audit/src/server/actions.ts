import type { AuditChange } from '@qualy/audit-contract/action'
import type { RegisteredAuditAction } from '@qualy/audit-contract/effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { render, type Text, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// What the declared actions say of the events recorded under them, in the
// language of whoever reads: their names, the part of the product they belong
// to, and what an event changed.

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

/** a field that was changed, by the name people know it by; what it was and is where that was kept */
export interface ChangeSaid {
  readonly name: string
  readonly from: string | null
  readonly to: string | null
}

const isChange = (one: unknown): one is AuditChange =>
  typeof one === 'object' && one !== null && typeof (one as { field?: unknown }).field === 'string'

export const wordsOf = (
  catalog: readonly RegisteredAuditAction[],
  locale: SupportedLocale,
  /** the zone of whoever reads, whose calendar a day is said by */
  zone: string,
) => {
  const byCode = new Map(catalog.map(({ action }) => [action.code, action]))
  const areas = new Map(catalog.map(({ action: { area } }) => [area.id, area]))
  /** the product's own words for something, which may be gone since it was recorded */
  const worded = (said: Text) => {
    try {
      return render(said, { locale })
    } catch {
      return said.kind === 'message' ? said.ref.key : ''
    }
  }
  const dayWord = (at: string) =>
    new Intl.DateTimeFormat(locale, { timeZone: zone, dateStyle: 'long' }).format(new Date(at))
  const sideOf = (side: AuditChange['from']) =>
    side === null || typeof side === 'string'
      ? side
      : side.kind === 'day'
        ? dayWord(side.at)
        : worded(side)
  return {
    /** null for a code no loaded plugin declares any more */
    nameOf: (code: string): string | null => {
      const action = byCode.get(code)
      return action === undefined ? null : render(action.name, { locale })
    },
    areaOf: (code: string): string | null => byCode.get(code)?.area.id ?? null,
    areas: [...areas.values()]
      .toSorted((one, other) => one.order - other.order)
      .map(({ id, name }) => ({ id, name: render(name, { locale }) })),
    /** every action of an area, or of whatever acts on one of these kinds */
    codesIn: (area: string | undefined, kinds: readonly string[]): readonly string[] =>
      catalog
        .filter(
          ({ action }) =>
            (area === undefined || action.area.id === area) &&
            (kinds.length === 0 || (action.target !== undefined && kinds.includes(action.target))),
        )
        .map(({ action }) => action.code),
    /** what an event says it changed */
    changesOf: (
      code: string,
      details: Readonly<Record<string, unknown>>,
    ): readonly ChangeSaid[] => {
      const fields = byCode.get(code)?.fields
      const called = (field: string) => {
        const name = fields?.[field]
        return name === undefined ? field : render(name, { locale })
      }
      const { changes, fields: named } = details
      if (Array.isArray(changes)) {
        // things added to one rule, or taken from it, one after another: said
        // of the rule once, with all of them
        const said: { field: string; from: string | null; to: string[] }[] = []
        for (const { field, ...sides } of changes.filter(isChange)) {
          const [from, to] = [sideOf(sides.from), sideOf(sides.to)]
          const last = said.at(-1)
          if (last?.field === field && from === null && last.from === null && to !== null) {
            last.to.push(to)
          } else said.push({ field, from, to: to === null ? [] : [to] })
        }
        const between = render(text(m.change_between), { locale })
        return said.map(({ field, from, to }) => ({
          name: called(field),
          from,
          to: to.length === 0 ? null : to.join(between),
        }))
      }
      return Array.isArray(named)
        ? named
            .filter((one): one is string => typeof one === 'string')
            .map((field) => ({ name: called(field), from: null, to: null }))
        : []
    },
  }
}

export type ActionWords = ReturnType<typeof wordsOf>
