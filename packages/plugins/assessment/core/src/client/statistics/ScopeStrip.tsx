import * as stylex from '@stylexjs/stylex'
import { XIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import type { Scope } from './use-scope.ts'
import * as m from '#messages'

// That the page is about some of the people alone, and the way back to all of
// them. It stays in sight however far down the page somebody is, since that is
// where they chose it as often as at the top.

const styles = stylex.create({
  strip: {
    position: 'sticky',
    zIndex: 4,
    insetBlockStart: 0,
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: { default: 44, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 10,
    paddingInline: { default: 36, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 13,
    lineHeight: '20px',
    backgroundColor: tokens.surfaceMuted,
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
    marginInlineStart: 'auto',
    marginInlineEnd: -6,
    paddingInline: 8,
    borderRadius: 7,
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
    <div data-testid="scope-strip" role="status" {...stylex.props(styles.strip)}>
      <span {...stylex.props(styles.term)}>{m.statistics_scope()}</span>
      <span title={name} {...stylex.props(styles.name)}>
        {name}
      </span>
      <span {...stylex.props(styles.many)}>{m.statistics_peopleMany({ count: scope.people })}</span>
      <button type="button" onClick={scope.clear} {...stylex.props(styles.key)}>
        <XIcon aria-hidden {...stylex.props(styles.glyph)} />
        {m.statistics_scopeClear()}
      </button>
    </div>
  )
}
