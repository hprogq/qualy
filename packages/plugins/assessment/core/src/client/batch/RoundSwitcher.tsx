import { type ReactElement, useEffect, useState } from 'react'
import { keepPreviousData } from '@tanstack/react-query'
import { useQuery } from '@qualy/web-runtime/query'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronRightIcon, SearchIcon } from 'lucide-react'
import { Link } from 'react-router'
import type { OfferedApplication } from '@qualy/ui-contract'
import { PageLink, useApiQuery, usePageNavigate } from '@qualy/web-runtime'
import { noAutofill } from '@qualy/ui/autofill'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { NamedIcon } from '@qualy/ui/named-icon'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { Ring } from '@qualy/ui/ring'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@qualy/ui/sheet'
import { Skeleton } from '@qualy/ui/skeleton'
import { Spinner } from '@qualy/ui/spinner'
import { assessmentApi } from '../api.ts'
import { LeftRing } from '../times/marks.tsx'
import { type Stand, useStand } from '../times/stand.ts'
import { stagesOf } from './flow.ts'
import type { TimelineLike } from './progress.ts'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'

// Which round is open, and the way to another one.
//
// The switch is on the name: the name is what the reader already looks at to
// know where they are, and a list that opens from it needs no explaining. What
// opens it is handed in, since the name stands in another shape at the head of
// a rail, over a folded one and across a phone.
//
// Nothing is loaded until it opens - a head on every page of a workspace
// should not fetch a list nobody asked for - so the first open says that it is
// working. Every round is told with what is left of its stage, which is what
// somebody who is in several goes between them for.
//
// Across a phone the ways on do not end at the rounds: the bar at the foot has the
// sections of this one, so whoever is off to another application starts here too.
//
// A popover and not a dropdown menu: a menu owns the keyboard to jump between
// its items by first letter, so a search field inside one loses every
// keystroke to the typeahead.

/** past the handful somebody moves between, the search or the list itself is the way */
const NEARBY = 10

