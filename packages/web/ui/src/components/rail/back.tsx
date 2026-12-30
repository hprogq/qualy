'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { ArrowLeftIcon } from 'lucide-react'

import { tokens } from '../../theme/tokens.stylex.ts'
import { rail as at } from './widths.stylex.ts'

const styles = stylex.create({
  // its own room says in which shape it stands, whatever it is laid in
  seat: { flexShrink: 0, containerType: 'inline-size', containerName: 'rail' },
  key: {
    display: { default: 'inline-flex', [at.slim]: 'flex' },
    boxSizing: 'border-box',
    height: { default: 30, [at.slim]: 52 },
    flexDirection: { default: 'row', [at.slim]: 'column' },
    alignItems: 'center',
    justifyContent: 'center',
    gap: { default: 7, [at.slim]: 5 },
    marginInlineStart: { default: 16, [at.slim]: 8 },
    marginInlineEnd: { default: 0, [at.slim]: 8 },
    paddingInline: { default: 7, [at.slim]: 0 },
    borderRadius: 8,
    fontSize: { default: 13, [at.slim]: 11.5 },
    lineHeight: { default: '20px', [at.slim]: '14px' },
    whiteSpace: 'nowrap',
    textDecoration: 'none',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: {
      default: 'transparent',
      [at.slim]: { default: 'transparent', ':hover': tokens.hoverSurface },
    },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  glyph: {
    width: { default: 14, [at.slim]: 18 },
    height: { default: 14, [at.slim]: 18 },
    flexShrink: 0,
  },
})

/**
 * From what a rail is about back to all there are of its kind, by their name and
 * over its own. In a rail folded to its icons it has the word under the arrow, as
 * the entries have theirs.
 */
export function RailBack({
  label,
  link,
  xstyle,
}: {
  /** what the page it leads to is called */
  label: ReactNode
  /** the link itself, given what is written on it */
  link: (key: { readonly className: string; readonly children: ReactNode }) => ReactNode
  /** where it is laid in something with room of its own around it */
  xstyle?: StyleXStyles
}) {
  return (
    <div {...stylex.props(styles.seat, xstyle)}>
      {link({
        className: stylex.props(styles.key).className ?? '',
        children: (
          <>
            <ArrowLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
            {label}
          </>
        ),
      })}
    </div>
  )
}
