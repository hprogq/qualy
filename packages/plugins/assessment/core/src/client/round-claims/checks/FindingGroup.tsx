import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { allotted } from '@qualy/web-table/drawing'
import * as m from '#messages'

// One thing worth a look: what the claims in it have in common, how they
// differ, and the claims themselves under it.

const styles = stylex.create({
  group: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  head: {
    display: 'flex',
    boxSizing: 'border-box',
    width: { default: 'calc(100% + 24px)', [breakpoints.phone]: '100%' },
    minHeight: 58,
    marginInline: { default: -12, [breakpoints.phone]: 0 },
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 18,
    rowGap: 6,
    paddingBlock: 8,
    paddingInline: { default: 12, [breakpoints.phone]: layout.pageGutter },
    borderRadius: { default: 9, [breakpoints.phone]: 0 },
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  chevron: {
    width: 14,
    height: 14,
    flexShrink: 0,
    marginInlineEnd: -8,
    color: tokens.mutedForeground,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(90deg)' },
  onward: { marginInlineStart: -8, marginInlineEnd: 0 },
  named: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 170 },
  name: {
    display: 'block',
    fontWeight: 500,
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
  },
  about: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  bits: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    height: 16,
    flexGrow: 0,
    flexShrink: 1,
    flexBasis: 168,
    alignItems: 'center',
    gap: 2,
  },
  bit: {
    height: 10,
    flexGrow: 0,
    flexShrink: 1,
    flexBasis: 9,
    borderRadius: 1.5,
    backgroundColor: marks.past,
  },
  bitOdd: { height: 16, backgroundColor: marks.due },
  values: {
    display: 'flex',
    flexGrow: 0,
    flexShrink: 0,
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    columnGap: 16,
    minWidth: { default: 176, [breakpoints.phone]: 0 },
  },
  value: { whiteSpace: 'nowrap' },
  said: { marginInlineEnd: 6, fontWeight: 600 },
  odd: { color: tokens.warningForeground },
  many: { fontSize: 13, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  box: {
    marginBlockEnd: 14,
    marginInline: { default: 0, [breakpoints.phone]: layout.pageGutter },
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 10,
    overflow: 'hidden',
  },
  foot: {
    display: 'flex',
    minHeight: 48,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingInlineStart: 14,
    paddingInlineEnd: 10,
    paddingBlock: 6,
    fontSize: 13,
    color: tokens.mutedForeground,
    backgroundColor: tokens.surfaceInset,
  },
  footSays: { flexGrow: 1 },
})

/** as many pieces as the claims of a group are drawn in at most */
const PIECES = 20
/** as many values as stand beside a name; the others are among its claims */
const FEW_VALUES = 3

export interface GroupValue {
  readonly said: string
  readonly many: number
}

/** how the claims of a group fall into the values they were given, the odd ones raised */
function Shares({ values }: { values: readonly GroupValue[] }) {
  const all = values.reduce((sum, { many }) => sum + many, 0)
  const given = allotted(
    values.map(({ many }) => many),
    Math.min(PIECES, all),
  )
  return (
    <span aria-hidden {...stylex.props(styles.bits)}>
      {given.flatMap((many, at) =>
        Array.from({ length: many }, (_, index) => (
          <span key={`${at}:${index}`} {...stylex.props(styles.bit, at > 0 && styles.bitOdd)} />
        )),
      )}
    </span>
  )
}

export function FindingGroup({
  id,
  name,
  about = [],
  values,
  says,
  open,
  onToggle,
  children,
  foot,
  keys,
}: {
  id: string
  name: ReactNode
  /** a few words under the name, a line each */
  about?: readonly string[]
  /** what its claims were given, the most frequent first, where that is what differs */
  values?: readonly GroupValue[]
  /** how many there are, where there is nothing to compare */
  says?: string
  /** whether its claims are listed; none where it leads elsewhere instead */
  open?: boolean
  onToggle: () => void
  children?: ReactNode
  /** what is said under its claims, and what may be done with them */
  foot?: ReactNode
  keys?: ReactNode
}) {
  return (
    <section data-finding={id} {...stylex.props(styles.group)}>
      <button
        type="button"
        {...(open === undefined ? {} : { 'aria-expanded': open })}
        onClick={onToggle}
        {...stylex.props(styles.head)}
      >
        {open !== undefined && (
          <ChevronRightIcon aria-hidden {...stylex.props(styles.chevron, open && styles.turned)} />
        )}
        <span {...stylex.props(styles.named)}>
          <span {...stylex.props(styles.name)}>{name}</span>
          {about.map((line) => (
            <span key={line} {...stylex.props(styles.about)}>
              {line}
            </span>
          ))}
        </span>
        {values !== undefined && <Shares values={values} />}
        <span {...stylex.props(styles.values)}>
          {values === undefined ? (
            <span {...stylex.props(styles.many)}>{says}</span>
          ) : (
            values.slice(0, FEW_VALUES).map(({ said, many }, at) => (
              <span key={said} {...stylex.props(styles.value)}>
                <span {...stylex.props(styles.said, at > 0 && styles.odd)}>{said}</span>
                <span {...stylex.props(styles.many)}>{m.records_many({ count: many })}</span>
              </span>
            ))
          )}
          {values !== undefined && values.length > FEW_VALUES && (
            <span {...stylex.props(styles.value, styles.many)}>
              {m.records_moreValues({ count: values.length - FEW_VALUES })}
            </span>
          )}
        </span>
        {open === undefined && (
          <ChevronRightIcon aria-hidden {...stylex.props(styles.chevron, styles.onward)} />
        )}
      </button>
      {open === true && (
        <div {...stylex.props(styles.box)}>
          {children}
          <div {...stylex.props(styles.foot)}>
            <span {...stylex.props(styles.footSays)}>{foot}</span>
            {keys}
          </div>
        </div>
      )}
    </section>
  )
}
