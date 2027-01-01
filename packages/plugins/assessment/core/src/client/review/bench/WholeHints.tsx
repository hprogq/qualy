import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronRightIcon, ChevronUpIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { generated } from '@qualy/ui/generated'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { WholeHint } from './doubts.ts'
import { HintMark, Sparkle } from './HintMarks.tsx'
import type { Hints } from './hints.ts'
import { filed } from './widths.stylex.ts'
import * as m from '#messages'

// What is wrong with a paper as a whole, or with the claim itself, belongs to
// no field: it stands over the score, on the same lines as the fields. It may
// be folded away, and scrolls in itself where there is much of it. Under it,
// or alone where there is nothing, how far any of this can be relied on.

const styles = stylex.create({
  block: {
    display: 'grid',
    flexShrink: 0,
    gridTemplateColumns: {
      default: '94px minmax(0, 1fr) 26px',
      [filed.tight]: '76px minmax(0, 1fr) 26px',
      [breakpoints.phone]: '84px minmax(0, 1fr) 40px',
    },
    alignItems: 'start',
    paddingBlock: '7px 9px',
    paddingInlineStart: { default: 24, [filed.tight]: 20, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 16, [filed.tight]: 12, [breakpoints.phone]: 6 },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 2%, ${tokens.surface})`,
  },
  alone: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    paddingBlock: 9,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  name: {
    display: 'flex',
    height: 32,
    alignItems: 'center',
    gap: 6,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  list: {
    maxHeight: { default: 116, [breakpoints.phone]: 'none' },
    margin: 0,
    padding: 0,
    listStyleType: 'none',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
  },
  // there is more of it than is seen at once
  long: {
    paddingBlockEnd: { default: 14, [breakpoints.phone]: 0 },
    maskImage: {
      default: 'linear-gradient(to bottom, #000 calc(100% - 24px), transparent)',
      [breakpoints.phone]: 'none',
    },
  },
  line: {
    display: 'grid',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    gridTemplateColumns: '20px minmax(0, 1fr) 16px',
    alignItems: 'center',
    paddingBlock: 0,
    paddingInlineStart: 0,
    paddingInlineEnd: 8,
    borderRadius: 7,
    lineHeight: { default: '21px', [breakpoints.phone]: '24px' },
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  goes: {
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
  },
  at: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  says: { minWidth: 0, paddingBlock: 5, overflowWrap: 'anywhere', textWrap: 'var(--q-tidy-wrap)' },
  arrow: { width: 14, height: 14, color: tokens.mutedForeground },
  caution: {
    margin: 0,
    paddingBlock: '3px 2px',
    paddingInlineStart: 20,
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  fold: {
    width: { default: 26, [breakpoints.phone]: 40 },
    height: { default: 26, [breakpoints.phone]: 40 },
    marginBlockStart: { default: 3, [breakpoints.phone]: -4 },
  },
  glyph: { width: 15, height: 15 },
})

/** as many of them stand over the score without being scrolled */
const SEEN = 3

export function WholeHints({
  hints,
  whole,
  at,
  onGo,
  xstyle,
}: {
  hints: Hints
  whole: readonly WholeHint[]
  /** the one the reader is at */
  at: string | null
  onGo: (hint: WholeHint) => void
  xstyle?: stylex.StyleXStyles
}) {
  const [folded, setFolded] = useState(false)
  // one of them is gone to: it is there to be seen, and may be folded away after that
  const [seen, setSeen] = useState(at)
  if (at !== seen) {
    setSeen(at)
    if (folded && whole.some(({ key }) => key === at)) setFolded(false)
  }
  // while somebody is still at it, what they are doing; after that, how far to rely on it
  const caution =
    hints.state === 'working'
      ? (hints.progress?.says ?? m.bench_hintGoesOn())
      : (hints.note ?? (hints.state === 'failed' ? m.bench_hintLater() : hints.caution))
  if (whole.length === 0)
    return caution === null ? null : (
      <p data-testid="bench-hints" {...stylex.props(styles.block, styles.alone, xstyle)}>
        <Sparkle />
        {caution}
      </p>
    )
  return (
    <section
      aria-label={m.bench_hintWhole()}
      data-testid="bench-hints"
      {...stylex.props(styles.block, xstyle)}
    >
      <h3 {...stylex.props(styles.name)}>
        <Sparkle />
        <span {...stylex.props(generated.ink)}>{m.bench_hintWhole()}</span>
      </h3>
      {folded ? (
        <button
          type="button"
          onClick={() => setFolded(false)}
          {...stylex.props(styles.line, styles.goes)}
        >
          <HintMark tone="odd" />
          <span {...stylex.props(styles.says)}>{m.bench_hintMany({ count: whole.length })}</span>
        </button>
      ) : (
        <div>
          <ul {...stylex.props(styles.list, whole.length > SEEN && styles.long)}>
            {whole.map((one) => (
              <li key={one.key} data-doubt={one.key}>
                <button
                  type="button"
                  aria-current={one.key === at || undefined}
                  onClick={() => onGo(one)}
                  {...stylex.props(styles.line, styles.goes, one.key === at && styles.at)}
                >
                  <HintMark tone="odd" />
                  <span {...stylex.props(styles.says)}>{one.says}</span>
                  <ChevronRightIcon aria-hidden {...stylex.props(styles.arrow)} />
                </button>
              </li>
            ))}
          </ul>
          {caution !== null && <p {...stylex.props(styles.caution)}>{caution}</p>}
        </div>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-expanded={!folded}
        aria-label={(folded ? m.bench_wholeRule : m.bench_foldRule)()}
        title={(folded ? m.bench_wholeRule : m.bench_foldRule)()}
        onClick={() => setFolded(!folded)}
        className={stylex.props(styles.fold).className}
      >
        {folded ? (
          <ChevronUpIcon aria-hidden {...stylex.props(styles.glyph)} />
        ) : (
          <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
        )}
      </Button>
    </section>
  )
}
