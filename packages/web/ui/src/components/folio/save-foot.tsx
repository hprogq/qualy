'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useJoins } from '../../hooks/use-joins.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Button } from '../button.tsx'
import { FolioFoot } from './body.tsx'

const rise = stylex.keyframes({ from: { opacity: 0, transform: 'translateY(100%)' } })

const styles = stylex.create({
  // out from under the edge of the sheet, which cuts it off until it stands
  rises: {
    animationName: { default: rise, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '220ms',
    animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  },
  words: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 10,
  },
  changed: { fontWeight: 600 },
  note: { fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground, textWrap: 'pretty' },
  // where there is no room beside the words they go under them together
  keys: { display: 'flex', flexShrink: 0, gap: 8, marginInlineStart: 'auto' },
})

/**
 * The bar of a sheet with changes on it: how many there are, what they come
 * to, and the two keys that end them. All of them are saved together.
 */
export function SaveFoot({
  says,
  note,
  dropLabel,
  saveLabel,
  saving,
  disabled = false,
  onDrop,
  onSave,
}: {
  /** how many changes are not saved */
  says: string
  /** what they come to, for whoever is about to save them */
  note?: ReactNode
  dropLabel: string
  saveLabel: string
  saving: boolean
  /** something in them has to be mended first; the note says what */
  disabled?: boolean
  onDrop: () => void
  onSave: () => void
}) {
  const joins = useJoins()
  return (
    <FolioFoot acting label={says} xstyle={joins && styles.rises}>
      <span {...stylex.props(styles.words)}>
        <span role="status" {...stylex.props(styles.changed)}>
          {says}
        </span>
        {note !== undefined && <span {...stylex.props(styles.note)}>{note}</span>}
      </span>
      <span {...stylex.props(styles.keys)}>
        <Button variant="ghost" disabled={saving} onClick={onDrop}>
          {dropLabel}
        </Button>
        <Button disabled={saving || disabled} onClick={onSave}>
          {saveLabel}
        </Button>
      </span>
    </FolioFoot>
  )
}
