import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { HistoryIcon } from 'lucide-react'
import { PageLink, useLoadFailure, usePageQueryUpdate } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioHead, FolioSheet } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { Bone, waveAt, Words } from '@qualy/ui/outline'
import type { Message } from '@qualy/i18n-contract'
import { REVIEW_ACTS, type ReviewAct } from '../../../review/act-kinds.ts'
import { byDay, useDayName } from '../../batch/days.ts'
import { useNow } from '../../batch/use-now.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { useClockZone } from '@qualy/web-runtime/when'
import { ActMark, type ActMarkKind } from '../../claims/ActMark.tsx'
import { ClaimName } from '../../claims/ClaimName.tsx'
import { points } from '../../claims/words.ts'
import { Choice } from '../../items/Choice.tsx'
import { allotted } from '@qualy/web-table/drawing'
import { useTablePlace } from '@qualy/web-table/use-place'
import { FindField } from './FindField.tsx'
import { NothingHere } from './NothingHere.tsx'
import { SPANS } from './reads.ts'
import type { ActDto, ReviewDesk } from './use-desk.ts'
import * as m from '#messages'

// Everything the reader did with the claims of this round, a day at a time,
// the latest first: what they said, of whose claim, why, and what came of it.

const styles = stylex.create({
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
    marginBlockStart: 14,
    marginBlockEnd: 14,
  },
  pick: { width: 'auto', minWidth: 128 },
  body: {
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    paddingBlockEnd: 36,
  },
  dayHead: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 2,
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    marginBlock: 0,
    marginInline: { default: -28, [breakpoints.phone]: `calc(-1 * ${layout.pageGutter})` },
    paddingBlockStart: 18,
    paddingBlockEnd: 8,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 600,
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: tokens.background },
  },
  aside: { fontWeight: 400, color: tokens.mutedForeground },
  bits: { display: 'flex', gap: 2, marginInlineStart: 4 },
  bit: { width: 5, height: 10, borderRadius: 1.5 },
  pass: { backgroundColor: `color-mix(in oklab, ${marks.settled} 74%, ${tokens.surface})` },
  refuse: { backgroundColor: marks.past },
  ask: { backgroundColor: marks.due },
  raise: { backgroundColor: tokens.foreground },
  tally: {
    display: { default: 'inline', [breakpoints.phone]: 'none' },
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  tallyMany: { color: tokens.foreground, fontVariantNumeric: 'tabular-nums' },
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: '44px 18px 132px 148px minmax(0, 1fr) auto',
      [breakpoints.phone]: '21px minmax(0, 1fr) auto',
    },
    columnGap: { default: 14, [breakpoints.phone]: 12 },
    alignItems: 'start',
    paddingBlock: 10,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '22px',
  },
  time: {
    gridColumnStart: { default: '1', [breakpoints.phone]: '3' },
    gridRowStart: '1',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  mark: {
    gridColumnStart: { default: '2', [breakpoints.phone]: '1' },
    gridRowStart: '1',
    marginBlockStart: 2,
  },
  act: {
    gridColumnStart: { default: '3', [breakpoints.phone]: '2' },
    gridRowStart: '1',
    fontWeight: 500,
  },
  who: {
    gridColumnStart: { default: '4', [breakpoints.phone]: '2' },
    gridRowStart: { default: '1', [breakpoints.phone]: '3' },
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  unit: { marginInlineStart: 8, fontSize: 12.5, color: tokens.mutedForeground },
  claim: {
    gridColumnStart: { default: '5', [breakpoints.phone]: '2' },
    gridRowStart: { default: '1', [breakpoints.phone]: '2' },
    minWidth: 0,
  },
  link: {
    display: 'block',
    minWidth: 0,
    color: 'inherit',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 4,
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  item: { fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  says: {
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
    overflowWrap: 'anywhere',
  },
  state: {
    gridColumnStart: { default: '6', [breakpoints.phone]: '3' },
    gridRowStart: { default: '1', [breakpoints.phone]: '2' },
    textAlign: 'end',
    fontVariantNumeric: 'tabular-nums',
  },
  quiet: { color: tokens.mutedForeground },
  more: { marginBlockStart: 14, marginInlineStart: -10 },
  fill: { flexGrow: 1 },
  waits: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
})

const ACT_WORD: Readonly<Record<ReviewAct, Message>> = {
  pass: m.queue_actPass,
  refuse: m.queue_actRefuse,
  ask: m.queue_actAsk,
  raise: m.queue_actRaise,
}
/** the same as the keys over the list say it, where there is less room */
const ACT_SHORT: Readonly<Record<ReviewAct, Message>> = {
  ...ACT_WORD,
  ask: m.queue_actAskShort,
}
const MARK: Readonly<Record<ReviewAct, ActMarkKind>> = {
  pass: 'passed',
  refuse: 'refused',
  ask: 'asked',
  raise: 'raised',
}

/** how a round ended that went on after an act of theirs */
const ENDED: Readonly<Record<string, Message>> = {
  approved: m.claims_statePassed,
  rejected: m.claims_stateRefused,
  cancelled: m.claims_endCancelled,
}

/** what became of an act, in the fewest words that say it */
const useStateWords = () => {
  const when = useWhen()
  const now = useNow()
  return (row: ActDto): { readonly says: string; readonly quiet: boolean } | null => {
    if (row.ask !== null) {
      const { state, dueAt } = row.ask
      if (state === 'answered') return { says: m.queue_askAnswered(), quiet: true }
      if (state === 'cancelled') return { says: m.queue_askCancelled(), quiet: true }
      if (state === 'superseded') return { says: m.queue_askSuperseded(), quiet: true }
      if (state === 'overdue' || (dueAt !== null && Date.parse(dueAt) <= now))
        return { says: m.queue_overdue(), quiet: true }
      return {
        says:
          dueAt === null ? m.queue_askOut() : m.deadline_at({ at: when.until(Date.parse(dueAt)) }),
        quiet: true,
      }
    }
    if (row.act === 'pass' && row.worth !== null)
      return { says: m.entries_points({ value: points(row.worth) }), quiet: false }
    if (row.outcome === null)
      return {
        says: (row.route === 'escalation' ? m.queue_underRecheck : m.queue_underReview)(),
        quiet: true,
      }
    // what the round came to after them; where it ended with this very word
    // there is nothing more to say of it
    const ended = row.settled ? undefined : ENDED[row.outcome]
    return ended === undefined ? null : { says: ended(), quiet: true }
  }
}

function ActRow({ row, batchId }: { row: ActDto; batchId: string }) {
  const when = useWhen()
  const state = useStateWords()(row)
  const why = [row.reason, row.comment]
    .filter((one): one is string => one !== null && one.trim() !== '')
    .join(m.queue_colon())
  const name = <ClaimName name={row.name} question={row.itemTitle} />
  return (
    <div data-testid="act-row" data-act={row.act} {...stylex.props(styles.row)}>
      <span {...stylex.props(styles.time)}>{when.time(Date.parse(row.at))}</span>
      <ActMark mark={MARK[row.act]} xstyle={styles.mark} />
      <span {...stylex.props(styles.act)}>
        {row.act === 'pass' && row.adjusted !== null ? m.queue_actAdjusted() : ACT_WORD[row.act]()}
      </span>
      <span {...stylex.props(styles.who)}>
        {row.participantName}
        {row.unitName !== null && <span {...stylex.props(styles.unit)}>{row.unitName}</span>}
      </span>
      <div {...stylex.props(styles.claim)}>
        {row.opens ? (
          <PageLink
            page="assessment/review-instance"
            params={{ batchId, instanceId: row.instanceId }}
            {...stylex.props(styles.link)}
          >
            {name}
          </PageLink>
        ) : (
          name
        )}
        {row.name.length > 0 && <div {...stylex.props(styles.item)}>{row.itemTitle}</div>}
        {why !== '' && <p {...stylex.props(styles.says)}>{why}</p>}
        {row.adjusted !== null && (
          <p {...stylex.props(styles.says)}>{m.queue_adjustedFor({ why: row.adjusted })}</p>
        )}
      </div>
      <span {...stylex.props(styles.state, state?.quiet === true && styles.quiet)}>
        {state?.says}
      </span>
    </div>
  )
}

const TALLY = 40

/** the acts, a day at a time, each day with what all of it came to */
export function ActDays({ work }: { work: ReviewDesk }) {
  const zone = useClockZone()
  const nameOf = useDayName()
  const pages = work.acts.data?.pages ?? []
  const counts = new Map(pages.flatMap((page) => page.days).map((day) => [day.day, day.counts]))
  const rows = pages.flatMap((page) => page.items)
  return byDay(rows, (row) => Date.parse(row.at), zone).map((day) => {
    const { name, aside } = nameOf(day.at)
    const come = counts.get(day.key)
    const tally = REVIEW_ACTS.map((act) => ({ act, many: come?.[act] ?? 0 }))
    const whole = tally.reduce((sum, { many }) => sum + many, 0)
    const given = allotted(
      tally.map(({ many }) => many),
      Math.min(TALLY, whole),
    )
    return (
      <section key={day.key}>
        <h3 {...stylex.props(styles.dayHead)}>
          {name}
          <span {...stylex.props(styles.aside)}>{aside}</span>
          <span aria-hidden {...stylex.props(styles.bits)}>
            {tally.flatMap(({ act }, at) =>
              Array.from({ length: given[at]! }, (_, index) => (
                <span key={`${act}${index}`} {...stylex.props(styles.bit, styles[act])} />
              )),
            )}
          </span>
          {tally
            .filter(({ many }) => many > 0)
            .map(({ act, many }) => (
              <span key={act} {...stylex.props(styles.tally)}>
                {ACT_SHORT[act]()}{' '}
                <span {...stylex.props(styles.tallyMany)}>{m.queue_many({ count: many })}</span>
              </span>
            ))}
        </h3>
        {day.rows.map((row) => (
          <ActRow key={row.id} row={row} batchId={work.batch.id} />
        ))}
      </section>
    )
  })
}

const ALL = 'all'

/** which acts are listed: of what kind, on which question, and since when */
export function ActFilters({ work, phone = false }: { work: ReviewDesk; phone?: boolean }) {
  const update = usePageQueryUpdate()
  const { acts } = work.place
  const touched = new Set(work.acts.data?.pages[0]?.itemIds ?? [])
  if (acts.itemId !== null) touched.add(acts.itemId)
  const items = work.items.filter((item) => touched.has(item.id))
  return (
    <div {...stylex.props(styles.line)}>
      <ToggleGroup
        size={phone ? 'touch' : 'sm'}
        aria-label={m.queue_byAct()}
        value={acts.act ?? ALL}
        onValueChange={(next) => update({ act: next === ALL ? '' : next })}
      >
        <ToggleGroupItem value={ALL}>{m.queue_actAll()}</ToggleGroupItem>
        {REVIEW_ACTS.map((act) => (
          <ToggleGroupItem key={act} value={act}>
            {ACT_SHORT[act]()}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Choice
        aria-label={m.queue_item()}
        xstyle={styles.pick}
        value={acts.itemId ?? ALL}
        options={[
          { value: ALL, label: m.queue_everyItem() },
          ...items.map((item) => ({ value: item.id, label: item.title })),
        ]}
        onChange={(next) => update({ about: next === ALL ? '' : next })}
      />
      <Choice
        aria-label={m.queue_when()}
        xstyle={styles.pick}
        value={acts.span ?? ALL}
        options={[
          { value: ALL, label: m.queue_ever() },
          ...SPANS.map((span) => ({
            value: span,
            label: (span === 'today' ? m.overview_today : m.queue_threeDays)(),
          })),
        ]}
        onChange={(next) => update({ when: next === ALL ? '' : next })}
      />
    </div>
  )
}

export function ActsList({ work }: { work: ReviewDesk }): ReactNode {
  const failures = useLoadFailure()
  const { acts, place } = work
  const none = acts.data !== undefined && acts.data.pages[0]?.items.length === 0
  const narrowed =
    place.table.search.trim() !== '' || Object.values(place.acts).some((one) => one !== null)
  return (
    <AsyncSection
      pending={acts.isPending && !acts.isError}
      error={acts.isError && acts.data === undefined ? failures.of(acts.error) : null}
      retrying={acts.isFetching}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void acts.refetch()}
      xstyle={styles.fill}
      skeleton={<DaysWait />}
    >
      <ActDays work={work} />
      {none && (
        <NothingHere
          state={narrowed ? 'narrowed' : 'none'}
          icon={HistoryIcon}
          title={(narrowed ? m.queue_actsNoMatch : m.queue_actsNone)()}
          says={(narrowed ? m.queue_noMatchSays : m.queue_actsNoneSays)()}
        />
      )}
      {acts.hasNextPage && (
        <Button
          variant="ghost"
          disabled={acts.isFetchingNextPage}
          onClick={() => void acts.fetchNextPage()}
          className={stylex.props(styles.more).className}
        >
          {m.queue_earlier()}
        </Button>
      )}
    </AsyncSection>
  )
}

export function ActsSheet({ work }: { work: ReviewDesk }) {
  const moves = useTablePlace()
  return (
    <FolioSheet label={m.queue_done()}>
      <FolioHead
        page={m.review_tab()}
        title={m.queue_done()}
        contentsLabel={m.queue_contents()}
        ruled
        tools={
          <FindField
            label={m.queue_findDone()}
            placeholder={m.queue_findHint()}
            sought={work.place.table.search}
            onSeek={(search) => moves.go({ search })}
          />
        }
      >
        <ActFilters work={work} />
      </FolioHead>
      <FolioBody xstyle={styles.body} data-testid="desk-body">
        <ActsList work={work} />
      </FolioBody>
    </FolioSheet>
  )
}

/** the same before they are here: a few days of a few acts each */
function DaysWait() {
  return (
    <div aria-hidden {...stylex.props(styles.waits)}>
      {[3, 4].map((many, day) => (
        <div key={day}>
          <div {...stylex.props(styles.dayHead)}>
            <Words w={148} xstyle={waveAt(day * 3)} />
          </div>
          {Array.from({ length: many }, (_, at) => (
            <div key={at} {...stylex.props(styles.row, waveAt(day * 3 + at))}>
              <span {...stylex.props(styles.time)}>
                <Words w={34} />
              </span>
              <span {...stylex.props(styles.mark)}>
                <Bone w={18} h={18} round />
              </span>
              <span {...stylex.props(styles.act)}>
                <Words w={48} />
              </span>
              <span {...stylex.props(styles.who)}>
                <Words w={112} />
              </span>
              <div {...stylex.props(styles.claim)}>
                <Words w={[176, 132, 204][(day + at) % 3]!} />
                <Words w={76} h={8} xstyle={styles.item} />
              </div>
              <span {...stylex.props(styles.state)}>
                <Words w={36} end />
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
