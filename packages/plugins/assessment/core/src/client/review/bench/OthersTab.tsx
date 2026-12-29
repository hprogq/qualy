import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, SearchIcon } from 'lucide-react'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { generated } from '@qualy/ui/generated'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OutlineRows } from '@qualy/ui/outline'
import { useFind } from '@qualy/web-table/use-find'
import {
  OTHER_ORDERS,
  OTHER_PLACES,
  type OtherOrder,
  type OtherPlace,
  type OtherState,
} from '../../../review/other-states.ts'
import { ClaimRing } from '../../claims/ClaimRing.tsx'
import type { ClaimState } from '../../claims/model.ts'
import { partWord, points, titleOf } from '../../claims/words.ts'
import type { OtherClaimDto } from '../dto.ts'
import { HintMark, Sparkle } from './HintMarks.tsx'
import type { Hints } from './hints.ts'
import { OTHER_STATE_WORD } from './other-words.ts'
import { isAgain, markOf, type OtherMark, repeatOf } from './repeats.ts'
import type { Others } from './use-others.ts'
import * as m from '#messages'

// Everything else this person handed in, here and in earlier rounds, for the
// reader to see whether one of them is the same activity again. Whether it is
// is theirs to say: the list puts what stands closest first - what somebody
// who looked before has something to say of, and after it by the words they
// were filed in - and says where the very same file came with both.

