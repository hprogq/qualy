import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Skeleton } from '@qualy/ui/skeleton'
import { useBenchWidths } from './bench-columns.tsx'
import { benchLayout } from './workbench.stylex.ts'

// The workbench before its answer, in the workbench's own shape: whose
// filing it is across the top, then the three columns in their order and at
// their widths - how the filing has been handled, what was filed, the terms
// it is judged under - each under its name and in its parts, and the keys
// that decide it along the foot. A grey slab said only that something was
// coming; the outline says what, and the answer lands in it instead of
// replacing it. Columns at proportions of their own, in another order, sent
// every rule across the screen the moment the round arrived.

const LG = '@media (min-width: 1024px)'
const PHONE = '@media (max-width: 767.98px)'

const styles = stylex.create({
  seat: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  // the person's bar: the way back, a face, the name and number, and the
  // way along the run at the far end (PersonStrip)
  strip: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: { default: 8, [LG]: 10 },
    minHeight: 56,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    paddingInline: { default: 8, [LG]: 16 },
  },
  face: { display: { default: 'block', [PHONE]: 'none' } },
  who: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 6 },
  along: { display: 'flex', flexShrink: 0, alignItems: 'center', gap: 6 },
  // the strip that names the three parts where they are paged (PartStrip)
  parts: {
    display: { default: 'flex', [LG]: 'none' },
    flexShrink: 0,
    height: 36,
    alignItems: 'center',
    justifyContent: 'space-around',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  bench: {
    display: 'grid',
    minHeight: 0,
    flexGrow: 1,
    overflow: 'hidden',
    gridTemplateColumns: { default: 'minmax(0, 1fr)', [LG]: benchLayout.columns },
    gridTemplateRows: 'minmax(0, 1fr)',
  },
  column: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    overflow: 'hidden',
  },
  // the filing's and the terms' left rule, as the columns draw it
  ruled: {
    borderLeftWidth: { default: 0, [LG]: 1 },
    borderLeftStyle: 'solid',
    borderLeftColor: tokens.border,
  },
  // the two columns a phone pages to rather than opens on
  wideOnly: { display: { default: 'none', [LG]: 'flex' } },
  // a column's name over its parts (ColumnHead)
  head: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    boxSizing: 'border-box',
    paddingInline: { default: 16, [LG]: 20 },
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  headDeskOnly: { display: { default: 'none', [LG]: 'flex' } },
  room: { flexGrow: 1 },
  // a part (WorkbenchSection): its heading row, then what it holds
  part: {
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  partHead: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingInline: { default: 16, [LG]: 20 },
  },
  partBody: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    paddingInline: { default: 16, [LG]: 20 },
    paddingBottom: 16,
  },
  pair: { display: 'flex', flexDirection: 'column', gap: 8 },
  fields: { display: 'flex', flexDirection: 'column', gap: 20 },
  line: { display: 'flex', alignItems: 'center', gap: 12 },
  step: { display: 'flex', alignItems: 'flex-start', gap: 10 },
  stepWords: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 7 },
  // the keys that decide it (DecisionBar): the routing pair, room, and the
  // two verdicts; on a phone two rows of two
  foot: {
    display: 'flex',
    flexShrink: 0,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingInline: { default: 12, [LG]: 16 },
    paddingBlock: { default: 10, [LG]: 12 },
  },
  keys: {
    display: { default: 'flex', [PHONE]: 'grid' },
    flexGrow: 1,
    gridTemplateColumns: { default: null, [PHONE]: 'repeat(2, minmax(0, 1fr))' },
    alignItems: 'center',
    gap: 8,
  },
  keysRoom: { flexGrow: 1, display: { default: 'block', [PHONE]: 'none' } },
})

const bar = (width: string, height = 11) => <Skeleton height={height} width={width} radius={4} />

