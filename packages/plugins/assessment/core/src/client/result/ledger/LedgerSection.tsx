import * as stylex from '@stylexjs/stylex'
import { AlignLeftIcon, BarChart3Icon } from 'lucide-react'
import type { ReactNode } from 'react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { FilingShut, LedgerAdjustmentView, LedgerGroupView, LedgerSection } from '../ledger.ts'
import { ItemRow } from './LedgerItemRow.tsx'
import { INDENT } from './room.ts'
import { ledgerStyles } from './styles.ts'
import { plain, two } from './words.ts'

// A group of an account and the lighter ones inside it, down to its limit.

/** the same width, asked of the ledger by the stylesheet */
const OUTLINE_QUERY = '@container ledger (min-width: 880px)'
/** the chip row's height, which the bands stick under */
const STRIP_HEIGHT = 44

const styles = stylex.create({
  band: {
    position: 'sticky',
    top: 'var(--q-ledger-sticky-top)',
    zIndex: 4,
    display: 'flex',
    minHeight: 42,
    alignItems: 'center',
    gap: 8,
    paddingInline: { default: 16, [breakpoints.phone]: 12 },
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 70%, ${tokens.surface})`,
    outline: 'none',
  },
  bandBelowNavigation: {
    top: {
      default: `calc(var(--q-ledger-sticky-top) + ${String(STRIP_HEIGHT)}px)`,
      [OUTLINE_QUERY]: 'var(--q-ledger-sticky-top)',
    },
  },
  first: {
    borderTopWidth: 0,
    borderTopLeftRadius: tokens.radiusLg,
    borderTopRightRadius: tokens.radiusLg,
  },
  bandNo: {
    flexShrink: 0,
    fontSize: 11,
    fontWeight: 500,
    letterSpacing: '0.03em',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  bandName: {
    margin: 0,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    fontWeight: 600,
  },
  fullMark: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    height: 17,
    paddingInline: 5,
    borderRadius: 4,
    backgroundColor: `color-mix(in oklab, ${tokens.success} 15%, transparent)`,
    fontSize: 10.5,
    fontWeight: 500,
    color: tokens.successForeground,
  },
  bandNote: {
    flexShrink: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  spacer: { flexGrow: 1, minWidth: 8 },
  figure: { flexShrink: 0, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  bandValue: { fontSize: 15, fontWeight: 600 },
  subValue: { fontSize: 12.5, fontWeight: 600 },
  cap: { fontSize: 12, color: tokens.mutedForeground },
  subBand: {
    display: 'flex',
    minHeight: 32,
    alignItems: 'center',
    gap: 8,
    paddingInlineEnd: { default: 16, [breakpoints.phone]: 12 },
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 30%, ${tokens.surface})`,
  },
  subName: {
    margin: 0,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
  },
  trim: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 8,
    paddingBlock: 9,
    paddingInlineEnd: { default: 16, [breakpoints.phone]: 12 },
    borderTopWidth: 1,
    borderTopStyle: 'dashed',
    borderTopColor: tokens.border,
    backgroundColor: tokens.surfaceInset,
  },
  trimIcon: { width: 14, height: 14, flexShrink: 0, marginTop: 2, color: tokens.mutedForeground },
  trimText: {
    flexGrow: 1,
    minWidth: 0,
    fontSize: 12.5,
    lineHeight: 1.5,
    textWrap: 'pretty',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  trimValue: {
    flexShrink: 0,
    fontSize: 13,
    fontWeight: 500,
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  foot: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    height: 48,
    paddingInline: { default: 16, [breakpoints.phone]: 12 },
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    borderBottomLeftRadius: tokens.radiusLg,
    borderBottomRightRadius: tokens.radiusLg,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 55%, ${tokens.surface})`,
  },
  footLabel: { fontSize: 14, fontWeight: 600 },
  footValue: { fontSize: 16, fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  empty: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 14,
    paddingBlock: 56,
    paddingInline: 16,
    borderRadius: tokens.radiusLg,
    boxShadow: tokens.elevation1,
    backgroundColor: tokens.surface,
    textAlign: 'center',
  },
  emptyMark: { width: 22, height: 22, color: tokens.mutedForeground },
  emptyTitle: { margin: 0, fontSize: 15, fontWeight: 600 },
})

/**
 * One top group - its band and everything under it - or the questions the
 * paper holds itself, or the questions no group holds.
 */
export function Section({
  section,
  first,
  titled,
  withNavigation,
  reader,
  closed,
  shut,
  open,
  fold,
  onToggle,
  onEntryOpen,
  onItemOpen,
  addable,
  onItemAdd,
  holdSection,
  holdBand,
}: {
  section: LedgerSection
  first: boolean
  /** whether the ledger has top groups, so questions outside them need a band of their own */
  titled: boolean
  withNavigation: boolean
  reader: 'owner' | 'staff'
  closed: boolean
  shut: ReadonlyMap<string, FilingShut>
  open: ReadonlySet<string>
  fold: 'account' | 'claims'
  onToggle: (id: string) => void
  onEntryOpen: ((entryId: string) => void) | undefined
  onItemOpen: ((itemId: string) => void) | undefined
  addable: ReadonlySet<string>
  onItemAdd: ((itemId: string) => void) | undefined
  holdSection: (element: HTMLElement | null) => void
  holdBand: (element: HTMLElement | null) => void
}) {
  const group = section.group
  // the paper's own questions are the paper speaking and need no heading;
  // questions no group holds need one only beside groups that have theirs
  const banded = section.kind === 'group' || (section.kind === 'loose' && titled)
  const looseCents = section.rows.reduce(
    (sum, row) => (row.kind === 'item' ? sum + row.cents : sum),
    0,
  )
  return (
    <section
      ref={holdSection}
      data-testid="ledger-group"
      data-group={section.key}
      data-kind={section.kind}
      data-full={group?.full === true ? 'true' : undefined}
      data-pending={group?.pending}
      data-left={group === null || group.leftCents === null ? undefined : two(group.leftCents)}
    >
      {banded && (
        <div
          ref={holdBand}
          tabIndex={-1}
          {...stylex.props(
            styles.band,
            withNavigation && styles.bandBelowNavigation,
            first && styles.first,
          )}
        >
          {group !== null && (
            <span aria-hidden {...stylex.props(styles.bandNo)}>
              {group.no}
            </span>
          )}
          <h2 title={group?.name} {...stylex.props(styles.bandName)}>
            {group?.name ?? m.result_ungrouped()}
          </h2>
          {group?.full === true && (
            <span {...stylex.props(styles.fullMark)}>{m.result_groupFull()}</span>
          )}
          {/* room left and claims still to be decided are promises a closed account cannot keep */}
          {group !== null &&
            !closed &&
            !group.full &&
            (group.pending > 0 || group.leftCents !== null) && (
              <span {...stylex.props(styles.bandNote)}>
                {group.pending > 0
                  ? m.result_groupPending({ count: group.pending })
                  : m.result_groupLeft({ value: two(group.leftCents ?? 0) })}
              </span>
            )}
          <span {...stylex.props(styles.spacer)} />
          <Figure
            cents={group?.cents ?? looseCents}
            capCents={group?.capCents ?? null}
            size="band"
          />
        </div>
      )}
      {section.rows.map((row, index) => {
        if (row.kind === 'group') return <SubBand key={row.id} group={row} />
        if (row.kind === 'adjustment') {
          return <Trim key={`${row.groupId}:limit`} adjustment={row} />
        }
        return (
          <ItemRow
            key={row.id}
            item={row}
            first={!banded && first && index === 0}
            reader={reader}
            closed={closed}
            shut={shut.get(row.id) ?? null}
            open={open.has(row.id)}
            fold={fold}
            onToggle={onToggle}
            onEntryOpen={onEntryOpen}
            onItemOpen={onItemOpen}
            onAdd={onItemAdd !== undefined && addable.has(row.id) ? () => onItemAdd(row.id) : null}
          />
        )
      })}
    </section>
  )
}

function Figure({
  cents,
  capCents,
  size,
}: {
  cents: number
  capCents: number | null
  size: 'band' | 'sub'
}) {
  return (
    <span {...stylex.props(styles.figure)}>
      <span
        {...stylex.props(
          size === 'band' ? styles.bandValue : styles.subValue,
          cents === 0 && ledgerStyles.zero,
          cents < 0 && ledgerStyles.negative,
        )}
      >
        {two(cents)}
      </span>
      {capCents !== null && (
        <span {...stylex.props(styles.cap)}>{` / ${plain(two(capCents))}`}</span>
      )}
    </span>
  )
}

/** a group inside a top group: a lighter heading, not a band that holds */
function SubBand({ group }: { group: LedgerGroupView }) {
  return (
    <div
      data-testid="ledger-subgroup"
      data-group={group.id}
      {...stylex.props(styles.subBand)}
      style={{ paddingInlineStart: 16 + group.depth * INDENT }}
    >
      <span aria-hidden {...stylex.props(styles.bandNo)}>
        {group.no}
      </span>
      <h3 title={group.name} {...stylex.props(styles.subName)}>
        {group.name}
      </h3>
      {group.full && <span {...stylex.props(styles.fullMark)}>{m.result_groupFull()}</span>}
      <span {...stylex.props(styles.spacer)} />
      <Figure cents={group.cents} capCents={group.capCents} size="sub" />
    </div>
  )
}

/** a limit that bit, with what the group came to and the difference written out */
export function Trim({ adjustment }: { adjustment: LedgerAdjustmentView }) {
  const delta = adjustment.deltaCents
  return (
    <div
      data-testid="group-adjustment"
      data-rule={adjustment.rule}
      data-delta={two(delta)}
      {...stylex.props(styles.trim)}
      style={{ paddingInlineStart: 16 + adjustment.depth * INDENT }}
    >
      <AlignLeftIcon aria-hidden {...stylex.props(styles.trimIcon)} />
      <span {...stylex.props(styles.trimText)}>
        {m.result_trim({
          rule: adjustment.rule,
          group: adjustment.name,
          raw: two(adjustment.rawCents),
          limit: two(adjustment.limitCents),
        })}
      </span>
      <span {...stylex.props(styles.trimValue)}>{delta < 0 ? two(delta) : `+${two(delta)}`}</span>
    </div>
  )
}

export function Foot({ total }: { total: number }) {
  return (
    <div {...stylex.props(styles.foot)}>
      <span {...stylex.props(styles.footLabel)}>{m.result_grandTotal()}</span>
      <span {...stylex.props(styles.spacer)} />
      <span {...stylex.props(styles.footValue, total < 0 && ledgerStyles.negative)}>
        {two(total)}
      </span>
    </div>
  )
}

/** a round that asks nothing: the room the ledger would take says so */
export function Nothing({ action }: { action: ReactNode }) {
  return (
    <div data-testid="result-empty" {...stylex.props(styles.empty)}>
      <BarChart3Icon aria-hidden {...stylex.props(styles.emptyMark)} />
      <p {...stylex.props(styles.emptyTitle)}>{m.result_nothingAsked()}</p>
      {action}
    </div>
  )
}
