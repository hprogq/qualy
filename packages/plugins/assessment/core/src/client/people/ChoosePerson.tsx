import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { OutlineRows } from '@qualy/ui/outline'
import { Pager } from '@qualy/ui/pager'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { WorkWindow } from '@qualy/ui/work-window'
import { Marked } from '@qualy/web-table/marked'
import { Seek } from '@qualy/web-table/seek'
import { type TreeLine, useUnitTree } from '@qualy/web-table/use-unit-tree'
import { assessmentApi } from '../api.ts'
import * as m from '#messages'

// One person of the round, chosen as people are added to it: the units at the
// left with how many each has, the people of the one that is open at the
// right, a page at a time, or whomever a name or a number finds.

const ROWS = 50

const styles = stylex.create({
  seek: { width: { default: 300, [breakpoints.phone]: '100%' }, marginInlineStart: 'auto' },
  // in the hand the field stands over the list, for there is no room beside the title
  seekAlone: { flexShrink: 0, paddingBlock: 10, paddingInline: layout.pageGutter },
  halves: { display: 'flex', minHeight: 0, flexGrow: 1 },
  units: {
    display: 'flex',
    boxSizing: 'border-box',
    width: { default: 320, [breakpoints.phone]: '100%' },
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    borderInlineEndWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.border,
    backgroundColor: { default: tokens.background, [breakpoints.phone]: tokens.surface },
  },
  away: { display: 'none' },
  tree: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    paddingBlock: 12,
    paddingInline: 12,
  },
  unit: {
    display: 'flex',
    minHeight: { default: 34, [breakpoints.phone]: 48 },
    alignItems: 'center',
    paddingInlineEnd: { default: 12, [breakpoints.phone]: 8 },
    borderRadius: 8,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  unitOn: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  inset: (depth: number) => ({ paddingInlineStart: Math.min(depth, 9) * 15 }),
  fold: {
    display: 'grid',
    width: { default: 24, [breakpoints.phone]: 32 },
    height: { default: 28, [breakpoints.phone]: 44 },
    flexShrink: 0,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 6,
    color: tokens.mutedForeground,
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  bare: { width: { default: 24, [breakpoints.phone]: 32 }, flexShrink: 0 },
  glyph: {
    width: 14,
    height: 14,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(90deg)' },
  opens: {
    display: 'flex',
    minWidth: 0,
    minHeight: { default: 32, [breakpoints.phone]: 46 },
    flexGrow: 1,
    alignItems: 'center',
    gap: 10,
    padding: 0,
    borderWidth: 0,
    borderRadius: 6,
    fontFamily: 'inherit',
    fontSize: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  words: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  strong: { fontWeight: 600 },
  many: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // ---- the people ----
  side: { display: 'flex', minWidth: 0, minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  head: {
    display: 'flex',
    minHeight: { default: 52, [breakpoints.phone]: 54 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    paddingInline: { default: 24, [breakpoints.phone]: 8 },
  },
  about: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  list: {
    minHeight: 0,
    flexGrow: 1,
    margin: 0,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    paddingBlock: '0 16px',
    paddingInline: { default: 16, [breakpoints.phone]: 8 },
    listStyle: 'none',
  },
  person: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 38, [breakpoints.phone]: 56 },
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: { default: 'baseline', [breakpoints.phone]: 'center' },
    alignContent: 'center',
    columnGap: 14,
    paddingBlock: { default: 8, [breakpoints.phone]: 6 },
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 8,
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  personOn: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  name: { flexShrink: 0, minWidth: { default: 56, [breakpoints.phone]: 0 }, fontWeight: 500 },
  number: {
    flexShrink: 0,
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  where: {
    minWidth: 0,
    marginInlineStart: { default: 'auto', [breakpoints.phone]: 0 },
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  none: {
    margin: 0,
    paddingBlock: 48,
    paddingInline: 24,
    textAlign: 'center',
    color: tokens.mutedForeground,
  },
  foot: {
    display: 'flex',
    minHeight: 54,
    flexShrink: 0,
    alignItems: 'center',
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
})

export interface ChosenPerson {
  readonly id: string
  readonly name: string
  readonly unit: string
}

export function ChoosePerson({
  open,
  batchId,
  chosen,
  title,
  onChoose,
  onClose,
}: {
  open: boolean
  batchId: string
  /** who is chosen now, by their place in the round */
  chosen: string | null
  title: string
  onChoose: (person: ChosenPerson) => void
  onClose: () => void
}) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const number = useTerm(authTerms.businessNumber)
  const hand = useIsMobile()
  const [find, setFind] = useState('')
  const [unitId, setUnitId] = useState<string | null>(null)
  const [turned, setTurned] = useState(1)
  /** in the hand one half stands there at a time, and the units come first */
  const [into, setInto] = useState(false)
  const search = find.trim()
  const roster = useQuery({
    ...query.assessment.getRoster.queryOptions({ params: { batchId } }),
    enabled: open,
  })
  const units = roster.data?.units ?? []
  const tree = useUnitTree(units, unitId)
  const people = useQuery({
    ...query.assessment.listRoster.queryOptions({
      params: { batchId },
      query: {
        page: String(turned),
        limit: String(ROWS),
        ...(search !== '' ? { search } : unitId === null ? {} : { unitId }),
      },
    }),
    enabled: open,
    placeholderData: (before) => before,
  })
  const answer = people.data
  const here = units.find(({ id }) => id === unitId)
  const seen = search !== '' || into
  const go = (id: string | null) => {
    setFind('')
    setUnitId(id)
    setTurned(1)
    setInto(true)
  }
  const seek = (
    <Seek
      whole
      label={m.people_findHint({ number })}
      sought={find}
      onSeek={(next) => {
        setFind(next)
        setTurned(1)
      }}
    />
  )
  const line = (id: string | null, name: string, many: number, at?: TreeLine) => {
    const on = search === '' && unitId === id
    return (
      <div
        key={id ?? 'all'}
        {...stylex.props(styles.unit, on && styles.unitOn, styles.inset(at?.depth ?? 0))}
      >
        {at !== undefined && at.open !== null ? (
          <button
            type="button"
            aria-label={(at.open ? m.people_fold : m.people_unfold)({ unit: name })}
            aria-expanded={at.open}
            onClick={at.onTurn}
            {...stylex.props(styles.fold)}
          >
            <ChevronRightIcon
              aria-hidden
              {...stylex.props(styles.glyph, at.open && styles.turned)}
            />
          </button>
        ) : (
          <span {...stylex.props(styles.bare)} />
        )}
        <button
          type="button"
          aria-current={on || undefined}
          onClick={() => go(id)}
          {...stylex.props(styles.opens, on && styles.strong)}
        >
          <span title={name} {...stylex.props(styles.words)}>
            {name}
          </span>
          <span {...stylex.props(styles.many)}>{many.toLocaleString()}</span>
        </button>
      </div>
    )
  }
  return (
    <WorkWindow
      open={open}
      testId="choose-person"
      width="56rem"
      title={title}
      about={hand ? undefined : <div {...stylex.props(styles.seek)}>{seek}</div>}
      onClose={onClose}
    >
      {hand && <div {...stylex.props(styles.seekAlone)}>{seek}</div>}
      <div {...stylex.props(styles.halves)}>
        <nav
          aria-label={m.people_units()}
          {...stylex.props(styles.units, hand && seen && styles.away)}
        >
          <div {...stylex.props(styles.tree)}>
            {roster.data === undefined ? (
              <OutlineRows single rows={8} />
            ) : (
              <>
                {line(null, m.people_all(), roster.data.people)}
                {tree.lines.map((at) => line(at.id, at.name, at.within, at))}
              </>
            )}
          </div>
        </nav>
        <section
          aria-label={here?.name ?? m.people_all()}
          {...stylex.props(styles.side, hand && !seen && styles.away)}
        >
          <header {...stylex.props(styles.head)}>
            {hand && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={commonMessages.action_back()}
                onClick={() => {
                  setFind('')
                  setInto(false)
                }}
              >
                <ChevronLeftIcon aria-hidden />
              </Button>
            )}
            <span {...stylex.props(styles.words, styles.strong)}>
              {search !== '' ? m.people_foundBy({ words: search }) : (here?.name ?? m.people_all())}
            </span>
            {answer !== undefined && (
              <span {...stylex.props(styles.about)}>{m.queue_many({ count: answer.total })}</span>
            )}
          </header>
          <AsyncSection
            pending={people.isPending && !people.isError}
            error={people.isError && answer === undefined ? failures.of(people.error) : null}
            retrying={people.isFetching}
            loadingLabel={commonMessages.state_loading()}
            retryLabel={commonMessages.action_retry()}
            onRetry={() => void people.refetch()}
            skeleton={<OutlineRows single rows={8} />}
            xstyle={styles.side}
          >
            {answer === undefined ? null : answer.items.length === 0 ? (
              <p {...stylex.props(styles.none)}>{m.people_foundNobody()}</p>
            ) : (
              <ul {...stylex.props(styles.list)}>
                {answer.items.map((person) => {
                  const on = person.participantId === chosen
                  return (
                    <li key={person.participantId}>
                      <button
                        type="button"
                        data-person={person.participantId}
                        aria-current={on || undefined}
                        onClick={() => {
                          onChoose({
                            id: person.participantId,
                            name: person.name,
                            unit: person.unitName ?? '',
                          })
                          onClose()
                        }}
                        {...stylex.props(styles.person, on && styles.personOn)}
                      >
                        <span {...stylex.props(styles.name)}>
                          <Marked text={person.name} sought={search} />
                        </span>
                        {person.businessNo !== null && (
                          <span {...stylex.props(styles.number)}>
                            <Marked text={person.businessNo} sought={search} />
                          </span>
                        )}
                        <span {...stylex.props(styles.where)}>{person.unitName}</span>
                        {on && <CheckIcon aria-hidden {...stylex.props(styles.glyph)} />}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </AsyncSection>
          {answer !== undefined && answer.total > ROWS && (
            <footer {...stylex.props(styles.foot)}>
              <Pager
                page={answer.page}
                pageSize={ROWS}
                total={answer.total}
                label={title}
                compact={hand}
                touch={hand}
                onPage={setTurned}
              />
            </footer>
          )}
        </section>
      </div>
    </WorkWindow>
  )
}
