import type { MouseEvent, PointerEvent } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Carried, Carry } from './use-carry.ts'

const styles = stylex.create({
  beside: {
    '::after': {
      content: '""',
      position: 'absolute',
      zIndex: 5,
      insetInlineStart: 'var(--carry-from, 12px)',
      insetInlineEnd: 12,
      height: 2,
      borderRadius: 1,
      backgroundColor: tokens.foreground,
      pointerEvents: 'none',
    },
  },
  before: { '::after': { insetBlockStart: -1 } },
  after: { '::after': { insetBlockEnd: -1 } },
  into: {
    borderRadius: 9,
    backgroundColor: tokens.selectedSurface,
    boxShadow: `inset 0 0 0 1.5px ${tokens.selectedBorder}`,
  },
})

/** what a line wears while something is carried over it */
export const overLine = (carry: Carry, of: Carried) => {
  const { over } = carry
  if (over === null || over.kind !== of.kind || over.id !== of.id) return null
  return over.edge === 'into'
    ? styles.into
    : [styles.beside, over.edge === 'before' ? styles.before : styles.after]
}

/** what makes an element such a line, for one that is drawn elsewhere */
export const carryProps = (
  carry: Carry | undefined,
  of: Carried,
  name: string,
  /** it stays where it is, and others may be laid beside it */
  stays = false,
): Record<string, unknown> =>
  carry === undefined
    ? {}
    : {
        'data-carry-kind': of.kind,
        'data-carry-id': of.id,
        ...(stays
          ? {}
          : {
              onPointerDown: (event: PointerEvent<HTMLElement>) =>
                carry.take(event, { ...of, name }),
            }),
        // the press that laid something down is no press on what lies there
        onClickCapture: (event: MouseEvent) => {
          if (carry.carried()) event.stopPropagation()
        },
      }
