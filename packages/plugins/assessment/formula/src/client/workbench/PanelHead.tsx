import * as stylex from '@stylexjs/stylex'
import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useSlidingMark } from '@qualy/ui/use-sliding-mark'

// The line of names over a panel: which of them is open, how much each holds,
// and at its end what can be done with the open one.

const styles = stylex.create({
  head: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 46,
    flexShrink: 0,
    alignItems: 'stretch',
    gap: 24,
    paddingInline: '28px 14px',
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  tabs: { position: 'relative', isolation: 'isolate', display: 'flex', gap: 24 },
  tab: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 14,
    lineHeight: '22px',
    whiteSpace: 'nowrap',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    outlineWidth: 2,
    outlineStyle: { default: 'none', ':focus-visible': 'solid' },
    outlineColor: tokens.focusRing,
    outlineOffset: -4,
    cursor: 'pointer',
  },
  on: {
    fontWeight: 600,
    color: tokens.foreground,
    boxShadow: `inset 0 -2px 0 ${tokens.foreground}`,
  },
  // as wide unchosen as chosen, so that nothing beside it moves
  words: {
    display: 'grid',
    '::after': {
      content: 'attr(data-words)',
      height: 0,
      overflow: 'hidden',
      visibility: 'hidden',
      fontWeight: 600,
    },
  },
  count: {
    fontSize: 13,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  bad: { fontWeight: 600, color: tokens.danger },
  warn: { fontWeight: 600, color: tokens.warningForeground },
  ends: { display: 'flex', alignItems: 'center', gap: 2, marginInlineStart: 'auto' },
})

export interface PanelTab<Key extends string> {
  readonly key: Key
  readonly label: string
  readonly count?: number | undefined
  readonly tone?: 'bad' | 'warn' | undefined
}

export function PanelHead<Key extends string>({
  label,
  tabs,
  on,
  onTab,
  children,
  xstyle,
}: {
  readonly label: string
  readonly tabs: readonly PanelTab<Key>[]
  readonly on: Key
  readonly onTab: (key: Key) => void
  readonly children?: ReactNode
  readonly xstyle?: stylex.StyleXStyles
}) {
  const list = useRef<HTMLDivElement>(null)
  useSlidingMark(list)
  const step = (event: KeyboardEvent) => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (by === 0) return
    event.preventDefault()
    const at = tabs.findIndex(({ key }) => key === on)
    const next = tabs[(at + by + tabs.length) % tabs.length]!
    onTab(next.key)
    list.current?.querySelector<HTMLElement>(`[data-tab="${next.key}"]`)?.focus()
  }
  return (
    <div {...stylex.props(styles.head, xstyle)}>
      <div
        ref={list}
        role="tablist"
        aria-label={label}
        onKeyDown={step}
        {...stylex.props(styles.tabs)}
      >
        {tabs.map(({ key, label: words, count, tone }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={on === key}
            tabIndex={on === key ? 0 : -1}
            data-tab={key}
            data-testid={`formula-tab-${key}`}
            data-tone={tone}
            onClick={() => onTab(key)}
            {...stylex.props(styles.tab, on === key && styles.on)}
          >
            <span data-words={words} {...stylex.props(styles.words)}>
              {words}
            </span>
            {count !== undefined && (
              <span
                {...stylex.props(
                  styles.count,
                  tone === 'bad' && styles.bad,
                  tone === 'warn' && styles.warn,
                )}
              >
                {count}
              </span>
            )}
          </button>
        ))}
      </div>
      {children !== undefined && children !== null && children !== false && (
        <div {...stylex.props(styles.ends)}>{children}</div>
      )}
    </div>
  )
}
