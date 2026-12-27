import * as stylex from '@stylexjs/stylex'
import { useRef, type ReactNode } from 'react'
import { useSlidingMark } from '@qualy/ui/use-sliding-mark'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { layoutPreferenceRoot } from '@qualy/ui/theme/layout-preference.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink } from '@qualy/web-runtime'
import { ArrowLeftIcon, CheckIcon, ChevronRightIcon, XIcon } from 'lucide-react'
import type { DraftState } from '../workbench/draft-state.ts'
import type { Verdict } from '../workbench/draft-standing.ts'
import * as m from '#messages'

// A formula in the hand: the whole window is its own. What it is called and
// how it stands at the top, one part of it at a time under that, and at the
// foot the two things most likely to be done next, where a thumb reaches.

const styles = stylex.create({
  root: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    fontSize: 16,
    lineHeight: '24px',
    backgroundColor: tokens.background,
  },
  bar: { display: 'flex', height: 52, flexShrink: 0, alignItems: 'center', paddingInline: 4 },
  key: {
    display: 'grid',
    width: 44,
    height: 44,
    flexShrink: 0,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 10,
    backgroundColor: { default: 'transparent', ':active': tokens.hoverSurface },
    color: tokens.foreground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  name: {
    minWidth: 0,
    margin: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 17,
    lineHeight: '26px',
    fontWeight: 600,
  },
  tag: {
    flexShrink: 0,
    marginInlineStart: 8,
    paddingInline: 7,
    borderRadius: 6,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 12,
    lineHeight: '21px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  due: {
    backgroundColor: `color-mix(in oklab, ${marks.due} 20%, transparent)`,
    color: tokens.warningForeground,
  },
  ends: { display: 'flex', flexShrink: 0, marginInlineStart: 'auto' },
  verdict: {
    display: 'flex',
    minHeight: 36,
    flexShrink: 0,
    alignItems: 'center',
    gap: 9,
    paddingBlock: 2,
    paddingInline: 16,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 14,
    lineHeight: '22px',
    textAlign: 'start',
    color: tokens.surfaceMutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  mark: { display: 'grid', width: 18, flexShrink: 0, placeItems: 'center' },
  good: { color: marks.settled },
  bad: { fontWeight: 500, color: tokens.danger },
  warn: { fontWeight: 500, color: tokens.warningForeground },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: marks.past },
  dotDue: { backgroundColor: marks.due },
  tabs: {
    position: 'relative',
    isolation: 'isolate',
    display: 'flex',
    height: 46,
    flexShrink: 0,
    gap: 24,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    overflowX: 'auto',
    scrollbarWidth: 'none',
  },
  tab: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 15,
    lineHeight: '22px',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    outlineWidth: 2,
    outlineStyle: { default: 'none', ':focus-visible': 'solid' },
    outlineColor: tokens.focusRing,
    outlineOffset: -4,
  },
  on: {
    fontWeight: 600,
    color: tokens.foreground,
    boxShadow: `inset 0 -2px 0 ${tokens.foreground}`,
  },
  count: { fontSize: 14, fontWeight: 400, color: tokens.mutedForeground },
  countBad: { fontWeight: 600, color: tokens.danger },
  body: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    backgroundColor: tokens.surface,
  },
  ground: { backgroundColor: 'transparent' },
  foot: {
    // what it can be asked is only there with somebody to ask (AskKey): a foot
    // that holds nothing else is not there without them either
    display: {
      default: 'grid',
      ':not(:has(> :not([data-asks])))': {
        default: 'none',
        [stylex.when.ancestor(':has([data-assistant-key])', layoutPreferenceRoot)]: 'grid',
      },
    },
    flexShrink: 0,
    gridTemplateColumns: 'repeat(auto-fit, minmax(0, 1fr))',
    gridAutoFlow: 'column',
    gridAutoColumns: 'minmax(0, 1fr)',
    gap: 8,
    paddingBlockStart: 10,
    paddingBlockEnd: 'max(12px, env(safe-area-inset-bottom))',
    paddingInline: 16,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  waits: {
    display: 'flex',
    minHeight: 44,
    flexShrink: 0,
    alignItems: 'center',
    gap: 9,
    marginBlockEnd: 4,
    marginInline: 16,
    paddingInline: 12,
    borderWidth: 0,
    borderRadius: 10,
    backgroundColor: `color-mix(in oklab, ${tokens.generatedFrom} 7%, ${tokens.surface})`,
    fontFamily: 'inherit',
    fontSize: 15,
    lineHeight: '22px',
    fontWeight: 600,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  waitsWords: { minWidth: 0, flexGrow: 1 },
  onward: { flexShrink: 0, color: tokens.mutedForeground },
})

