import * as stylex from '@stylexjs/stylex'
import { setLayoutPreference } from '@qualy/ui/layout-preferences'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layoutPreferenceRoot } from '@qualy/ui/theme/layout-preference.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { TimesMode } from './open.ts'
import { useKeptMode } from './use-kept-mode.ts'
import * as m from '#messages'

// A timetable told stage by stage or act by act, and the choice between them.
//
// The choice is the reader's and is kept. On the front page both are drawn and
// the stylesheet shows the chosen one, by what the document says of it before
// anything is painted: a page never opens on the one and turns to the other.

const styles = stylex.create({
  run: {
    display: 'flex',
    padding: 3,
    borderRadius: tokens.radiusPill,
    backgroundColor: tokens.surfaceMuted,
  },
  key: {
    display: 'grid',
    height: { default: 28, [breakpoints.phone]: 38 },
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    placeItems: 'center',
    paddingInline: 16,
    borderRadius: tokens.radiusPill,
    fontSize: { default: 13, [breakpoints.phone]: 15 },
    fontWeight: 500,
    whiteSpace: 'nowrap',
    transitionProperty: 'color',
    transitionDuration: '150ms',
    outline: 'none',
  },
  off: {
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  on: {
    color: tokens.foreground,
    backgroundColor: tokens.surfaceElevated,
    boxShadow: {
      default: tokens.elevation1,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  keptStage: {
    color: {
      default: tokens.foreground,
      [stylex.when.ancestor('[data-ui-folded~="timetable-by-act"]', layoutPreferenceRoot)]:
        tokens.mutedForeground,
    },
    backgroundColor: {
      default: tokens.surfaceElevated,
      [stylex.when.ancestor('[data-ui-folded~="timetable-by-act"]', layoutPreferenceRoot)]:
        'transparent',
    },
    boxShadow: {
      default: tokens.elevation1,
      [stylex.when.ancestor('[data-ui-folded~="timetable-by-act"]', layoutPreferenceRoot)]: 'none',
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  keptAct: {
    color: {
      default: tokens.mutedForeground,
      [stylex.when.ancestor('[data-ui-folded~="timetable-by-act"]', layoutPreferenceRoot)]:
        tokens.foreground,
    },
    backgroundColor: {
      default: 'transparent',
      [stylex.when.ancestor('[data-ui-folded~="timetable-by-act"]', layoutPreferenceRoot)]:
        tokens.surfaceElevated,
    },
    boxShadow: {
      default: 'none',
      [stylex.when.ancestor('[data-ui-folded~="timetable-by-act"]', layoutPreferenceRoot)]:
        tokens.elevation1,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
})

export function Modes({
  mode,
  onMode,
}: {
  /** which is open; left out, it is the one kept, and shown by the stylesheet */
  mode?: TimesMode
  onMode?: (mode: TimesMode) => void
}) {
  const last = useKeptMode()
  const open = mode ?? last
  const keys = [
    ['stage', m.times_byStage(), styles.keptStage],
    ['act', m.times_byAct(), styles.keptAct],
  ] as const
  return (
    <div role="group" aria-label={m.times_view()} {...stylex.props(styles.run)}>
      {keys.map(([id, name, shown]) => (
        <button
          key={id}
          type="button"
          aria-pressed={open === id}
          onClick={() => {
            setLayoutPreference('timetable-by-act', id === 'act')
            onMode?.(id)
          }}
          {...stylex.props(
            styles.key,
            mode === undefined ? shown : mode === id ? styles.on : styles.off,
          )}
        >
          {name}
        </button>
      ))}
    </div>
  )
}
