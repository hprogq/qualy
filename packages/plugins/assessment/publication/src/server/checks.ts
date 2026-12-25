import { Effect } from 'effect'
import { pageWindow } from '@qualy/api-kit/schema'
import type { ScoringUnavailable } from '@qualy/plugin-assessment/errors'
import type { ScoringRuntimeCatalog } from '@qualy/plugin-assessment/plugin'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  type Compared,
  type Comparison,
  comparisonOf,
  type RuleChange,
  ruleChangesOf,
  type Side,
} from '../compare.ts'
import type { FrozenRound } from '../content.ts'
import type { PublicationNotFound } from '../errors.ts'
import { tiesIn } from '../paper.ts'
import { previousOf, type Services } from './common.ts'
import {
  itemAmountsOf,
  lastCheckOf,
  type PublicationContentRow,
  type Uncounted,
  uncountedPage,
} from './db.ts'
import type { Page } from './reading.ts'

// What whoever publishes looks over before others see it, and what has
// happened since: the claims that count for nothing because nobody decided
// them, who shares a place, how it lies beside the one before it and beside
// the round as it is now. None of it stands in the way (§32.117 ⑥).

type Known = PublicationNotFound | AccessDenied

export interface Sums {
  readonly people: number
  readonly up: number
  readonly down: number
}

export interface Checks {
  readonly uncounted: { readonly reviewing: number; readonly unsent: number }
  readonly ties: { readonly people: number; readonly groups: number }
  readonly previous:
    | (Sums & { readonly id: string; readonly name: string; readonly rules: readonly RuleChange[] })
    | null
  /** the last time it was held against the record of the round; null where nobody did */
  readonly checked: { readonly at: number; readonly fine: boolean } | null
}

export interface Since extends Sums {
  /** when the round was looked at */
  readonly at: number
  readonly rules: readonly RuleChange[]
}

export interface UncountedRow extends Uncounted {
  readonly displayName: string
  readonly unit: string | null
  readonly itemTitle: string
  /** when it was last written to */
  readonly savedAt: number | null
}

/** people who share a place among everybody */
export interface Tie {
  readonly place: number
  readonly total: number
  readonly people: readonly { readonly name: string; readonly unit: string | null }[]
}

export interface Checking {
  readonly checks: (tenantId: string, id: string, as: Principal) => Effect.Effect<Checks, Known>
  /** the same beside the round as it is now, which takes reading all of it */
  readonly since: (
    tenantId: string,
    id: string,
    as: Principal,
  ) => Effect.Effect<Since, Known | ScoringUnavailable, ScoringRuntimeCatalog>
  readonly uncounted: (
    tenantId: string,
    id: string,
    page: { readonly page: number; readonly limit: number },
    as: Principal,
  ) => Effect.Effect<Page<UncountedRow>, Known>
  readonly ties: (
    tenantId: string,
    id: string,
    page: { readonly page: number; readonly limit: number },
    as: Principal,
  ) => Effect.Effect<Page<Tie>, Known>
  readonly differences: (
    tenantId: string,
    id: string,
    against: 'previous' | 'now',
    page: { readonly page: number; readonly limit: number },
    as: Principal,
  ) => Effect.Effect<
    Page<Compared> & { readonly titles: ReadonlyMap<string, string> },
    Known | ScoringUnavailable,
    ScoringRuntimeCatalog
  >
}

