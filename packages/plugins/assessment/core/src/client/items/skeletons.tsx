import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { AsideFrame } from '../batch/AsideFrame.tsx'
import { StructureHead } from './StructureHead.tsx'

// The page as it will be, in outline. One slab the height of the screen said
// only that something large was coming, and then everything under it moved
// when it arrived; these stand where the thing itself will.

const styles = stylex.create({
  page: { display: 'flex', flexDirection: 'column', gap: 12 },
  card: {
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    borderRadius: { default: 14, [breakpoints.phone]: 0 },
    marginInline: { default: null, [breakpoints.phone]: -16 },
    backgroundColor: tokens.background,
    boxShadow: `0 0 0 1px ${tokens.border}`,
  },
  row: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 1fr)',
    columnGap: 24,
    alignItems: 'center',
    height: 42,
    paddingInline: 16,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  heading: { width: 96, height: 14, borderRadius: 4 },
  spacer: { flexGrow: 1 },
  tool: { width: 224, minWidth: 0, height: 36, flexShrink: 1, borderRadius: 8 },
  filter: { width: 112, height: 36, flexShrink: 0, borderRadius: 8 },
  key: { width: 98, height: 36, borderRadius: 8 },
  share: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    boxSizing: 'border-box',
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  shareBar: { width: 240, height: 6, borderRadius: 9999 },
  strip: {
    height: 32,
    backgroundColor: tokens.surfaceInset,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  lead: { display: 'flex', minWidth: 0 },
  bar: { height: 12, borderRadius: 4 },
  long: { width: '62%' },
  mid: { width: '46%' },
  short: { width: '30%' },

  // the question's own screen: the list's column, its bar, its form
  column: { display: 'flex', flexDirection: 'column', gap: 0, paddingInline: 12 },
  columnTop: { display: 'flex', height: 48, alignItems: 'center', justifyContent: 'space-between' },
  find: { height: 32, borderRadius: 8 },
  entry: { display: 'flex', height: 34, alignItems: 'center', paddingInline: 4 },
  entries: { paddingTop: 12 },
  work: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  workBar: {
    display: 'flex',
    height: 48,
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    paddingInline: { default: '24px 16px', [breakpoints.phone]: '16px 8px' },
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  form: {
    display: 'flex',
    width: '100%',
    maxWidth: 928,
    marginInline: 'auto',
    boxSizing: 'border-box',
    flexDirection: 'column',
    gap: 22,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    paddingTop: { default: 20, [breakpoints.phone]: 16 },
  },
  part: { display: 'flex', flexDirection: 'column', gap: 10 },
  partCard: {
    display: 'flex',
    flexDirection: 'column',
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.background,
  },
  setting: {
    display: 'grid',
    gridTemplateColumns: '104px minmax(0, 1fr)',
    columnGap: 12,
    alignItems: 'center',
    height: 52,
    paddingInline: 14,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
})

const LENGTH = { long: styles.long, mid: styles.mid, short: styles.short } as const

const bar = (length: keyof typeof LENGTH) => (
  <Skeleton className={stylex.props(styles.bar, LENGTH[length]).className} />
)

/**
 * The structure while it loads: the page's own name, which is known, and in
 * outline the ways to find something, the paper's line, the grey strip of
 * column words, and rows set in by level the way sections and their
 * questions will be.
 */
export function StructureSkeleton() {
  const depths = [0, 1, 1, 0, 1, 2, 2]
  return (
    <div {...stylex.props(styles.page)}>
      <StructureHead
        finding={
          <>
            <Skeleton className={stylex.props(styles.tool).className} />
            <Skeleton className={stylex.props(styles.filter).className} />
          </>
        }
      >
        <Skeleton className={stylex.props(styles.key).className} />
      </StructureHead>
      <div {...stylex.props(styles.card)} aria-hidden data-testid="structure-skeleton">
        <div {...stylex.props(styles.share)}>
          <Skeleton className={stylex.props(styles.heading).className} />
          <Skeleton className={stylex.props(styles.shareBar).className} />
        </div>
        <div {...stylex.props(styles.strip)} />
        {depths.map((depth, row) => (
          <div key={row} {...stylex.props(styles.row)}>
            <span {...stylex.props(styles.lead)} style={{ paddingLeft: depth * 20 }}>
              {bar(depth === 0 ? 'mid' : row % 2 === 0 ? 'long' : 'mid')}
            </span>
            {bar('short')}
            {bar('short')}
          </div>
        ))}
      </div>
    </div>
  )
}

const FORM: readonly (readonly (keyof typeof LENGTH)[])[] = [
  ['long', 'mid', 'mid', 'long'],
  ['mid', 'short'],
  ['mid', 'long'],
]

/**
 * A question on its way: the list's column, the bar over the form, and the
 * form's own parts, each where it is about to be.
 */
export function QuestionSkeleton({ lead }: { lead?: ReactNode }) {
  return (
    <AsideFrame
      pending
      testId="question-screen"
      asideTestId="question-column"
      aside={
        <div aria-hidden {...stylex.props(styles.column)}>
          <div {...stylex.props(styles.columnTop)}>
            <Skeleton width={72} height={12} />
            <Skeleton width={64} height={12} />
          </div>
          <Skeleton className={stylex.props(styles.find).className} />
          <div {...stylex.props(styles.entries)}>
            {Array.from({ length: 9 }, (_unused, row) => (
              <div key={row} {...stylex.props(styles.entry)}>
                {bar(row % 3 === 0 ? 'short' : row % 2 === 0 ? 'long' : 'mid')}
              </div>
            ))}
          </div>
        </div>
      }
    >
      <div aria-hidden data-testid="question-skeleton" {...stylex.props(styles.work)}>
        <div {...stylex.props(styles.workBar)}>
          {lead}
          <Skeleton width={148} height={14} />
          <span {...stylex.props(styles.spacer)} />
          <Skeleton className={stylex.props(styles.key).className} />
        </div>
        <div {...stylex.props(styles.form)}>
          {FORM.map((rows, part) => (
            <div key={part} {...stylex.props(styles.part)}>
              <Skeleton width={64} height={13} />
              <div {...stylex.props(styles.partCard)}>
                {rows.map((length, row) => (
                  <div key={row} {...stylex.props(styles.setting)}>
                    <Skeleton width={52} height={12} />
                    {bar(length)}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </AsideFrame>
  )
}
