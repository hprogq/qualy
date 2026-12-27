import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { SharePieces } from './SharePieces.tsx'
import * as m from '#messages'

// What some many are made up of: a line to each part, how much of the whole it
// is, and how many.

const styles = stylex.create({
  shares: {
    display: 'grid',
    gridTemplateColumns: 'fit-content(112px) minmax(48px, 1fr) auto',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 8,
    margin: 0,
    fontSize: 14,
    lineHeight: '20px',
  },
  share: { display: 'contents' },
  name: { minWidth: 0, color: tokens.mutedForeground, overflowWrap: 'anywhere' },
  figure: { margin: 0, textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
})

export interface Share {
  readonly key: string
  readonly name: ReactNode
  readonly many: number
}

export function Shares({
  of,
  whole = of.reduce((sum, one) => sum + one.many, 0),
}: {
  of: readonly Share[]
  /** what the parts are parts of; all of them together unless said */
  whole?: number
}) {
  return (
    <dl {...stylex.props(styles.shares)}>
      {of.map((one) => (
        <div key={one.key} {...stylex.props(styles.share)}>
          <dt {...stylex.props(styles.name)}>{one.name}</dt>
          <dd {...stylex.props(styles.figure)}>
            <SharePieces share={whole === 0 ? 0 : one.many / whole} />
          </dd>
          <dd {...stylex.props(styles.figure)}>{m.many({ count: one.many })}</dd>
        </div>
      ))}
    </dl>
  )
}