const styles = stylex.create({
  // the panel's own padding and the air between stacked things are both wrong
  // for bands that meet at their edges
  panel: { overflow: 'hidden', padding: 6, gap: 0 },
  hand: { maxHeight: '82dvh', padding: 0 },
  handHead: {
    flexShrink: 0,
    paddingBlock: '10px 4px',
    paddingInline: 20,
  },
  grip: {
    width: 36,
    height: 4,
    marginInline: 'auto',
    marginBlockEnd: 10,
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 30%, transparent)`,
  },
  handTitle: { fontSize: 19, lineHeight: '30px', fontWeight: 600 },
  handBody: {
    display: 'flex',
    minHeight: 0,
    flexDirection: 'column',
    paddingInline: 8,
    paddingBlockEnd: 'max(12px, env(safe-area-inset-bottom))',
  },
  search: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    paddingInline: 12,
  },
  glyph: { width: 15, height: 15, flexShrink: 0, color: tokens.mutedForeground },
  field: {
    height: { default: 38, [breakpoints.phone]: 44 },
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    backgroundColor: 'transparent',
    // what a person types, at the size every other field types at
    fontSize: 'var(--q-input-fz)',
    outline: 'none',
    '::placeholder': { color: tokens.mutedForeground },
    '::-webkit-search-cancel-button': { display: 'none' },
  },
  list: {
    minHeight: 0,
    maxHeight: { default: 'min(52vh, 24rem)', [breakpoints.phone]: 'none' },
    margin: 0,
    padding: 0,
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    listStyle: 'none',
  },
  row: {
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    minHeight: { default: 58, [breakpoints.phone]: 64 },
    alignItems: 'center',
    gap: 13,
    paddingBlock: 9,
    paddingInline: 12,
    borderRadius: 10,
    textAlign: 'start',
    outline: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  words: { display: 'grid', minWidth: 0, flexGrow: 1 },
  name: {
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '21px',
    fontWeight: 500,
    textWrap: 'pretty',
    overflowWrap: 'anywhere',
  },
  nameHere: { fontWeight: 600 },
  stand: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 10,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  soon: { color: tokens.warningForeground },
  here: { width: 16, height: 16, flexShrink: 0 },
  empty: {
    margin: 0,
    paddingBlock: 22,
    paddingInline: 12,
    textAlign: 'center',
    fontSize: 14,
    color: tokens.mutedForeground,
  },
  bones: { display: 'grid', gap: 6, paddingBlock: 6, paddingInline: 12 },
  all: {
    textDecoration: 'none',
    display: 'flex',
    width: '100%',
    height: { default: 40, [breakpoints.phone]: 48 },
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBlockStart: 6,
    paddingInline: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    fontWeight: 500,
    outline: 'none',
    color: { default: tokens.foreground, ':hover': tokens.surfaceMutedForeground },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  // ---- the other applications ----
  elsewhere: {
    display: 'grid',
    // as wide as each other, three to a row of the narrowest phone
    gridTemplateColumns: 'repeat(auto-fit, minmax(80px, 1fr))',
    flexShrink: 0,
    gap: 8,
    paddingBlock: '8px 4px',
    paddingInline: 12,
  },
  application: {
    display: 'grid',
    boxSizing: 'border-box',
    minWidth: 0,
    minHeight: 66,
    alignContent: 'center',
    justifyItems: 'center',
    gap: 6,
    paddingBlock: 8,
    paddingInline: 8,
    borderRadius: 12,
    fontSize: 13,
    lineHeight: '17px',
    fontWeight: 500,
    textAlign: 'center',
    color: 'inherit',
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  applicationName: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    overflow: 'hidden',
    maxWidth: '100%',
    textWrap: 'balance',
    overflowWrap: 'break-word',
  },
  applicationGlyph: { width: 21, height: 21, strokeWidth: 1.75 },
})

const NOWHERE: readonly OfferedApplication[] = []

/** where a round is as a ring: what is left of its stage, or a tick once it is over */
export function StandRing({
  stand,
  over,
  size,
}: {
  stand: Stand
  over: boolean
  size: 'row' | 'head'
}) {
  const [across, weight, pieces] = size === 'row' ? [30, 5, 16] : [32, 5, 16]
  return over ? (
    <Ring size={across} pieces={['past']} mark="check" />
  ) : (
    <LeftRing
      size={across}
      weight={weight}
      pieces={pieces}
      full={stand.full}
      due={stand.loud !== 'open'}
    />
  )
}

interface Row {
  readonly id: string
  readonly name: string
  readonly status: 'draft' | 'active' | 'archived'
  readonly timezone: string
  readonly timeline: readonly TimelineLike[]
}

function RoundRow({ row, here, onPick }: { row: Row; here: boolean; onPick: () => void }) {
  const stand = useStand(
    stagesOf(row.timeline.map((stage) => ({ description: '', entryNote: '', ...stage }))),
    row.status,
    row.timezone,
  )
  return (
    <li>
      <button
        type="button"
        data-testid={here ? 'switcher-current' : undefined}
        {...(here ? { 'aria-current': 'true' as const } : {})}
        onClick={onPick}
        {...stylex.props(styles.row)}
      >
        <StandRing stand={stand} over={row.status === 'archived'} size="row" />
        <span {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.name, here && styles.nameHere)}>{row.name}</span>
          <span {...stylex.props(styles.stand)}>
            <span>{row.status === 'draft' ? m.status_draft() : stand.name}</span>
            {stand.text !== null && (
              <span {...stylex.props(stand.loud !== 'open' && styles.soon)}>{stand.text}</span>
            )}
          </span>
        </span>
        {here && <CheckIcon aria-hidden {...stylex.props(styles.here)} />}
      </button>
    </li>
  )
}

function Rounds({ batchId, onDone }: { batchId: string; onDone: () => void }) {
  const query = useApiQuery(assessmentApi)
  const navigate = usePageNavigate()
  const [search, setSearch] = useState('')
  // typing filters the list, but not on every keystroke: the query settles a
  // moment after the person stops, the same way the list page's does
  const [settled, setSettled] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSettled(search.trim()), 200)
    return () => clearTimeout(timer)
  }, [search])
  const nearby = useQuery({
    ...query.assessment.listBatches.queryOptions({
      query: { ...(settled !== '' ? { q: settled } : {}), limit: String(NEARBY) },
    }),
    staleTime: 30_000,
    // the list holds still while a narrowed one is fetched
    placeholderData: keepPreviousData,
  })
  // the open round first when it is in the answer at all: a search that does
  // not match it simply does not list it, the same as any other round
  const answer = nearby.data?.items ?? []
  const rows = [
    ...answer.filter((row) => row.id === batchId),
    ...answer.filter((row) => row.id !== batchId),
  ]
  return (
    <>
      <div {...stylex.props(styles.search)}>
        <SearchIcon aria-hidden {...stylex.props(styles.glyph)} />
        <input
          {...noAutofill}
          autoFocus
          type="search"
          value={search}
          placeholder={m.batch_search()}
          aria-label={m.batch_search()}
          onChange={(event) => setSearch(event.target.value)}
          {...stylex.props(styles.field)}
        />
        {nearby.isFetching && !nearby.isPending && (
          <Spinner
            aria-label={commonMessages.state_loading()}
            className={stylex.props(styles.glyph).className}
          />
        )}
      </div>
      {nearby.isPending ? (
        // the first open pays for a round trip; rows of the shape that is
        // coming beat an empty box that reads as "none"
        <div {...stylex.props(styles.bones)} data-testid="switcher-loading">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} height={46} radius={10} />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p {...stylex.props(styles.empty)}>
          {(settled !== '' ? m.batch_noMatch : m.batch_switcherOnlyThis)()}
        </p>
      ) : (
        <ul {...stylex.props(styles.list)}>
          {rows.map((row) => (
            <RoundRow
              key={row.id}
              row={row}
              here={row.id === batchId}
              onPick={() => {
                onDone()
                if (row.id !== batchId)
                  navigate('assessment/batch', { params: { batchId: row.id } })
              }}
            />
          ))}
        </ul>
      )}
      <PageLink page="assessment/batches" onClick={onDone} {...stylex.props(styles.all)}>
        {m.batch_back()}
        <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph)} />
      </PageLink>
    </>
  )
}

/** the reader's other applications, each the way to its first page */
function Elsewhere({
  applications,
  onDone,
}: {
  applications: readonly OfferedApplication[]
  onDone: () => void
}) {
  if (applications.length === 0) return null
  return (
    <nav aria-label={m.batch_elsewhere()} {...stylex.props(styles.elsewhere)}>
      {applications.map(({ id, label, icon, path }) => (
        <Link key={id} to={path} onClick={onDone} {...stylex.props(styles.application)}>
          <NamedIcon name={icon} className={stylex.props(styles.applicationGlyph).className} />
          <span {...stylex.props(styles.applicationName)}>{label}</span>
        </Link>
      ))}
    </nav>
  )
}

export function RoundSwitcher({
  batchId,
  from,
  elsewhere = NOWHERE,
  children,
}: {
  batchId: string
  /** where it comes from: under the name it was pressed on, or from the foot of a phone */
  from: 'beside' | 'below'
  /** what else the reader has, where nothing around the round leads to it */
  elsewhere?: readonly OfferedApplication[]
  /** what it opens from */
  children: ReactElement
}) {
  const [open, setOpen] = useState(false)
  const done = () => setOpen(false)
  // a fresh question every time it opens, so the last search is not what
  // greets the next person to press it
  const rounds = open && <Rounds batchId={batchId} onDone={done} />
  if (from === 'below')
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>{children}</SheetTrigger>
        <SheetContent side="bottom" showCloseButton={false} xstyle={styles.hand}>
          <div data-sheet-grab="" {...stylex.props(styles.handHead)}>
            <div aria-hidden {...stylex.props(styles.grip)} />
            <SheetTitle className={stylex.props(styles.handTitle).className}>
              {m.batch_switch()}
            </SheetTitle>
          </div>
          <div {...stylex.props(styles.handBody)}>
            {rounds}
            <Elsewhere applications={elsewhere} onDone={done} />
          </div>
        </SheetContent>
      </Sheet>
    )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="start"
        width="min(92vw, 25rem)"
        aria-label={m.batch_switch()}
        xstyle={styles.panel}
      >
        {rounds}
      </PopoverContent>
    </Popover>
  )
}
