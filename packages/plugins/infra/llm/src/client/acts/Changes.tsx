import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { CapabilityState } from '../../api.ts'
import { conditionChanges } from '../condition-changes.ts'
import * as m from '#messages'

// What is not as it was confirmed, kind by kind: what is new, and what it
// took the place of where it took the place of something.

const styles = stylex.create({
  title: { margin: 0, marginBlockEnd: 12, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  changes: { display: 'grid', gap: 10 },
  change: {
    paddingBlock: '13px 14px',
    paddingInline: 16,
    borderRadius: 12,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}, 0 1px 2px oklch(0 0 0 / 0.035)`,
  },
  kind: { display: 'block', fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  was: {
    display: 'block',
    marginBlockStart: 4,
    lineHeight: '21px',
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 38%, transparent)`,
  },
  now: { display: 'flex', gap: 8, marginBlockStart: 4, lineHeight: '21px', fontWeight: 500 },
  says: { minWidth: 0, overflowWrap: 'anywhere' },
  fresh: {
    alignSelf: 'flex-start',
    flexShrink: 0,
    marginInlineStart: 'auto',
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 12,
    lineHeight: '21px',
    whiteSpace: 'nowrap',
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 18%, transparent)`,
  },
  arrow: {
    width: 14,
    height: 14,
    flexShrink: 0,
    marginBlockStart: 3.5,
    color: tokens.mutedForeground,
  },
})

export function Changes({ of }: { of: CapabilityState }) {
  const changes = conditionChanges(of)
  if (changes.length === 0) return null
  return (
    <section>
      <h3 {...stylex.props(styles.title)}>{m.review_changes()}</h3>
      <div data-testid="ai-moved" {...stylex.props(styles.changes)}>
        {changes.map(({ kind, name, before, after }) => (
          <div key={kind} {...stylex.props(styles.change)}>
            <span {...stylex.props(styles.kind)}>{name}</span>
            {before.map((one) => (
              <del key={one} {...stylex.props(styles.was)}>
                {one}
              </del>
            ))}
            {after.map((one) => (
              <span key={one} {...stylex.props(styles.now)}>
                {before.length > 0 && (
                  <ArrowRightIcon aria-hidden {...stylex.props(styles.arrow)} />
                )}
                <span {...stylex.props(styles.says)}>{one}</span>
                {before.length === 0 && <span {...stylex.props(styles.fresh)}>{m.tag_new()}</span>}
              </span>
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}
