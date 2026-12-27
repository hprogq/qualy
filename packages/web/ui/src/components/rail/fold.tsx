'use client'

import * as stylex from '@stylexjs/stylex'
import { PanelLeftIcon } from 'lucide-react'

import { useHydrating } from '../../hooks/use-hydrating.ts'
import type { LayoutPreferences } from '../../lib/layout-preference-spec.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { setLayoutPreference, useLayoutPreference } from '../layout-preferences.tsx'
import { turnRail } from './turn.ts'
import { rail as at } from './widths.stylex.ts'

const styles = stylex.create({
  // at the foot, its glyph in the icons' column: what changes the rail is not
  // mistaken for one of its entries
  seat: {
    flexShrink: 0,
    marginTop: 'auto',
    paddingBlock: 12,
    paddingInlineStart: { default: 14, [at.slim]: 26 },
  },
  key: {
    display: 'grid',
    width: 36,
    height: 36,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 10,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  glyph: { width: 16, height: 16 },
})

type Folded = {
  [Key in keyof LayoutPreferences]: LayoutPreferences[Key] extends boolean ? Key : never
}[keyof LayoutPreferences]

/** folds a rail to the names under their icons, and back; this browser remembers which */
export function RailFold({
  preference,
  label,
  xstyle,
}: {
  preference: Folded
  label: string
  xstyle?: stylex.StyleXStyles
}) {
  const folded = useLayoutPreference(preference)
  const hydrating = useHydrating()
  return (
    <div {...stylex.props(styles.seat, xstyle)}>
      <button
        type="button"
        data-testid="rail-fold"
        aria-label={label}
        data-hint={label}
        aria-expanded={hydrating ? undefined : !folded}
        disabled={hydrating}
        onClick={({ currentTarget }) => {
          turnRail(currentTarget.closest('aside'))
          setLayoutPreference(preference, !folded)
        }}
        {...stylex.props(styles.key)}
      >
        <PanelLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
      </button>
    </div>
  )
}
