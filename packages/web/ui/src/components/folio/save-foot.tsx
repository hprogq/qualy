'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Button } from '../button.tsx'
import { FolioFoot } from './body.tsx'

const styles = stylex.create({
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
  return (
    <FolioFoot acting label={says}>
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
