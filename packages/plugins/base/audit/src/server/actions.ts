import type { AuditChange } from '@qualy/audit-contract/action'
import type { RegisteredAuditAction } from '@qualy/audit-contract/effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { render } from '@qualy/text'

// What the declared actions say of the events recorded under them, in the
// language of whoever reads: their names, the part of the product they belong
// to, and what an event changed.

/** a field that was changed, by the name people know it by; what it was and is where that was kept */
export interface ChangeSaid {
  readonly name: string
  readonly from: string | null
  readonly to: string | null
}

const isChange = (one: unknown): one is AuditChange =>
  typeof one === 'object' && one !== null && typeof (one as { field?: unknown }).field === 'string'

export const wordsOf = (catalog: readonly RegisteredAuditAction[], locale: SupportedLocale) => {
  const byCode = new Map(catalog.map(({ action }) => [action.code, action]))
  const areas = new Map(catalog.map(({ action: { area } }) => [area.id, area]))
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
        return changes.filter(isChange).map(({ field, from, to }) => ({
          name: called(field),
          from,
          to,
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
