import * as stylex from '@stylexjs/stylex'
import { entrance } from '@qualy/ui/entrance'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useEnters } from '@qualy/ui/use-enters'
import type { Bit } from './drawing.ts'

// A strip of what a column holds. It is for the eye and the pointer: whoever
// cannot use it finds the same choices as boxes and fields in the column's
// own window, so it is hidden from a reader of the page.

const ink = (share: number) =>
  `color-mix(in oklab, ${tokens.foreground} ${String(share)}%, ${tokens.surface})`

const styles = stylex.create({
  strip: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 2 },
  small: { height: 18, maxWidth: 220 },
  large: { height: 34, gap: 2.5, touchAction: 'none' },
  bit: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    minWidth: 1,
    borderRadius: 1.5,
    transitionProperty: 'background-color, height',
    transitionDuration: '200ms',
  },
  picks: {
    cursor: 'pointer',
    // a taller seat than the ink, so a thin piece is easily met
    position: 'relative',
    '::after': { content: '""', position: 'absolute', insetInline: -1, insetBlock: -6 },
  },
  first: { backgroundColor: ink(64) },
  second: { backgroundColor: ink(46) },
  third: { backgroundColor: ink(34) },
  fourth: { backgroundColor: ink(26) },
  fifth: { backgroundColor: ink(19) },
  even: { backgroundColor: ink(22) },
  rest: { backgroundColor: ink(10) },
  none: { backgroundColor: ink(7) },
  chosen: { backgroundColor: tokens.foreground },
  left: { backgroundColor: ink(12) },
})

const heights = stylex.create({
  small0: { height: 10 },
  small1: { height: 14 },
  small2: { height: 18 },
  large0: { height: 16 },
  large1: { height: 26 },
  large2: { height: 34 },
})

export function Bits({
  bits,
  size = 'small',
  titleOf,
  onPick,
}: {
  bits: readonly Bit[]
  size?: 'small' | 'large'
  /** what a piece stands for, on its hint */
  titleOf: (of: NonNullable<Bit['of']>) => string
  onPick?: ((of: NonNullable<Bit['of']>, at: number) => void) | undefined
}) {
  const enters = useEnters()
  return (
    <div
      aria-hidden
      data-slot="bits"
      {...stylex.props(
        styles.strip,
        size === 'small' ? styles.small : styles.large,
        enters && entrance.drawn,
      )}
    >
      {bits.map((bit, at) => {
        const { of } = bit
        const picks = onPick !== undefined && of !== null && of.kind !== 'rest' && of.many > 0
        return (
          <span
            key={at}
            data-bit={at}
            data-tone={bit.tone}
            {...(of === null || of.many === 0 ? {} : { title: titleOf(of) })}
            {...(picks ? { onClick: () => onPick(of, at) } : {})}
            {...stylex.props(
              styles.bit,
              styles[bit.tone],
              heights[`${size}${bit.tall}`],
              picks && styles.picks,
            )}
          />
        )
      })}
    </div>
  )
}
