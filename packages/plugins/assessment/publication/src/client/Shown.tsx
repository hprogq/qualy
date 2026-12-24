import { useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon, HistoryIcon, UserRoundXIcon } from 'lucide-react'
import { ResultLedger } from '@qualy/plugin-assessment/client/round'
import { usePageNavigate } from '@qualy/web-runtime'
import { Blank } from '@qualy/ui/screen'
import { Tabs, TabsList, TabsTrigger } from '@qualy/ui/tabs'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { PublicationShown } from './api.ts'
import { Notes } from './Notes.tsx'
import { OthersResults } from './OthersResults.tsx'
import { StateMark } from './StateMark.tsx'
import { useClock, useMoment, useOpenWords } from './words.ts'

// A publication as somebody in it reads it: what it is of and until when it
// is open, their own result line by line as it stood at that moment, and the
// others' as far as those were opened.

const phone = '@media (max-width: 767.98px)'

const styles = stylex.create({
  page: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 20 },
  head: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 14 },
  titleRow: { display: 'flex', minWidth: 0, flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  title: {
    minWidth: 0,
    margin: 0,
    fontSize: { default: 20, [phone]: 18 },
    lineHeight: 1.4,
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  spacer: { flexGrow: 1 },
  facts: {
    display: 'flex',
    flexWrap: 'wrap',
    margin: 0,
    columnGap: 40,
    rowGap: 12,
  },
  fact: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 3 },
  term: { fontSize: 12, color: tokens.mutedForeground },
  said: {
    margin: 0,
    fontSize: 14,
    fontWeight: 500,
    fontVariantNumeric: 'tabular-nums',
  },
  clock: { fontSize: 12, fontWeight: 400, color: tokens.mutedForeground },
  why: {
    margin: 0,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceMuted,
    paddingInline: 14,
    paddingBlock: 10,
    fontSize: 13.5,
    lineHeight: 1.6,
    color: tokens.surfaceMutedForeground,
  },
  body: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 16 },
  notice: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 6,
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    paddingInline: 14,
    paddingBlock: 10,
    fontSize: 13.5,
    lineHeight: 1.6,
  },
  noticeIcon: { width: 15, height: 15, flexShrink: 0, color: tokens.mutedForeground },
  link: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    borderWidth: 0,
    padding: 0,
    backgroundColor: 'transparent',
    font: 'inherit',
    fontWeight: 500,
    color: tokens.primary,
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: '0.2em',
    cursor: 'pointer',
  },
  noticeWords: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: '16rem' },
  place: {
    display: 'inline-flex',
    alignItems: 'baseline',
    gap: 6,
    marginInlineStart: 12,
    fontSize: 14,
    fontVariantNumeric: 'tabular-nums',
  },
  placeNumber: { fontSize: 18, fontWeight: 600 },
  placeOf: { color: tokens.mutedForeground },
  small: { width: 14, height: 14 },
})

/** how far a total moved from one publication to the next */
const changeWords = (from: string, to: string): string => {
  const by = Math.round(Number(to) * 100) - Math.round(Number(from) * 100)
  return by === 0
    ? m.fact_unmoved()
    : m.fact_moved({ by: `${by > 0 ? '+' : ''}${(by / 100).toFixed(2)}` })
}

