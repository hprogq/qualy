import { lazy, Suspense, useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { selectKey } from '@qualy/i18n-contract'
import {
  type KeptAccount,
  type Statement,
  StatementColumns,
  type StatementMark,
} from '@qualy/plugin-assessment/client/round'
import { useList } from '@qualy/web-i18n'
import { useApiQuery } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { publicationApi, type Seen, type SeenMine } from '../api.ts'
import type { PaperAt } from './place.ts'
import * as m from '#messages'

// What somebody's result is made of, as it stood at the moment the
// publication is of. What is different from the publication before it, and
// what has become of a claim since, is told on the claim itself.

// a claim opens in a drawer of its own; nobody loads it before they press one
const KeptClaimSheet = lazy(() => import('@qualy/plugin-assessment/client/kept-claim'))

const styles = stylex.create({
  parts: { paddingInline: 36, paddingBlockEnd: 48 },
  partsPhone: { paddingInline: 16, paddingBlock: '14px 28px' },
  news: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 28,
    rowGap: 2,
    marginBlock: '2px 22px',
    fontWeight: 500,
  },
  newsPhone: { marginBlock: '0 16px' },
  later: { fontWeight: 400, color: tokens.surfaceMutedForeground },
})

type Move = NonNullable<SeenMine['previous']>['moves'][number]
type Since = SeenMine['since'][number]

/** why a claim counts for something else than it did */
const reasonOf = ({ by, source, from, to, status, redetermined }: Move): string | null =>
  by === 'appeal'
    ? m.news_byAppeal()
    : by === 'reopen'
      ? m.news_byReopen()
      : status === 'voided' || status === 'withdrawn'
        ? m.news_byGone()
        : from === null && to !== null
          ? source === 'self'
            ? m.news_byReview()
            : m.news_byRecord()
          : redetermined
            ? m.news_byAnew()
            : null

const TURNED: Readonly<Record<string, string>> = {
  approved: 'approved',
  rejected: 'rejected',
  needs_revision: 'returned',
  in_review: 'reviewing',
  draft: 'draft',
}

/** what has become of a claim since the moment, all of it no part of the publication */
const sinceOf = ({ was, is, round }: Since): string =>
  m.news_since({
    how: selectKey(round ?? (was === is ? 'anew' : (TURNED[is] ?? 'gone'))),
  })

const cents = (value: string | null) => (value === null ? null : Math.round(Number(value) * 100))

/**
 * What is different about each claim, by its id: from the publication before
 * this one, and since the moment this one is of. A change to a question that
 * no claim stands behind is the question's own.
 */
const marksOf = ({ previous, since }: SeenMine): ReadonlyMap<string, StatementMark> => {
  const marks = new Map<string, StatementMark>()
  for (const move of previous?.moves ?? []) {
    const [from, to] = [cents(move.from), cents(move.to)]
    marks.set(move.entryId ?? move.itemId, {
      how: from === null ? 'added' : to === null ? 'gone' : 'changed',
      says: reasonOf(move),
      fromCents: from,
    })
  }
  for (const one of since) {
    const id = one.entryId ?? one.itemId
    marks.set(id, {
      ...(marks.get(id) ?? { how: null, says: null, fromCents: null }),
      later: m.news_later({ how: sinceOf(one) }),
    })
  }
  return marks
}

/**
 * Whether anything is different, in a line; what it is stands on its own line
 * of the statement. Only what has no line there is named here.
 */
function News({
  mine,
  statement,
  compact,
}: {
  mine: SeenMine
  statement: Statement
  compact: boolean
}) {
  const listed = useList()
  const { previous, since, items } = mine
  const moves = previous?.moves ?? []
  const lines = new Set([
    ...statement.claims,
    ...statement.sections.flatMap(({ rows }) => rows.map(({ id }) => id)),
  ])
  const unseen = [...moves, ...since].filter((one) => !lines.has(one.entryId ?? one.itemId))
  const elsewhere = [
    ...new Set(unseen.flatMap(({ itemId }) => items.find(({ id }) => id === itemId)?.title ?? [])),
  ]
  if (previous === null && since.length === 0) return null
  return (
    <div data-testid="news" {...stylex.props(styles.news, compact && styles.newsPhone)}>
      {previous !== null && (
        <span>
          {moves.length === 0
            ? m.news_none({ name: previous.name })
            : m.news_some({ name: previous.name, count: moves.length })}
        </span>
      )}
      {since.length > 0 && (
        <span {...stylex.props(styles.later)}>{m.news_afterwards({ count: since.length })}</span>
      )}
      {elsewhere.length > 0 && (
        <span {...stylex.props(styles.later)}>{m.news_elsewhere({ what: listed(elsewhere) })}</span>
      )}
    </div>
  )
}

export function Parts({
  seen,
  mine,
  kept,
  statement,
  at,
  contests,
  compact,
}: {
  seen: Seen
  mine: SeenMine
  kept: KeptAccount
  statement: Statement
  at: PaperAt
  /** its reader is who it is about, and may contest a conclusion */
  contests: boolean
  compact: boolean
}) {
  const query = useApiQuery(publicationApi)
  const queryClient = useQueryClient()
  const order = statement.claims
  const here = order.indexOf(at.claim)
  const go = (claim: string) => at.go({ claim })
  const marked = useMemo(() => marksOf(mine), [mine])
  return (
    <div {...stylex.props(styles.parts, compact && styles.partsPhone)}>
      <News mine={mine} statement={statement} compact={compact} />
      <StatementColumns statement={statement} marked={marked} onOpen={go} />
      <Suspense fallback={null}>
        {at.claim !== '' && (
          <KeptClaimSheet
            open
            kept={kept}
            claimId={at.claim}
            at={Date.parse(seen.asOf)}
            contests={contests && seen.appeals.open}
            place={
              here === -1 || order.length < 2
                ? null
                : {
                    at: here + 1,
                    of: order.length,
                    onPrevious: () => go(order.at(here - 1)!),
                    onNext: () => go(order[(here + 1) % order.length]!),
                  }
            }
            onClose={() => at.go({ claim: '' })}
            onContested={() =>
              void queryClient.invalidateQueries({ queryKey: query.assessmentPublication.key() })
            }
          />
        )}
      </Suspense>
    </div>
  )
}
