import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// The kinds of what a list holds, side by side, one of them at a time.

const styles = stylex.create({
  kinds: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: { default: 'wrap', [breakpoints.phone]: 'nowrap' },
    gap: 4,
    paddingBlock: 10,
    paddingInline: { default: 20, [breakpoints.phone]: `calc(${layout.pageGutter} - 8px)` },
    overflowX: { default: 'visible', [breakpoints.phone]: 'auto' },
    scrollbarWidth: 'none',
  },
  ruled: {
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  kind: {
    height: { default: 30, [breakpoints.phone]: 44 },
    flexShrink: 0,
    paddingInline: 9,
    borderRadius: 8,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    whiteSpace: 'nowrap',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  on: { fontWeight: 600, backgroundColor: tokens.surfaceMuted },
  many: {
    marginInlineStart: 6,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

export function KindKeys({
  ruled = false,
  label,
  kinds,
  chosen,
  onChoose,
}: {
  /** a line under them, where nothing below begins with one */
  ruled?: boolean
  label: string
  kinds: readonly { readonly key: string; readonly name: string; readonly many: number }[]
  /** null for all of them */
  chosen: string | null
  onChoose: (key: string | null) => void
}) {
  const some = kinds.filter(({ key, many }) => many > 0 || key === chosen)
  if (some.length === 0) return null
  const all = {
    key: null,
    name: m.queue_actAll(),
    many: kinds.reduce((sum, { many }) => sum + many, 0),
  }
  return (
    <div role="group" aria-label={label} {...stylex.props(styles.kinds, ruled && styles.ruled)}>
      {[all, ...some].map(({ key, name, many }) => (
        <button
          key={key ?? 'all'}
          type="button"
          data-kind={key ?? 'all'}
          aria-pressed={chosen === key}
          onClick={() => onChoose(key)}
          {...stylex.props(styles.kind, chosen === key && styles.on)}
        >
          {name}
          <span {...stylex.props(styles.many)}>{m.queue_many({ count: many })}</span>
        </button>
      ))}
    </div>
  )
}