export interface PhoneTab<Key extends string> {
  readonly key: Key
  readonly label: string
  readonly count?: number | undefined
  readonly bad?: boolean
}

export function PhoneFrame<Key extends string>({
  name,
  titleRef,
  onBack,
  state,
  ends,
  above,
  verdict,
  onVerdict,
  tabs,
  on,
  onTab,
  bare = false,
  foot,
  children,
}: {
  readonly name: string
  readonly titleRef?: ((node: HTMLElement | null) => void) | undefined
  /** where the arrow goes; to the other formulas where nothing is said */
  readonly onBack?: (() => void) | undefined
  readonly state?: DraftState | undefined
  readonly ends?: ReactNode
  /** something that waits, over the parts */
  readonly above?: ReactNode
  readonly verdict?: Verdict | null
  readonly onVerdict?: ((about: NonNullable<Verdict['about']>) => void) | undefined
  readonly tabs?: readonly PhoneTab<Key>[]
  readonly on?: Key
  readonly onTab?: (key: Key) => void
  /** the part stands on the page's ground and not on a sheet */
  readonly bare?: boolean
  readonly foot?: ReactNode
  readonly children: ReactNode
}) {
  const list = useRef<HTMLDivElement>(null)
  useSlidingMark(list)
  const arrow = <ArrowLeftIcon size={20} aria-hidden />
  return (
    <div data-testid="formula-phone" {...stylex.props(styles.root)}>
      <header {...stylex.props(styles.bar)}>
        {onBack === undefined ? (
          <PageLink
            page="assessment-formula/list"
            aria-label={m.editor_goneBack()}
            className={stylex.props(styles.key).className}
          >
            {arrow}
          </PageLink>
        ) : (
          <button
            type="button"
            aria-label={m.phone_back()}
            onClick={onBack}
            {...stylex.props(styles.key)}
          >
            {arrow}
          </button>
        )}
        <h1 ref={titleRef} title={name} {...stylex.props(styles.name)}>
          {name}
        </h1>
        {state !== undefined && (
          <span
            role="status"
            data-testid="formula-state"
            data-state={state.key}
            {...stylex.props(styles.tag, state.tone === 'due' && styles.due)}
          >
            {state.brief}
          </span>
        )}
        <span {...stylex.props(styles.ends)}>{ends}</span>
      </header>
      {above}
      {verdict !== undefined && verdict !== null && (
        <button
          type="button"
          data-testid="formula-verdict"
          data-tone={verdict.tone}
          disabled={verdict.about === null || onVerdict === undefined}
          onClick={() => {
            if (verdict.about !== null) onVerdict?.(verdict.about)
          }}
          {...stylex.props(
            styles.verdict,
            verdict.tone === 'bad' && styles.bad,
            verdict.tone === 'warn' && styles.warn,
          )}
        >
          <span aria-hidden {...stylex.props(styles.mark)}>
            {verdict.tone === 'good' ? (
              <CheckIcon size={18} strokeWidth={2.6} {...stylex.props(styles.good)} />
            ) : verdict.tone === 'bad' ? (
              <XIcon size={18} strokeWidth={2.6} />
            ) : (
              <span {...stylex.props(styles.dot, verdict.tone === 'warn' && styles.dotDue)} />
            )}
          </span>
          {verdict.words}
        </button>
      )}
      {tabs !== undefined && (
        <div
          ref={list}
          role="tablist"
          aria-label={m.workbench_rail()}
          {...stylex.props(styles.tabs)}
        >
          {tabs.map(({ key, label, count, bad = false }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={on === key}
              data-testid={`formula-tab-${key}`}
              onClick={() => onTab?.(key)}
              {...stylex.props(styles.tab, on === key && styles.on)}
            >
              {label}
              {count !== undefined && (
                <span {...stylex.props(styles.count, bad && styles.countBad)}>{count}</span>
              )}
            </button>
          ))}
        </div>
      )}
      <div {...stylex.props(styles.body, bare && styles.ground)}>{children}</div>
      {foot !== undefined && foot !== null && (
        <footer data-testid="formula-phone-foot" {...stylex.props(styles.foot)}>
          {foot}
        </footer>
      )}
    </div>
  )
}

/** a line over the parts that something waits, and the way to it */
export function PhoneWaits({
  icon,
  onOpen,
  children,
}: {
  readonly icon: ReactNode
  readonly onOpen: () => void
  readonly children: ReactNode
}) {
  return (
    <button
      type="button"
      data-testid="formula-proposal-open"
      onClick={onOpen}
      {...stylex.props(styles.waits)}
    >
      {icon}
      <span {...stylex.props(styles.waitsWords)}>{children}</span>
      <ChevronRightIcon size={16} aria-hidden {...stylex.props(styles.onward)} />
    </button>
  )
}
