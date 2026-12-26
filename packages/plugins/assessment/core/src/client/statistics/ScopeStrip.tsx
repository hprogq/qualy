import * as stylex from '@stylexjs/stylex'
import { XIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import type { Scope } from './use-scope.ts'
import * as m from '#messages'

// That the page is about some of the people alone, and the way back to all of
// them. It floats over the foot of the page however far down somebody is, since
// that is where they chose it as often as at the top.

const styles = stylex.create({
  // over the page rather than in it: nothing makes room for it
  seat: {
    position: 'sticky',
    zIndex: 4,
    insetBlockEnd: { default: 18, [breakpoints.phone]: 12 },
    display: 'flex',
    height: 0,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingInline: { default: 36, [breakpoints.phone]: layout.pageGutter },
    pointerEvents: 'none',
  },
  strip: {
    display: 'flex',
    boxSizing: 'border-box',
    maxWidth: '100%',
    minHeight: { default: 42, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 10,
    paddingInlineStart: 18,
    paddingInlineEnd: 12,
    borderRadius: 24,
    fontSize: 13,
    lineHeight: '20px',
    backgroundColor: tokens.surfaceElevated,
    boxShadow: tokens.elevation3,
    pointerEvents: 'auto',
  },
  term: { flexShrink: 0, color: tokens.mutedForeground },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  many: { flexShrink: 0, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  key: {
    display: 'inline-flex',
    height: { default: 28, [breakpoints.phone]: 40 },
    flexShrink: 0,
    alignItems: 'center',
    gap: 5,
    paddingInline: 10,
    borderRadius: 15,
    fontWeight: 500,
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  glyph: { width: 13, height: 13 },
})

export function ScopeStrip({ scope }: { scope: Scope }) {
  const listed = useList()
  if (scope.all) return null
  const name = scope.names === null ? scope.name : listed(scope.names)
  return (
    <div {...stylex.props(styles.seat)}>
      <div data-testid="scope-strip" role="status" {...stylex.props(styles.strip)}>
        <span {...stylex.props(styles.term)}>{m.statistics_scope()}</span>
        <span title={name} {...stylex.props(styles.name)}>
          {name}
        </span>
        <span {...stylex.props(styles.many)}>
          {m.statistics_peopleMany({ count: scope.people })}
        </span>
        <button type="button" onClick={scope.clear} {...stylex.props(styles.key)}>
          <XIcon aria-hidden {...stylex.props(styles.glyph)} />
          {m.statistics_scopeClear()}
        </button>
      </div>
    </div>
  )
}
