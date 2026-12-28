import * as stylex from '@stylexjs/stylex'
import { useRef, type ReactNode } from 'react'
import { layoutPreferenceRoot } from '@qualy/ui/theme/layout-preference.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { CheckIcon, XIcon } from 'lucide-react'
import type { Verdict } from './draft-standing.ts'
import { bench } from '@qualy/ui/theme/bench.stylex'

// The head of what is worked on: what it is, what can be done with it, how the
// formula stands, and the ways it goes on from here. Beside a rail that is
// folded it says whose it is as well.

const styles = stylex.create({
  head: {
    position: 'relative',
    zIndex: 4,
    containerType: 'inline-size',
    containerName: 'head',
    flexShrink: 0,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 52,
    minWidth: 0,
    alignItems: 'center',
    gap: 4,
    paddingInline: '28px 12px',
  },
  of: {
    display: {
      default: 'none',
      [stylex.when.ancestor('[data-ui-folded~="workbench-rail-folded"]', layoutPreferenceRoot)]:
        'flex',
      [bench.slim]: 'flex',
    },
    minWidth: 48,
    flexShrink: 1,
    alignItems: 'center',
    fontSize: 15,
    lineHeight: '24px',
    color: tokens.mutedForeground,
    '::after': {
      content: '"/"',
      marginInline: 8,
      color: `color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
    },
  },
  ofName: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  title: {
    flexShrink: 0,
    margin: 0,
    marginInlineEnd: 10,
    fontSize: 15,
    lineHeight: '24px',
    fontWeight: 600,
  },
  spring: { minWidth: 0, flexGrow: 1 },
  ends: { display: 'flex', flexShrink: 0, alignItems: 'center', gap: 8 },
  verdict: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 7,
    paddingBlock: 4,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': tokens.hoverSurface },
    fontFamily: 'inherit',
    fontSize: 13,
    lineHeight: '20px',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  bad: { fontWeight: 500, color: tokens.danger },
  warn: { fontWeight: 500, color: tokens.warningForeground },
  // the last thing known, while the next is worked out
  stale: { opacity: 0.6 },
  good: { color: marks.settled },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: marks.due },
  quiet: { backgroundColor: marks.past },
  words: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    display: { default: 'inline', '@container head (max-width: 560px)': 'none' },
  },
})

export function WorkHead({
  of,
  title,
  tools,
  children,
}: {
  /** the formula's name, where the rail does not say it */
  readonly of: string
  readonly title: string
  /** what can be done with what is worked on, beside its name */
  readonly tools?: ReactNode
  /** how the formula stands and where it goes from here, at the far end */
  readonly children?: ReactNode
}) {
  return (
    <header {...stylex.props(styles.head)}>
      <div {...stylex.props(styles.line)}>
        <span {...stylex.props(styles.of)}>
          <span title={of} {...stylex.props(styles.ofName)}>
            {of}
          </span>
        </span>
        <h2 {...stylex.props(styles.title)}>{title}</h2>
        {tools}
        <span {...stylex.props(styles.spring)} />
        <div {...stylex.props(styles.ends)}>{children}</div>
      </div>
    </header>
  )
}

/**
 * How the formula stands, in one line that leads to what it is about. While it
 * is worked out anew the last answer stays: a line that goes blank with every
 * word that is typed cannot be read.
 */
export function VerdictLine({
  verdict,
  onGo,
}: {
  readonly verdict: Verdict | null
  readonly onGo?: ((to: NonNullable<Verdict['about']>) => void) | undefined
}) {
  const last = useRef<Verdict | null>(null)
  if (verdict === null || verdict.tone !== 'working') last.current = verdict
  const shown = verdict?.tone === 'working' ? (last.current ?? verdict) : verdict
  if (shown === null) return null
  const { tone, words, about } = shown
  return (
    <button
      type="button"
      data-testid="formula-verdict"
      data-tone={tone}
      data-working={verdict?.tone === 'working' || undefined}
      aria-live="polite"
      disabled={about === null || onGo === undefined}
      onClick={() => {
        if (about !== null) onGo?.(about)
      }}
      {...stylex.props(
        styles.verdict,
        tone === 'bad' && styles.bad,
        tone === 'warn' && styles.warn,
        verdict?.tone === 'working' && shown !== verdict && styles.stale,
      )}
    >
      {tone === 'good' ? (
        <CheckIcon size={15} strokeWidth={2.6} aria-hidden {...stylex.props(styles.good)} />
      ) : tone === 'bad' ? (
        <XIcon size={15} strokeWidth={2.6} aria-hidden />
      ) : (
        <span aria-hidden {...stylex.props(styles.dot, tone !== 'warn' && styles.quiet)} />
      )}
      <span {...stylex.props(styles.words)}>{words}</span>
    </button>
  )
}
