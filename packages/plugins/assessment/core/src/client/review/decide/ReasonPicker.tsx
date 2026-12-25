import * as stylex from '@stylexjs/stylex'
import { useEffect } from 'react'
import { RequiredMark } from '@qualy/ui/admin'
import { Chip, ChipGroup } from '@qualy/ui/chip'
import { Kbd } from '@qualy/ui/kbd'
import * as m from '#messages'
import { useFinePointer } from '../pointer.ts'
import { decideStyles } from './styles.ts'

// The reasons a round offers for sending something back or up.

/** a reason on offer: what it goes out as, and what it reads as */
export interface OfferedReason {
  readonly id: string
  readonly label: string
}

const styles = stylex.create({
  reasonWords: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    whiteSpace: 'nowrap',
  },
  picker: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  pickerHead: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
  },
  pickerLabel: {
    fontSize: 14,
    fontWeight: 500,
  },
})

/**
 * The reasons on offer, one pickable at a time; absent list, absent block.
 *
 * Every one up to the ninth answers to its bare digit - picking the
 * reason is the one thing every send-back and escalation does, so the
 * plainest keys belong to it. The chosen one goes solid with a check: an
 * outline that only thickened was invisible from the corner of an eye.
 */
export function ReasonPicker({
  reasons,
  value,
  onChange,
}: {
  reasons: readonly OfferedReason[]
  /** the identity of the one picked; empty while none is */
  value: string
  onChange: (next: string) => void
}) {
  const fine = useFinePointer()
  // read from the document, like the dialog's other keys - but never over
  // the comment box: a digit typed into a sentence is a digit, so the keys
  // only answer while the cursor is out of the fields. The dialog holds the
  // cursor back until a reason is picked, which is what makes them land.
  useEffect(() => {
    if (!fine || reasons.length === 0) return
    const down = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const typing =
        event.target instanceof HTMLElement && event.target.closest('input, textarea') !== null
      if (typing) return
      const digit = event.code.startsWith('Digit') ? Number(event.code.slice(5)) : Number(event.key)
      if (Number.isInteger(digit) && digit >= 1 && digit <= Math.min(9, reasons.length)) {
        event.preventDefault()
        onChange(reasons[digit - 1]!.id)
      }
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [fine, reasons, onChange])
  if (reasons.length === 0) return null
  return (
    <div {...stylex.props(styles.picker)}>
      <div {...stylex.props(styles.pickerHead)}>
        <span {...stylex.props(styles.pickerLabel)}>
          {m.review_reasonLabel()}
          <RequiredMark />
        </span>
        <span {...stylex.props(decideStyles.quietNote)}>{m.review_reasonHint()}</span>
      </div>
      <ChipGroup value={value} onChange={(next) => onChange(next)}>
        {reasons.map((reason, index) => (
          <Chip key={reason.id} value={reason.id}>
            <span {...stylex.props(styles.reasonWords)}>
              {reason.label}
              {fine && index < 9 && <Kbd>{index + 1}</Kbd>}
            </span>
          </Chip>
        ))}
      </ChipGroup>
    </div>
  )
}