export const checkingOf = ({
  withDb,
  history,
  requirePublisher,
  find,
  standings,
  sheetFor,
  roundNow,
}: Services): Checking => {
  const known = Effect.fnUntraced(function* (tenantId: string, id: string, as: Principal) {
    const publication = yield* find(tenantId, id)
    yield* requirePublisher(tenantId, publication.batchId, as)
    return publication
  })

  /** a publication as one of two that are compared */
  const sideOf = Effect.fnUntraced(function* (
    tenantId: string,
    publication: Pick<PublicationContentRow, 'id' | 'contentHash'>,
  ) {
    const sheet = yield* sheetFor(tenantId, publication)
    const amounts = yield* withDb(
      itemAmountsOf(
        tenantId,
        publication.id,
        sheet.people.map(({ id }) => id),
      ),
    )
    return {
      sheet,
      items: new Map(
        sheet.people.map(({ id, participantId }) => [participantId, amounts.get(id) ?? {}]),
      ),
    } satisfies Side
  })

  /** it beside the round as it is now; nothing has changed where there is no such round any more */
  const besideNow = Effect.fnUntraced(function* (
    tenantId: string,
    publication: PublicationContentRow,
  ) {
    const side = yield* sideOf(tenantId, publication)
    const now = yield* roundNow(tenantId, publication.batchId)
    const other = now ?? { at: publication.asOf, round: publication.round, side }
    return {
      ...other,
      rules: ruleChangesOf(publication.round, other.round),
      comparison: comparisonOf(side, other.side, tiesIn(publication.round, publication.audience)),
    }
  })

  /** the one before it, and it beside that; null for the first of a round */
  const besidePrevious = Effect.fnUntraced(function* (
    tenantId: string,
    publication: PublicationContentRow,
  ) {
    const { publications, of } = yield* standings(tenantId, publication.batchId)
    const previous = previousOf(publications, of, publication.id)
    if (previous === undefined) return null
    const before = yield* find(tenantId, previous.id)
    return {
      id: before.id,
      name: before.name,
      round: before.round,
      rules: ruleChangesOf(before.round, publication.round),
      comparison: comparisonOf(
        yield* sideOf(tenantId, before),
        yield* sideOf(tenantId, publication),
        tiesIn(publication.round, publication.audience),
      ),
    }
  })

  const sums = ({ people, up, down }: Comparison): Sums => ({ people: people.length, up, down })

  return {
    checks: Effect.fn('Publications.checks')(function* (tenantId, id, as) {
      const publication = yield* known(tenantId, id, as)
      const { round, audience } = publication
      const sheet = yield* sheetFor(tenantId, publication)
      const shared = sheet.shared(tiesIn(round, audience))
      const previous = yield* besidePrevious(tenantId, publication)
      const { undecided: reviewing, unsent } = round.figures.claims
      return {
        uncounted: { reviewing, unsent },
        ties: {
          people: shared.reduce((sum, { length }) => sum + length, 0),
          groups: shared.length,
        },
        previous:
          previous === null
            ? null
            : {
                id: previous.id,
                name: previous.name,
                rules: previous.rules,
                ...sums(previous.comparison),
              },
        checked: yield* withDb(lastCheckOf(tenantId, id)),
      }
    }),

    since: Effect.fn('Publications.since')(function* (tenantId, id, as) {
      const { at, rules, comparison } = yield* besideNow(tenantId, yield* known(tenantId, id, as))
      return { at, rules, ...sums(comparison) }
    }),

    uncounted: Effect.fn('Publications.uncounted')(function* (tenantId, id, { page, limit }, as) {
      const publication = yield* known(tenantId, id, as)
      const { round } = publication
      const { undecided, unsent } = round.figures.claims
      const total = undecided + unsent
      const window = pageWindow(page, limit, total)
      const sheet = yield* sheetFor(tenantId, publication)
      const rows = yield* withDb(uncountedPage(tenantId, id, { offset: window.offset, limit }))
      const { claims } = yield* history.versions(tenantId, {
        items: [],
        claims: rows.flatMap(({ revisionId }) => (revisionId === null ? [] : [revisionId])),
      })
      const titles = titlesOf(round)
      return {
        items: rows.map((row) => {
          const person = sheet.people[sheet.participantOf(row.participantId)!]!
          return {
            ...row,
            displayName: person.name,
            unit: sheet.units[person.units[0] ?? -1]?.name ?? null,
            itemTitle: titles.get(row.itemId) ?? '',
            savedAt: claims.get(row.revisionId ?? '')?.createdAt ?? null,
          }
        }),
        total,
        page: window.page,
        pageSize: limit,
      }
    }),

    ties: Effect.fn('Publications.ties')(function* (tenantId, id, { page, limit }, as) {
      const publication = yield* known(tenantId, id, as)
      const sheet = yield* sheetFor(tenantId, publication)
      const ties = tiesIn(publication.round, publication.audience)
      const shared = sheet.shared(ties)
      const places = sheet.places(sheet.levels.at(-1)!.id, ties)
      const window = pageWindow(page, limit, shared.length)
      return {
        items: shared.slice(window.offset, window.offset + limit).map((people) => ({
          place: places[people[0]!]!,
          total: sheet.people[people[0]!]!.total,
          people: people.map((at) => {
            const { name, units } = sheet.people[at]!
            return { name, unit: sheet.units[units[0] ?? -1]?.name ?? null }
          }),
        })),
        total: shared.length,
        page: window.page,
        pageSize: limit,
      }
    }),

    differences: Effect.fn('Publications.differences')(function* (
      tenantId,
      id,
      against,
      { page, limit },
      as,
    ) {
      const publication = yield* known(tenantId, id, as)
      const other =
        against === 'now'
          ? yield* besideNow(tenantId, publication)
          : yield* besidePrevious(tenantId, publication)
      const people = other?.comparison.people ?? []
      const window = pageWindow(page, limit, people.length)
      return {
        items: people.slice(window.offset, window.offset + limit),
        titles: new Map([
          ...titlesOf(other?.round ?? publication.round),
          ...titlesOf(publication.round),
        ]),
        total: people.length,
        page: window.page,
        pageSize: limit,
      }
    }),
  }
}

const titlesOf = ({ items }: Pick<FrozenRound, 'items'>) =>
  new Map(items.map(({ id, title }) => [id, title]))
