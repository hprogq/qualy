'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Button } from '../button.tsx'
import { FolioFoot, FootSpace } from './body.tsx'

const styles = stylex.create({
  changed: { fontWeight: 600 },
  note: { fontSize: 13, color: tokens.mutedForeground },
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
      <span role="status" {...stylex.props(styles.changed)}>
        {says}
      </span>
      {note !== undefined && <span {...stylex.props(styles.note)}>{note}</span>}
      <FootSpace />
      <Button variant="ghost" disabled={saving} onClick={onDrop}>
        {dropLabel}
      </Button>
      <Button disabled={saving || disabled} onClick={onSave}>
        {saveLabel}
      </Button>
    </FolioFoot>
  )
}
