import { lazy, Suspense } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { selectKey } from '@qualy/i18n-contract'
import {
  type KeptAccount,
  keptTitleOf,
  points,
  type Statement,
  StatementColumns,
} from '@qualy/plugin-assessment/client/round'
import { useList } from '@qualy/web-i18n'
import { useApiQuery } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { publicationApi, type Seen, type SeenMine } from '../api.ts'
import type { PaperAt } from './place.ts'
import * as m from '#messages'

// What somebody's result is made of, as it stood at the moment the
// publication is of: what is different from the publication before it, and
// what has changed since, over the statement of it.

// a claim opens in a drawer of its own; nobody loads it before they press one
const KeptClaimSheet = lazy(() => import('@qualy/plugin-assessment/client/kept-claim'))

const styles = stylex.create({
  parts: { paddingInline: 36, paddingBlockEnd: 48 },
  partsPhone: { paddingInline: 16, paddingBlock: '14px 28px' },
  news: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 36,
    rowGap: 6,
    marginBlock: '4px 24px',
    paddingBlock: 12,
    paddingInline: 16,
    borderRadius: 10,
    backgroundColor: tokens.surfaceMuted,
  },
  newsPhone: { flexDirection: 'column', marginBlockStart: 0, paddingInline: 14, fontSize: 14 },
  one: { minWidth: 0, overflowWrap: 'anywhere' },
  what: { marginInlineEnd: 10, color: tokens.mutedForeground },
  says: { fontWeight: 500, fontVariantNumeric: 'tabular-nums' },
})

type Move = NonNullable<SeenMine['previous']>['moves'][number]
type Since = SeenMine['since'][number]

/** this many are told one by one, and how many more past them */
const FEW = 3

const amount = (value: string | null) => (value === null ? m.news_notCounted() : points(value))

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

function News({ mine, compact }: { mine: SeenMine; compact: boolean }) {
  const listed = useList()
  const { previous, since, items, claims } = mine
  const named = (entryId: string | null, itemId: string, fallback = '') => {
    const item = items.find(({ id }) => id === itemId)
    const claim = claims.find(({ id }) => id === entryId)
    if (item === undefined) return fallback
    if (claim === undefined) return item.title
    return keptTitleOf(claim, item)
  }
  const news: { readonly key: string; readonly what: string; readonly says: string }[] = []
  if (previous !== null) {
    const same = Number(previous.total) === Number(mine.account.total)
    news.push({
      key: 'previous',
      what: m.news_against({ name: previous.name }),
      says:
        same && previous.moves.length === 0
          ? m.news_same()
          : same
            ? m.news_sameTotal()
            : m.news_fromTo({ from: points(previous.total), to: points(mine.account.total) }),
    })
    for (const move of previous.moves.slice(0, FEW)) {
      const reason = reasonOf(move)
      const said = m.news_fromTo({ from: amount(move.from), to: amount(move.to) })
      news.push({
        key: move.entryId ?? move.itemId,
        what: named(move.entryId, move.itemId),
        says: reason === null ? said : m.news_because({ said, reason }),
      })
    }
    if (previous.moves.length > FEW)
      news.push({
        key: 'more',
        what: '',
        says: m.news_more({ count: previous.moves.length - FEW }),
      })
  }
  // what happened to several claims of one name alike is said once
  const turned = new Map<string, { name: string; how: string; count: number }>()
  for (const one of since) {
    const told = { name: named(one.entryId, one.itemId, one.itemTitle), how: sinceOf(one) }
    const key = `${told.name} ${told.how}`
    turned.set(key, { ...told, count: (turned.get(key)?.count ?? 0) + 1 })
  }
  const told = [...turned.values()].slice(0, FEW)
  news.push({
    key: 'since',
    what: m.news_after(),
    says:
      since.length === 0
        ? m.news_still()
        : m.news_changed({
            what: listed(told.map((one) => m.news_one(one))),
            more: since.length - told.reduce((sum, { count }) => sum + count, 0),
          }),
  })
  return (
    <div data-testid="news" {...stylex.props(styles.news, compact && styles.newsPhone)}>
      {news.map(({ key, what, says }) => (
        <span key={key} {...stylex.props(styles.one)}>
          {what !== '' && <span {...stylex.props(styles.what)}>{what}</span>}
          <span {...stylex.props(styles.says)}>{says}</span>
        </span>
      ))}
    </div>
  )
}

/** how much more or less each claim counts for than in the publication before, in hundredths */
const movedIn = ({ previous }: SeenMine): ReadonlyMap<string, number> =>
  new Map(
    (previous?.moves ?? []).map(({ entryId, itemId, from, to }) => [
      entryId ?? itemId,
      Math.round((Number(to ?? 0) - Number(from ?? 0)) * 100),
    ]),
  )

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
  return (
    <div {...stylex.props(styles.parts, compact && styles.partsPhone)}>
      <News mine={mine} compact={compact} />
      <StatementColumns statement={statement} moved={movedIn(mine)} onOpen={go} />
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
