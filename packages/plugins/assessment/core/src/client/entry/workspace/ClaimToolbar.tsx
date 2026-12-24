import * as stylex from '@stylexjs/stylex'
import { ArrowDownUpIcon, SearchIcon, XIcon } from 'lucide-react'
import { type RefObject, useState } from 'react'
import { Button } from '@qualy/ui/button'
import { GlideAcross } from '@qualy/ui/reveal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Ticker } from '@qualy/ui/ticker'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import * as m from '#messages'
import { UnreadDot } from './marks.tsx'
import { paneStyles } from './pane-styles.ts'
import type { ClaimFilter } from './use-claim-filter.ts'

/** the orders the claims can be read in */
export type Order = 'newest' | 'oldest'

const styles = stylex.create({
  // the filters ride at the top of the pane while the claims scroll under
  toolbar: {
    position: 'sticky',
    zIndex: 5,
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: `color-mix(in oklab, ${tokens.background} 96%, transparent)`,
    backdropFilter: 'blur(6px)',
    paddingBlock: 10,
  },
  toolbarDesk: { top: 0, paddingInline: 28 },
  toolbarCompact: { top: 0, alignItems: 'flex-start', paddingInline: 16 },
  // under the phone's own bar, which is pinned above it
  toolbarPhone: { top: 44 },
  chips: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
  },
  chipsDesk: {
    position: 'relative',
    flexGrow: 0,
    // next to nothing: the search beside them gives up its room first, down
    // to its least; filters that still do not fit take the wrapping toolbar
    flexShrink: 0.01,
    flexWrap: 'nowrap',
    gap: 2,
    overflowX: 'auto',
    scrollbarWidth: 'none',
    borderRadius: 9999,
    backgroundColor: tokens.surfaceMuted,
    padding: 3,
  },
  // the chosen filter's face, one piece sliding from filter to filter
  chipMark: {
    top: 3,
    height: 26,
    borderRadius: 9999,
    backgroundColor: tokens.background,
    boxShadow: '0 1px 2px color-mix(in oklab, black 8%, transparent)',
  },
  chip: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    height: 26,
    borderWidth: 0,
    borderRadius: 9999,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 70%, ${tokens.background})`,
    paddingInline: 11,
    fontSize: 13,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
    cursor: 'pointer',
  },
  // over the sliding face, which is what shows the chosen one
  chipDesk: { position: 'relative', backgroundColor: 'transparent' },
  chipOn: {
    backgroundColor: tokens.background,
    boxShadow: '0 1px 2px color-mix(in oklab, black 8%, transparent)',
    fontWeight: 500,
    color: tokens.foreground,
  },
  chipOnDesk: { backgroundColor: 'transparent', boxShadow: 'none' },
  chipOnCompact: {
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 9%, ${tokens.background})`,
    boxShadow: 'none',
  },
  chipCount: { fontVariantNumeric: 'tabular-nums', color: tokens.mutedForeground },
  chipCountWaits: { color: tokens.warningForeground },
  // gives up its room before the filters do: a filter cut off at the edge
  // is a filter nobody finds
  search: {
    display: 'flex',
    minWidth: 128,
    flexGrow: 0,
    flexShrink: 1,
    flexBasis: 220,
    alignItems: 'center',
    gap: 6,
    // the height of the order key and the filters beside it
    height: 32,
    borderRadius: 8,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    paddingLeft: 9,
    paddingRight: 8,
    color: tokens.mutedForeground,
  },
  searchIcon: { width: 13, height: 13, flexShrink: 0 },
  searchInput: {
    minWidth: 0,
    flexGrow: 1,
    height: 30,
    borderWidth: 0,
    outline: 'none',
    backgroundColor: 'transparent',
    fontSize: 12.5,
    color: tokens.foreground,
    // the box has a key of its own for this, and browsers draw another
    '::-webkit-search-cancel-button': { display: 'none' },
  },
  searchClose: {
    display: 'inline-flex',
    width: 18,
    height: 18,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 9999,
    backgroundColor: tokens.surfaceMuted,
    color: tokens.surfaceMutedForeground,
    cursor: 'pointer',
  },
  sortIcon: { width: 14, height: 14, flexShrink: 0 },
  sortSeat: { flexShrink: 0 },
  sortFace: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    verticalAlign: 'middle',
    // the filters' size, beside them in the same row
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
  },
})

