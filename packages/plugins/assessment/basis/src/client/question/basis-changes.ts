import type { QuestionChange } from '@qualy/plugin-assessment/surfaces'
import { type KeptBasis, type PointKind } from '../../question/words.ts'
import { clausesNamed } from '../charter/clause-names.ts'
import { labelled } from '../kit/edition-name.ts'
import { kindWords } from '../points/point-words.ts'
import * as m from '#messages'

// What is different of what a question goes by between two versions of it. A
// version keeps it in the words it had then, and the page as it holds it
// says the same of each: both are read alike.

interface Told {
  readonly clauses: readonly (Pick<
    KeptBasis['clauses'][number],
    'id' | 'key' | 'label' | 'path' | 'seat' | 'origin' | 'charterId' | 'charter' | 'open'
  > & { readonly edition: { readonly number: number; readonly label: string | null } })[]
  readonly dictionaries: readonly {
    readonly id: string
    readonly name: string
    readonly editionId: string
    readonly number?: number
    readonly label?: string | null
    readonly edition?: { readonly number: number; readonly label: string | null }
  }[]
  readonly points: readonly {
    readonly id?: string | undefined
    readonly kind: PointKind
    readonly text: string
  }[]
}

const NOTHING: Told = { clauses: [], dictionaries: [], points: [] }

const calledIn = ({ edition, number = 0, label = null }: Told['dictionaries'][number]): string =>
  labelled(edition ?? { number, label })

const clauseChanges = (was: Told, now: Told): readonly QuestionChange[] => {
  const byCharter = (told: Told) =>
    new Map(
      [...new Set(told.clauses.map(({ charterId }) => charterId))].map((id) => [
        id,
        told.clauses.filter((clause) => clause.charterId === id),
      ]),
    )
  const [then, since] = [byCharter(was), byCharter(now)]
  return [...new Set([...since.keys(), ...then.keys()])].flatMap(
    (id): readonly QuestionChange[] => {
      const [old = [], own = []] = [then.get(id), since.get(id)]
      const title = (own[0] ?? old[0])!.charter
      const name = m.change_clauses({ title })
      if (old.length === 0) return [{ kind: 'added', name, to: clausesNamed(own) }]
      if (own.length === 0) return [{ kind: 'removed', name, from: clausesNamed(old) }]
      const keys = (clauses: typeof own) => clauses.map(({ key }) => key).join(' ')
      const [from, to] = [labelled(old[0]!.edition), labelled(own[0]!.edition)]
      const [opened, open] = [old, own].map((clauses) => clauses.some((one) => one.open))
      return [
        ...(keys(old) === keys(own)
          ? []
          : [{ kind: 'changed' as const, name, from: clausesNamed(old), to: clausesNamed(own) }]),
        // all of a charter is gone by in one edition of it
        ...(from === to
          ? []
          : [{ kind: 'changed' as const, name: m.change_edition({ title }), from, to }]),
        ...(opened === open
          ? []
          : [
              {
                kind: 'changed' as const,
                name: m.change_scope({ title }),
                from: (opened ? m.cite_scopeWhole : m.cite_scopeClauses)(),
                to: (open ? m.cite_scopeWhole : m.cite_scopeClauses)(),
              },
            ]),
      ]
    },
  )
}

const dictionaryChanges = (was: Told, now: Told): readonly QuestionChange[] => {
  const nameOf = (name: string) => m.change_dictionary({ name })
  const before = new Map(was.dictionaries.map((one) => [one.id, one]))
  const after = new Set(now.dictionaries.map(({ id }) => id))
  return [
    ...now.dictionaries.flatMap((one): readonly QuestionChange[] => {
      const old = before.get(one.id)
      if (old === undefined) return [{ kind: 'added', name: nameOf(one.name) }]
      return old.editionId === one.editionId
        ? []
        : [{ kind: 'changed', name: nameOf(one.name), from: calledIn(old), to: calledIn(one) }]
    }),
    ...was.dictionaries.flatMap((one): readonly QuestionChange[] =>
      after.has(one.id) ? [] : [{ kind: 'removed', name: nameOf(one.name) }],
    ),
  ]
}

const pointChanges = (was: Told, now: Told): readonly QuestionChange[] => {
  // one that was put back is noted anew: the same words are the same point
  const old = was.points.map((point) => ({ point, met: false }))
  const news: QuestionChange[] = []
  const left = now.points.filter((point) => {
    const same = old.find(
      (one) => !one.met && one.point.kind === point.kind && one.point.text === point.text,
    )
    if (same !== undefined) same.met = true
    return same === undefined
  })
  for (const point of left) {
    const one = old.find(
      (each) => !each.met && point.id !== undefined && each.point.id === point.id,
    )
    if (one !== undefined) one.met = true
    news.push(
      one === undefined
        ? { kind: 'added', name: m.change_point({ kind: kindWords(point.kind) }), to: point.text }
        : one.point.kind === point.kind
          ? {
              kind: 'changed',
              name: m.change_point({ kind: kindWords(point.kind) }),
              from: one.point.text,
              to: point.text,
            }
          : {
              kind: 'changed',
              name: point.text,
              from: kindWords(one.point.kind),
              to: kindWords(point.kind),
            },
    )
  }
  const gone = old.flatMap(({ point, met }): readonly QuestionChange[] =>
    met
      ? []
      : [
          {
            kind: 'removed',
            name: m.change_point({ kind: kindWords(point.kind) }),
            from: point.text,
          },
        ],
  )
  const moved =
    news.length + gone.length === 0 &&
    was.points.map(({ text }) => text).join('\n') !== now.points.map(({ text }) => text).join('\n')
  return [
    ...news,
    ...gone,
    ...(moved ? [{ kind: 'changed' as const, name: m.change_pointOrder() }] : []),
  ]
}

export const basisChanges = (was: unknown, now: unknown): readonly QuestionChange[] => {
  const [before, after] = [was, now].map((told) => (told ?? NOTHING) as Told) as [Told, Told]
  return [
    ...clauseChanges(before, after),
    ...dictionaryChanges(before, after),
    ...pointChanges(before, after),
  ]
}
