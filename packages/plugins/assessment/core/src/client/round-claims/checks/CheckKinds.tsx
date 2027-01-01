import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Ring } from '@qualy/ui/ring'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { CheckKind } from '../reads.ts'
import { KIND_WORD, type KindLine, kindRing } from './kinds.ts'
import * as m from '#messages'

// The kinds of things worth another look, each with how much of it there is,
// beside what the open one found.

const styles = stylex.create({
  frame: { display: 'flex', minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  kinds: {
    boxSizing: 'border-box',
    width: 252,
    flexShrink: 0,
    overflowY: 'auto',
    paddingBlock: 12,
    paddingInline: 10,
    borderInlineEndWidth: 1,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
  },
  kind: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 60,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 9,
    paddingInline: 12,
    borderRadius: 11,
    fontSize: 14,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  kindOn: {
    backgroundColor: tokens.surface,
    boxShadow: {
      default: `0 0 0 1px ${tokens.border}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'block', lineHeight: '22px' },
  nameOn: { fontWeight: 600 },
  about: {
    display: 'block',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  many: { flexShrink: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  panel: {
    minWidth: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlockStart: 20,
    paddingBlockEnd: 36,
    paddingInline: { default: 28, [breakpoints.phone]: 0 },
    fontSize: 14,
    lineHeight: '22px',
  },
})

export function CheckKinds({
  kinds,
  chosen,
  onChoose,
  children,
}: {
  kinds: readonly KindLine[]
  chosen: CheckKind
  onChoose: (kind: CheckKind) => void
  /** what the open kind found */
  children: ReactNode
}) {
  return (
    <div {...stylex.props(styles.frame)}>
      <div
        role="tablist"
        aria-label={m.records_checks()}
        aria-orientation="vertical"
        {...stylex.props(styles.kinds)}
      >
        {kinds.map((line) => (
          <button
            key={line.kind}
            type="button"
            role="tab"
            aria-selected={line.kind === chosen}
            data-kind={line.kind}
            onClick={() => onChoose(line.kind)}
            {...stylex.props(styles.kind, line.kind === chosen && styles.kindOn)}
          >
            <Ring pieces={kindRing(line)} size={20} />
            <span {...stylex.props(styles.words)}>
              <span {...stylex.props(styles.name, line.kind === chosen && styles.nameOn)}>
                {line.name}
              </span>
              <span {...stylex.props(styles.about)}>{line.about}</span>
            </span>
            <span {...stylex.props(styles.many)}>{m.queue_many({ count: line.many })}</span>
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        aria-label={KIND_WORD[chosen]()}
        tabIndex={-1}
        data-testid="check-panel"
        {...stylex.props(styles.panel)}
      >
        {children}
      </div>
    </div>
  )
}
