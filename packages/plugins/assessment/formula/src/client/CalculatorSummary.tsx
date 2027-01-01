'use client'

import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, SigmaIcon } from 'lucide-react'
import type { CalculatorSummaryContext } from '@qualy/plugin-assessment/surfaces'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useBoundFormula } from './use-bound-formula.ts'
import * as m from '#messages'

// What a question is scored by, where that is a formula: its name alone on a
// line of a list, or all there is to know of it - which release, that there is
// a later one, and what its author says it does. Only this plugin knows a
// version by name, so only it can say.

const REF = 'formula@1'

const styles = stylex.create({
  whole: { display: 'flex', minWidth: 0, gap: 13 },
  sign: {
    display: 'grid',
    width: 36,
    height: 36,
    flexShrink: 0,
    marginBlockStart: 1,
    placeItems: 'center',
    borderRadius: 10,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  glyph: { width: 17, height: 17 },
  words: { minWidth: 0, flexGrow: 1 },
  names: {
    display: 'flex',
    minHeight: 24,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 2,
    lineHeight: '24px',
  },
  name: { minWidth: 0, fontSize: 15.5, fontWeight: 600, overflowWrap: 'anywhere' },
  release: { fontSize: 13, color: tokens.mutedForeground },
  says: {
    margin: 0,
    fontSize: 13.5,
    lineHeight: '22px',
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
  },
  later: {
    display: 'inline-flex',
    height: { default: 24, [breakpoints.phone]: 32 },
    alignItems: 'center',
    gap: 2,
    paddingInlineStart: 9,
    paddingInlineEnd: 6,
    borderRadius: 7,
    fontSize: 12.5,
    fontWeight: 500,
    color: tokens.warningForeground,
    backgroundColor: {
      default: `color-mix(in oklab, ${marks.due} 16%, transparent)`,
      ':hover': `color-mix(in oklab, ${marks.due} 26%, transparent)`,
    },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  laterTold: { paddingInlineEnd: 9 },
  more: { width: 13, height: 13 },
})

export default function CalculatorSummary({ context }: { context: CalculatorSummaryContext }) {
  const mine = context.calculator.ref === REF
  const versionId = (context.calculator.config as { versionId?: string } | null)?.versionId ?? null
  const { found, asked } = useBoundFormula({
    batchId: context.batchId,
    itemId: context.itemId,
    versionId: mine ? versionId : null,
  })
  if (!mine) return null
  if (context.as === 'name')
    return <>{found?.functionName ?? (asked ? '' : m.binding_calculator())}</>
  const later = found?.later ?? null
  return (
    <div
      data-testid="calculator-summary"
      data-version={versionId ?? ''}
      {...stylex.props(styles.whole)}
    >
      <span aria-hidden {...stylex.props(styles.sign)}>
        <SigmaIcon {...stylex.props(styles.glyph)} />
      </span>
      <div {...stylex.props(styles.words)}>
        <div {...stylex.props(styles.names)}>
          <span {...stylex.props(styles.name)}>{found?.functionName ?? m.binding_title()}</span>
          {found !== null && (
            <span {...stylex.props(styles.release)}>
              {found.releaseName || m.binding_summaryVersion({ no: found.versionNo })}
            </span>
          )}
          {later !== null &&
            (context.onLater === undefined ? (
              <span {...stylex.props(styles.later, styles.laterTold)}>{m.binding_later()}</span>
            ) : (
              <button type="button" onClick={context.onLater} {...stylex.props(styles.later)}>
                {m.binding_later()}
                <ChevronRightIcon aria-hidden {...stylex.props(styles.more)} />
              </button>
            ))}
        </div>
        {(found === null ? !asked : found.functionDescription !== null) && (
          <p {...stylex.props(styles.says)}>
            {found !== null
              ? found.functionDescription
              : versionId === null
                ? m.binding_summaryUnchosen()
                : m.binding_summaryUnknown()}
          </p>
        )}
      </div>
    </div>
  )
}