const styles = stylex.create({
  bar: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 3,
    marginInline: -10,
    paddingInline: 10,
    paddingBlockStart: 14,
    backgroundColor: 'var(--bench-side-ground)',
  },
  tools: { display: 'flex', gap: 8 },
  find: { flexGrow: 1, flexShrink: 1, flexBasis: '0%', minWidth: 0 },
  input: {
    height: { default: 34, [breakpoints.phone]: 44 },
    fontSize: { default: 13.5, [breakpoints.phone]: 16 },
  },
  glyph: { width: 14, height: 14 },
  order: {
    height: { default: 34, [breakpoints.phone]: 44 },
    flexShrink: 0,
    gap: 6,
    paddingInline: 11,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    fontWeight: 400,
  },
  orderGlyph: { width: 13, height: 13, flexShrink: 0, color: tokens.mutedForeground },
  // ---- where they were filed ----
  places: {
    display: 'flex',
    gap: 4,
    marginInline: -6,
    paddingBlock: '10px 2px',
    overflowX: 'auto',
    scrollbarWidth: 'none',
  },
  place: {
    height: { default: 28, [breakpoints.phone]: 40 },
    flexShrink: 0,
    paddingInline: 10,
    borderRadius: 8,
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  placeOn: { fontWeight: 600, color: tokens.foreground, backgroundColor: tokens.surfaceMuted },
  // ---- what came of comparing them ----
  told: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    margin: 0,
    paddingBlock: '12px 5px',
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  toldSays: { fontWeight: 500 },
  toldDue: { fontWeight: 600, color: tokens.warningForeground },
  // ---- one of them ----
  row: {
    display: 'grid',
    boxSizing: 'border-box',
    width: 'calc(100% + 20px)',
    gridTemplateColumns: '18px minmax(0, 1fr) auto',
    alignItems: 'center',
    columnGap: 10,
    marginInline: -10,
    paddingBlock: '8px 9px',
    paddingInline: 10,
    borderRadius: 9,
    lineHeight: { default: '21px', [breakpoints.phone]: '24px' },
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  open: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  worth: { fontWeight: 600, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  under: {
    display: 'flex',
    gridColumnStart: 2,
    gridColumnEnd: -1,
    minWidth: 0,
    alignItems: 'center',
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: { default: '20px', [breakpoints.phone]: '21px' },
    color: tokens.mutedForeground,
  },
  due: { gap: 3, marginInlineStart: -4 },
  dueSays: { color: tokens.warningForeground },
  dueFew: { flexShrink: 0, marginInlineEnd: 6 },
  none: { margin: 0, paddingBlock: 20, color: tokens.mutedForeground },
  more: { marginBlock: 8, marginInlineStart: -10 },
})

const RING: Readonly<Record<OtherState, ClaimState>> = {
  asked: 'todo',
  returned: 'todo',
  review: 'review',
  refused: 'refused',
  settled: 'settled',
}

/** where it was filed, and what tells it from another of the same name */
const underOf = ({ batch, itemTitle, name, telling }: OtherClaimDto): string =>
  [
    batch?.name ?? m.bench_hereToo(),
    ...(name.length === 0 ? [] : [itemTitle]),
    ...telling.map(partWord),
  ].join(m.records_comma())

function Row({
  claim,
  mark,
  open,
  onOpen,
}: {
  claim: OtherClaimDto
  mark: OtherMark | null
  open: boolean
  onOpen: () => void
}) {
  const title = titleOf(claim.name, claim.itemTitle)
  const under = underOf(claim)
  return (
    <button
      type="button"
      data-testid="other-claim"
      data-entry={claim.entryId}
      data-due={mark?.due != null || undefined}
      aria-current={open || undefined}
      onClick={onOpen}
      {...stylex.props(styles.row, open && styles.open)}
    >
      <ClaimRing state={RING[claim.state]} course={claim} size={17} />
      <span title={title} {...stylex.props(styles.cut)}>
        {title}
      </span>
      <span {...stylex.props(styles.worth)}>
        {claim.worth === null ? OTHER_STATE_WORD[claim.state]() : points(claim.worth)}
      </span>
      <span title={under} {...stylex.props(styles.under)}>
        <span {...stylex.props(styles.cut)}>{under}</span>
      </span>
      {mark !== null && (
        <span
          title={[mark.due, mark.says].filter(Boolean).join(m.records_comma())}
          {...stylex.props(styles.under, mark.due !== null && styles.due)}
        >
          {mark.due !== null && (
            <>
              <HintMark tone="odd" />
              <span
                {...stylex.props(styles.dueSays, mark.says === null ? styles.cut : styles.dueFew)}
              >
                {mark.due}
              </span>
            </>
          )}
          {mark.says !== null && <span {...stylex.props(styles.cut)}>{mark.says}</span>}
        </span>
      )}
    </button>
  )
}

const ORDER_WORD: Readonly<Record<OtherOrder, () => string>> = {
  near: m.bench_orderNear,
  latest: m.bench_orderLatest,
}

function OrderMenu({ others }: { others: Others }) {
  return (
    <DropdownMenu align="end">
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          aria-label={m.bench_orderBy({ order: ORDER_WORD[others.order]() })}
          data-testid="others-order"
          className={stylex.props(styles.order).className}
        >
          {ORDER_WORD[others.order]()}
          <ChevronDownIcon aria-hidden {...stylex.props(styles.orderGlyph)} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuRadioGroup
          value={others.order}
          onValueChange={(order) => others.setOrder(order as OtherOrder)}
        >
          {OTHER_ORDERS.map((order) => (
            <DropdownMenuRadioItem key={order} value={order}>
              {ORDER_WORD[order]()}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const PLACE_WORD: Readonly<Record<OtherPlace, () => string>> = {
  item: m.bench_placeItem,
  round: m.bench_placeRound,
  elsewhere: m.bench_placeElsewhere,
}

/** where those stand that are listed; a place nothing stands at is not offered */
function Places({ others }: { others: Others }) {
  const { all, many, place, setPlace } = others
  const there = OTHER_PLACES.filter((one) => many[one] > 0)
  if (there.length < 2) return null
  return (
    <div role="group" aria-label={m.bench_places()} {...stylex.props(styles.places)}>
      {[null, ...there].map((one) => (
        <button
          key={one ?? 'all'}
          type="button"
          aria-pressed={one === place}
          data-place={one ?? 'all'}
          onClick={() => setPlace(one)}
          {...stylex.props(styles.place, one === place && styles.placeOn)}
        >
          {one === null ? m.bench_placeAll() : PLACE_WORD[one]()} {one === null ? all : many[one]}
        </button>
      ))}
    </div>
  )
}

/** what came of comparing them, where somebody did */
function Compared({ hints }: { hints: Hints | null }) {
  if (hints === null || (hints.compared ?? 0) === 0) return null
  const again = hints.repeats.filter(isAgain).length
  return (
    <p role="status" {...stylex.props(styles.told)}>
      <Sparkle />
      <span {...stylex.props(generated.ink, styles.toldSays)}>
        {m.bench_compared({ count: hints.compared! })}
      </span>
      {again > 0 ? (
        <b {...stylex.props(styles.toldDue)}>{m.bench_comparedAgain({ count: again })}</b>
      ) : (
        <span>{m.bench_comparedNone()}</span>
      )}
    </p>
  )
}

export function OthersTab({
  others,
  hints,
  itemId,
  openId,
  onOpen,
}: {
  others: Others
  /** what somebody who looked before says of some of them */
  hints: Hints | null
  /** the question the judged claim is on */
  itemId: string
  /** the one that stands open beside the papers */
  openId: string | null
  onOpen: (entryId: string) => void
}) {
  const failures = useLoadFailure()
  const { list, all, items, place } = others
  const find = useFind(others.search, others.setSearch)
  const placeOf = (claim: OtherClaimDto): OtherPlace =>
    claim.batch !== null ? 'elsewhere' : claim.itemId === itemId ? 'item' : 'round'
  // what somebody has something to say of is the closest there is
  const first =
    others.order === 'near' && others.search.trim() === ''
      ? (hints?.repeats ?? [])
          .map(({ claim }) => claim)
          .filter((claim) => place === null || placeOf(claim) === place)
      : []
  const met = new Set(first.map(({ entryId }) => entryId))
  const shown = [...first, ...items.filter(({ entryId }) => !met.has(entryId))]
  return (
    <div data-testid="bench-others">
      {all > 0 && (
        <div {...stylex.props(styles.bar)}>
          <div {...stylex.props(styles.tools)}>
            <Input
              type="search"
              aria-label={m.bench_findOthers()}
              placeholder={m.bench_findOthers()}
              lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
              wrapperXstyle={styles.find}
              className={stylex.props(styles.input).className}
              {...find}
            />
            {all > 1 && <OrderMenu others={others} />}
          </div>
          <Places others={others} />
        </div>
      )}
      <Compared hints={hints} />
      <AsyncSection
        pending={list.isPending && !list.isError}
        error={list.isError && list.data === undefined ? failures.of(list.error) : null}
        retrying={list.isFetching}
        headingLevel={3}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void list.refetch()}
        skeleton={<OutlineRows rows={5} lead="ring" />}
      >
        {shown.map((claim) => (
          <Row
            key={claim.entryId}
            claim={claim}
            mark={markOf(claim, repeatOf(hints, claim.entryId))}
            open={claim.entryId === openId}
            onOpen={() => onOpen(claim.entryId)}
          />
        ))}
        {shown.length === 0 && (
          <p role="status" {...stylex.props(styles.none)}>
            {(all === 0 ? m.bench_othersNone : m.bench_othersNoMatch)()}
          </p>
        )}
        {list.hasNextPage && (
          <Button
            variant="ghost"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
            className={stylex.props(styles.more).className}
          >
            {m.bench_othersMore()}
          </Button>
        )}
      </AsyncSection>
    </div>
  )
}