export function BenchSkeleton() {
  const widths = useBenchWidths()
  return (
    <div
      {...stylex.props(styles.seat)}
      role="presentation"
      aria-hidden
      data-testid="bench-skeleton"
    >
      <div {...stylex.props(styles.strip)}>
        <Skeleton height={32} width={32} radius={8} />
        <span {...stylex.props(styles.face)}>
          <Skeleton height={36} width={36} radius={9999} />
        </span>
        <div {...stylex.props(styles.who)}>
          {bar('9rem', 14)}
          {bar('14rem', 10)}
        </div>
        <div {...stylex.props(styles.along)}>
          {bar('3.5rem', 12)}
          <Skeleton height={32} width={32} radius={8} />
          <Skeleton height={32} width={32} radius={8} />
        </div>
      </div>
      <div {...stylex.props(styles.parts)}>
        {bar('4rem', 12)}
        {bar('4rem', 12)}
        {bar('4rem', 12)}
      </div>
      <div {...stylex.props(styles.bench)} style={widths} data-testid="bench-skeleton-columns">
        <FlowOutline />
        <FilingOutline />
        <TermsOutline />
      </div>
      <div {...stylex.props(styles.foot)}>
        <div {...stylex.props(styles.keys)}>
          <Skeleton height={36} width="6rem" radius={8} />
          <Skeleton height={36} width="7.5rem" radius={8} />
          <span {...stylex.props(styles.keysRoom)} />
          <Skeleton height={36} width="5.5rem" radius={8} />
          <Skeleton height={36} width="5.5rem" radius={8} />
        </div>
      </div>
    </div>
  )
}

/** a part: its name and what it comes to on one row, then what it holds */
function Part({
  name,
  summary,
  children,
}: {
  name: string
  summary?: string
  children: ReactNode
}) {
  return (
    <div {...stylex.props(styles.part)}>
      <div {...stylex.props(styles.partHead)}>
        {bar(name, 13)}
        <span {...stylex.props(styles.room)} />
        {summary !== undefined && bar(summary, 10)}
        <Skeleton height={12} width={12} radius={3} />
      </div>
      <div {...stylex.props(styles.partBody)}>{children}</div>
    </div>
  )
}

/** how the filing has been handled: the last word, earlier rounds, this round */
function FlowOutline() {
  return (
    <div {...stylex.props(styles.column, styles.wideOnly)}>
      <div {...stylex.props(styles.head, styles.headDeskOnly)}>
        {bar('4.5rem', 14)}
        <Skeleton height={20} width={44} radius={9999} />
        <span {...stylex.props(styles.room)} />
        {bar('5rem', 12)}
      </div>
      <Part name="5rem" summary="7rem">
        <Skeleton height={48} width="100%" radius={12} />
      </Part>
      <Part name="4rem" summary="2.5rem">
        {['62%', '48%', '54%'].map((width, index) => (
          <div key={index} {...stylex.props(styles.line)}>
            {bar(width, 12)}
            <span {...stylex.props(styles.room)} />
            {bar('5.5rem', 10)}
          </div>
        ))}
      </Part>
      <Part name="5.5rem" summary="3.5rem">
        <div {...stylex.props(styles.step)}>
          <Skeleton height={8} width={8} radius={9999} />
          <div {...stylex.props(styles.stepWords)}>
            {bar('68%', 12)}
            {bar('52%', 10)}
          </div>
        </div>
      </Part>
    </div>
  )
}

/** what was filed: its name and version, then every field in its order */
function FilingOutline() {
  return (
    <div {...stylex.props(styles.column, styles.ruled)}>
      <div {...stylex.props(styles.head)}>
        {bar('4.5rem', 14)}
        {bar('7rem', 11)}
      </div>
      <Part name="4rem" summary="8rem">
        <div {...stylex.props(styles.fields)}>
          {['42%', '28%', '18%', '36%', '12%', '24%'].map((width, index) => (
            <div key={index} {...stylex.props(styles.pair)}>
              {bar('4.5rem', 11)}
              {bar(width, 15)}
            </div>
          ))}
        </div>
      </Part>
    </div>
  )
}

/** the terms it is judged under: its route, its worth, the claim's siblings */
function TermsOutline() {
  return (
    <div {...stylex.props(styles.column, styles.ruled, styles.wideOnly)}>
      <div {...stylex.props(styles.head, styles.headDeskOnly)}>{bar('4.5rem', 14)}</div>
      <Part name="4rem" summary="5rem">
        {['46%', '38%'].map((width, index) => (
          <div key={index} {...stylex.props(styles.step)}>
            <Skeleton height={20} width={20} radius={9999} />
            <div {...stylex.props(styles.stepWords)}>
              {bar(width, 12)}
              {bar('70%', 10)}
            </div>
          </div>
        ))}
      </Part>
      <Part name="4rem">
        <div {...stylex.props(styles.line)}>
          {bar('40%', 12)}
          <span {...stylex.props(styles.room)} />
          {bar('2rem', 12)}
        </div>
      </Part>
      <Part name="7rem" summary="3rem">
        {['72%', '56%'].map((width, index) => (
          <div key={index} {...stylex.props(styles.line)}>
            {bar(width, 12)}
            <span {...stylex.props(styles.room)} />
            {bar('2.5rem', 10)}
          </div>
        ))}
      </Part>
    </div>
  )
}