/** the filters of a question's claims, a search among them, and their order */
export function ClaimToolbar({
  wide,
  phone,
  row,
  mark,
  filter,
  search,
  order,
  onNarrow,
  onSearch,
  onOrder,
}: {
  /** in one row, against the narrower shape where the filters wrap */
  wide: boolean
  phone: boolean
  row: RefObject<HTMLDivElement | null> | undefined
  /** where the chosen filter sits in the row; null until it was measured */
  mark: { readonly left: number; readonly width: number } | null
  filter: ClaimFilter
  search: string
  order: Order
  /** another list is in view, and starts from its first claims */
  onNarrow: () => void
  onSearch: (value: string) => void
  onOrder: (order: Order) => void
}) {
  const [searchOpen, setSearchOpen] = useState(false)
  return (
    <div
      data-testid="entries-toolbar"
      data-shape={wide ? 'row' : 'wrap'}
      {...stylex.props(
        styles.toolbar,
        wide ? styles.toolbarDesk : styles.toolbarCompact,
        phone && styles.toolbarPhone,
      )}
    >
      <div
        ref={row}
        role="group"
        aria-label={m.entries_filterLabel()}
        {...stylex.props(styles.chips, wide && styles.chipsDesk)}
      >
        {wide && mark !== null && (
          <GlideAcross
            left={mark.left}
            width={mark.width}
            className={stylex.props(styles.chipMark).className}
          />
        )}
        {filter.offered.map((one) => {
          const on = one.key === filter.active
          return (
            <button
              key={one.key}
              type="button"
              aria-pressed={on}
              data-chip={one.key}
              data-count={one.count}
              data-unread={one.news || undefined}
              onClick={() => {
                filter.choose(one.key)
                onNarrow()
              }}
              {...stylex.props(
                styles.chip,
                wide && styles.chipDesk,
                on && styles.chipOn,
                on && !wide && styles.chipOnCompact,
                on && wide && mark !== null && styles.chipOnDesk,
              )}
            >
              {one.label()}
              <span {...stylex.props(styles.chipCount, one.urgent && styles.chipCountWaits)}>
                <Ticker value={String(one.count)} />
              </span>
              {one.news && (
                <>
                  <UnreadDot />
                  <VisuallyHidden>{m.entry_holdsUnread()}</VisuallyHidden>
                </>
              )}
            </button>
          )
        })}
      </div>
      {wide && <span {...stylex.props(paneStyles.spacer)} />}
      {searchOpen || search !== '' || wide ? (
        <label data-testid="entries-search" {...stylex.props(styles.search)}>
          <SearchIcon aria-hidden {...stylex.props(styles.searchIcon)} />
          <input
            type="search"
            aria-label={m.entries_search()}
            placeholder={m.entries_search()}
            value={search}
            onChange={(event) => {
              onSearch(event.target.value)
              onNarrow()
            }}
            {...stylex.props(styles.searchInput)}
          />
          {!wide && (
            <button
              type="button"
              aria-label={m.entries_searchClose()}
              onClick={() => {
                onSearch('')
                setSearchOpen(false)
              }}
              {...stylex.props(styles.searchClose)}
            >
              <XIcon aria-hidden width={10} height={10} />
            </button>
          )}
        </label>
      ) : (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={m.entries_search()}
          onClick={() => setSearchOpen(true)}
        >
          <SearchIcon aria-hidden />
        </Button>
      )}
      {/* the order is chosen from a list that shows the one in force, and
          takes effect on the choice, not on a press that flips it unseen */}
      <Select value={order} onValueChange={(next) => onOrder(next as Order)}>
        <SelectTrigger
          size="sm"
          // a quiet key at every width: the order is a way of reading the
          // list, not a field of it, and it still says the order in force -
          // with a field's edge in the row where the search is a field
          quiet={wide ? 'framed' : true}
          aria-label={m.entries_sortLabel()}
          data-testid="entries-sort"
          data-order={order}
          xstyle={styles.sortSeat}
        >
          <span {...stylex.props(styles.sortFace)}>
            <ArrowDownUpIcon aria-hidden {...stylex.props(styles.sortIcon)} />
            {wide ? (
              <SelectValue />
            ) : (
              <>
                {/* in a word for the eye, and in full for a screen reader */}
                <span aria-hidden data-testid="entries-sort-word">
                  {(order === 'oldest' ? m.entries_sortOldestShort : m.entries_sortNewestShort)()}
                </span>
                <VisuallyHidden>
                  <SelectValue />
                </VisuallyHidden>
              </>
            )}
          </span>
        </SelectTrigger>
        {/* the key ends the toolbar: its list opens from that end, over the
            claims, not across into the column beside them */}
        <SelectContent align="end">
          <SelectItem value="newest">{m.entries_sortNewest()}</SelectItem>
          <SelectItem value="oldest">{m.entries_sortOldest()}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}