export function Shown({
  shown,
  as,
  aside,
}: {
  shown: PublicationShown
  /** whoever it is previewed as; null to its own reader */
  as: string | null
  /** at the far end of the title's line: another one to read */
  aside?: ReactNode
}) {
  const when = useOpenWords()
  const exact = useMoment()
  const clock = useClock(shown.asOf)
  const [view, setView] = useState<'mine' | 'others'>('mine')
  const { mine, others } = shown
  const open = mine !== null && others.shown !== 'none'
  return (
    <article data-testid="publication" data-state={shown.state} {...stylex.props(styles.page)}>
      <header {...stylex.props(styles.head)}>
        <div {...stylex.props(styles.titleRow)}>
          <h1 {...stylex.props(styles.title)}>{shown.name}</h1>
          <StateMark state={shown.state} />
          <span {...stylex.props(styles.spacer)} />
          {aside}
        </div>
        <dl {...stylex.props(styles.facts)}>
          <div {...stylex.props(styles.fact)}>
            <dt {...stylex.props(styles.term)}>{m.fact_asOf()}</dt>
            <dd {...stylex.props(styles.said)}>
              <time dateTime={shown.asOf}>{exact(shown.asOf)}</time>{' '}
              <span {...stylex.props(styles.clock)}>{clock}</span>
            </dd>
          </div>
          <div {...stylex.props(styles.fact)}>
            <dt {...stylex.props(styles.term)}>{m.fact_window()}</dt>
            <dd {...stylex.props(styles.said)}>
              {when(shown.opensAt, shown.closesAt) ?? m.window_onConfirming()}
            </dd>
          </div>
          {mine !== null && mine.previous !== null && (
            <div data-testid="publication-previous" {...stylex.props(styles.fact)}>
              <dt {...stylex.props(styles.term)}>
                {m.fact_previous({ name: mine.previous.name })}
              </dt>
              <dd {...stylex.props(styles.said)}>
                {mine.previous.total}{' '}
                <span {...stylex.props(styles.clock)}>
                  {changeWords(mine.previous.total, mine.account.total)}
                </span>
              </dd>
            </div>
          )}
        </dl>
        {shown.state === 'ended' && shown.closedBy === 'hand' && shown.endReason !== null && (
          <p data-testid="publication-ended-why" {...stylex.props(styles.why)}>
            {m.shown_endedWhy({ reason: shown.endReason })}
          </p>
        )}
        {shown.state === 'ended' && shown.closedBy === 'next' && (
          <p data-testid="publication-replaced" {...stylex.props(styles.why)}>
            {m.shown_replaced()}
          </p>
        )}
        {shown.notes.trim() !== '' && <Notes text={shown.notes} />}
      </header>

      {mine === null ? (
        <Blank
          icon={<UserRoundXIcon />}
          title={m.shown_absent()}
          description={m.shown_absentHint()}
        />
      ) : (
        <div {...stylex.props(styles.body)}>
          {open && (
            <Tabs value={view} onValueChange={(next) => setView(next as 'mine' | 'others')}>
              <TabsList>
                <TabsTrigger value="mine">{m.shown_mine()}</TabsTrigger>
                <TabsTrigger value="others">
                  {others.within === null
                    ? m.others_all()
                    : m.others_ofUnit({ unit: others.within })}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          {open && view === 'others' ? (
            <OthersResults
              publicationId={shown.id}
              as={as}
              units={others.within === null ? mine.units : []}
              first={mine.rankWithin?.id ?? null}
            />
          ) : (
            <Mine shown={shown} mine={mine} reader={as === null ? 'owner' : 'staff'} />
          )}
        </div>
      )}
    </article>
  )
}

function Mine({
  shown,
  mine,
  reader,
}: {
  shown: PublicationShown
  mine: NonNullable<PublicationShown['mine']>
  reader: 'owner' | 'staff'
}) {
  const navigate = usePageNavigate()
  const params = { batchId: shown.batchId }
  const toClaim = (entry?: string) =>
    navigate('assessment/batch-my-entries', {
      params,
      ...(entry === undefined ? {} : { search: { detail: entry } }),
    })
  const owner = reader === 'owner'
  return (
    <>
      {owner && shown.appeals && shown.state === 'open' && (
        <div data-testid="publication-appeals" {...stylex.props(styles.notice)}>
          <span {...stylex.props(styles.noticeWords)}>{m.shown_appeals()}</span>
          <button type="button" onClick={() => toClaim()} {...stylex.props(styles.link)}>
            {m.shown_toClaims()}
            <ArrowRightIcon aria-hidden {...stylex.props(styles.small)} />
          </button>
        </div>
      )}
      {owner && mine.since.length > 0 && (
        <div data-testid="publication-since" {...stylex.props(styles.notice)}>
          <HistoryIcon aria-hidden {...stylex.props(styles.noticeIcon)} />
          <span {...stylex.props(styles.noticeWords)}>
            {m.shown_since({ count: mine.since.length })}
          </span>
          <button
            type="button"
            onClick={() => navigate('assessment/batch-my-result', { params })}
            {...stylex.props(styles.link)}
          >
            {m.shown_toResult()}
            <ArrowRightIcon aria-hidden {...stylex.props(styles.small)} />
          </button>
        </div>
      )}
      <ResultLedger
        result={{ mode: 'published', ...mine.account }}
        items={mine.items}
        entries={mine.claims}
        reader={reader}
        closed="published"
        fold="claims"
        align="start"
        place={
          mine.rank === null ? undefined : (
            <span
              data-testid="publication-place"
              data-place={mine.rank.place}
              {...stylex.props(styles.place)}
            >
              <span {...stylex.props(styles.placeNumber)}>
                {m.rank_place({ place: mine.rank.place })}
              </span>
              <span {...stylex.props(styles.placeOf)}>
                {m.rank_of({ of: mine.rank.of, unit: mine.rankWithin?.name ?? 'none' })}
              </span>
            </span>
          )
        }
        {...(owner ? { onEntryOpen: toClaim } : {})}
      />
    </>
  )
}
