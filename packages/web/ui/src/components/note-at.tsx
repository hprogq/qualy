'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Tooltip as MTooltip } from '@mantine/core'

import { panel } from '../lib/panel.ts'
import { tokens } from '../theme/tokens.stylex.ts'

// Something said beside an element while somebody works in it: it is read and
// not used, never takes the focus, and lets every press through.

const styles = stylex.create({
  note: {
    boxSizing: 'border-box',
    paddingBlock: '12px 13px',
    paddingInline: 14,
    borderRadius: 12,
    boxShadow: tokens.elevation3,
    // the widget draws every tip in its own colours, by these
    '--tooltip-bg': tokens.surfaceElevated,
    '--tooltip-color': tokens.foreground,
  },
})

export function NoteAt({
  at,
  side = 'bottom',
  children,
}: {
  /** what it is said of; nothing is said while there is none */
  at: HTMLElement | null
  side?: 'top' | 'bottom'
  children: ReactNode
}) {
  if (at === null) return null
  return (
    <MTooltip
      target={at}
      opened
      label={children}
      position={`${side}-end`}
      offset={7}
      withinPortal
      multiline
      transitionProps={{ transition: 'fade', duration: 120 }}
      classNames={{ tooltip: stylex.props(panel.material, styles.note).className ?? '' }}
    />
  )
}
