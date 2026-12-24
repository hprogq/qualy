import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, InfoIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { type ItemDto, recordedOnly } from '../model.ts'
import type { StructureRow } from '../standing.ts'
import { useCalcLine } from './calc.ts'
import { badgeOf, chainOf, type Outline, rowWordOf, two } from './model.ts'

const PHONE = '@media (max-width: 767.98px)'

const BELOW_DESK = '@media (max-width: 1279.98px)'

/** where the requirements stand in a column of their own, beside the pane */
const DESK = '@media (min-width: 1280px)'

const styles = stylex.create({
  head: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 10,
    paddingInline: { default: 28, [BELOW_DESK]: 22, [PHONE]: 16 },
    paddingTop: { default: 22, [PHONE]: 14 },
    paddingBottom: { default: 18, [PHONE]: 14 },
  },
  crumbs: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    margin: 0,
    padding: 0,
    listStyle: 'none',
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  crumb: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    borderWidth: 0,
    backgroundColor: 'transparent',
    padding: 0,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  crumbNo: { fontVariantNumeric: 'tabular-nums' },
  crumbRule: { color: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)` },
  titleLine: { display: 'flex', alignItems: 'flex-start', gap: 12 },
  titleNo: {
    flexShrink: 0,
    fontSize: { default: 20, [PHONE]: 18 },
    lineHeight: 1.3,
    fontWeight: 600,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  title: {
    margin: 0,
    minWidth: 0,
    flexGrow: 1,
    flexBasis: '0%',
    fontSize: { default: 20, [PHONE]: 18 },
    lineHeight: 1.3,
    fontWeight: 600,
    letterSpacing: '-0.015em',
    overflowWrap: 'anywhere',
  },
  titleGone: {
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
    textDecorationColor: `color-mix(in oklab, ${tokens.mutedForeground} 45%, transparent)`,
  },
  badge: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    height: 30,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceMuted,
    paddingInline: 10,
    fontSize: 12.5,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  facts: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  fact: { display: 'inline-flex', alignItems: 'center', gap: 8 },
  factRule: { width: 1, height: 10, backgroundColor: tokens.border },
  factNegative: { color: tokens.danger },
  tag: {
    display: 'inline-flex',
    alignItems: 'center',
    height: 20,
    borderRadius: 5,
    paddingInline: 7,
    fontSize: 12,
    fontWeight: 500,
  },
  tagWaits: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 16%, transparent)`,
    color: tokens.warningForeground,
  },
  tagCounts: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 15%, transparent)`,
    color: tokens.successForeground,
  },
  tagMoving: { backgroundColor: tokens.surfaceMuted, color: tokens.surfaceMutedForeground },
  tagOpen: { boxShadow: `inset 0 0 0 1px ${tokens.border}`, color: tokens.mutedForeground },
  asideKey: {
    display: { default: 'flex', [DESK]: 'none' },
    minWidth: 0,
    alignItems: 'center',
    gap: 8,
    height: 38,
    marginTop: 2,
    borderWidth: 0,
    borderRadius: 10,
    backgroundColor: tokens.background,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    paddingLeft: 12,
    paddingRight: 10,
    textAlign: 'left',
    cursor: 'pointer',
  },
  asideKeyIcon: { width: 15, height: 15, flexShrink: 0, color: tokens.surfaceMutedForeground },
  asideKeyWord: { flexShrink: 0, fontSize: 13, fontWeight: 500 },
  asideKeySummary: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  asideKeyChevron: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
})

/** what a question is, where it sits and what it pays, over its claims */
export function PaneHead({
  outline,
  row,
  item,
  scored,
  action,
  onGoto,
  onRequirements,
}: {
  outline: Outline
  row: StructureRow
  item: ItemDto
  scored: boolean
  /** the key beside the title, or what stands there where there is none */
  action: ReactNode
  onGoto: (id: string) => void
  onRequirements: () => void
}) {
  const calc = useCalcLine()
  const counted = row.right === '' ? 0 : Number(row.right)
  const chain = chainOf(outline, row)
  const word = rowWordOf(row)
  const facts = [
    calc(item),
    item.itemType === 'constant' || recordedOnly(item)
      ? null
      : item.maxEntries !== null
        ? m.myEntries_headMost({ count: item.maxEntries })
        : m.entries_noLimit(),
    item.itemType === 'declaration' ? m.entries_nothingToFill() : null,
  ].filter((fact): fact is string => fact !== null)
  const tagTone =
    row.tag === 'supplement' || row.tag === 'needs_revision'
      ? styles.tagWaits
      : row.tag === 'approved' || row.tag === 'granted'
        ? styles.tagCounts
        : row.tag === 'open' || row.tag === 'rejected' || row.tag === 'voided' || row.tag === null
          ? styles.tagOpen
          : styles.tagMoving
  return (
    <div {...stylex.props(styles.head)}>
      {chain.length > 0 && (
        <ol aria-label={m.entries_whereLabel()} {...stylex.props(styles.crumbs)}>
          {chain.map((section) => (
            <li key={section.id} {...stylex.props(styles.fact)}>
              <button
                type="button"
                onClick={() => onGoto(section.id)}
                {...stylex.props(styles.crumb)}
              >
                <span {...stylex.props(styles.crumbNo)}>{outline.numbers.get(section.id)}</span>
                {section.name}
              </button>
              <span aria-hidden {...stylex.props(styles.crumbRule)}>
                /
              </span>
            </li>
          ))}
        </ol>
      )}
      <div {...stylex.props(styles.titleLine)}>
        <span aria-hidden {...stylex.props(styles.titleNo)}>
          {outline.numbers.get(row.id)}.
        </span>
        <h2
          tabIndex={-1}
          data-pane-title=""
          {...stylex.props(styles.title, item.status === 'voided' && styles.titleGone)}
        >
          {item.title}
        </h2>
        {action}
      </div>
      <div {...stylex.props(styles.facts)}>
        {word !== null && (
          <span
            data-testid="item-tag"
            data-tag={row.tag ?? ''}
            {...stylex.props(styles.tag, tagTone)}
          >
            {word()}
          </span>
        )}
        {facts.map((fact, index) => (
          <span key={fact} {...stylex.props(styles.fact)}>
            {(index > 0 || word !== null) && (
              <span aria-hidden {...stylex.props(styles.factRule)} />
            )}
            {fact}
          </span>
        ))}
        {scored && counted !== 0 && (
          <span {...stylex.props(styles.fact, counted < 0 && styles.factNegative)} data-scored>
            <span aria-hidden {...stylex.props(styles.factRule)} />
            {(counted < 0 ? m.entries_deductedFact : m.entries_countedFact)({
              value: two(Math.abs(counted)),
            })}
          </span>
        )}
      </div>
      {/* the requirements have a column of their own only at a desk, which
          the stylesheet answers */}
      <button
        type="button"
        data-testid="requirements-key"
        onClick={onRequirements}
        {...stylex.props(styles.asideKey)}
      >
        <InfoIcon aria-hidden {...stylex.props(styles.asideKeyIcon)} />
        <span {...stylex.props(styles.asideKeyWord)}>{m.entries_requirements()}</span>
        <span {...stylex.props(styles.asideKeySummary)}>{facts.join(m.entries_listJoin())}</span>
        <ChevronRightIcon aria-hidden {...stylex.props(styles.asideKeyChevron)} />
      </button>
    </div>
  )
}

/** why a question has no key, in the key's place */
export function PaneBadge({ word }: { word: ReturnType<typeof badgeOf> }) {
  return word === null ? null : (
    <span data-testid="item-badge" {...stylex.props(styles.badge)}>
      {word()}
    </span>
  )
}
