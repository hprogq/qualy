import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Bone, waveAt, Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// One thing an account is kept by, a line to each: what it is and how it
// stands, and the keys that do something about it.

const styles = stylex.create({
  line: {
    display: 'grid',
    gridTemplateColumns: {
      default: '20px minmax(0, 1fr) auto',
      [breakpoints.phone]: '20px minmax(0, 1fr)',
    },
    minHeight: 60,
    alignItems: 'center',
    columnGap: 14,
    rowGap: 8,
    paddingBlock: 10,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  glyph: { display: 'grid', width: 20, height: 20, placeItems: 'center' },
  words: { minWidth: 0, overflowWrap: 'anywhere' },
  name: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 9, fontWeight: 600 },
  under: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  acts: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    gridColumnStart: { default: 'auto', [breakpoints.phone]: 2 },
    fontSize: 13,
    color: tokens.mutedForeground,
  },
})

export function AccountLine({
  glyph,
  name,
  mark,
  under,
  acts,
  ...marks
}: {
  glyph: ReactNode
  name: ReactNode
  /** how it stands, beside its name */
  mark?: ReactNode
  under?: ReactNode
  acts?: ReactNode
  [mark: `data-${string}`]: string | undefined
}) {
  return (
    <div {...marks} {...stylex.props(styles.line)}>
      <span aria-hidden {...stylex.props(styles.glyph)}>
        {glyph}
      </span>
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.name)}>
          {name}
          {mark}
        </span>
        {under !== undefined && <span {...stylex.props(styles.under)}>{under}</span>}
      </span>
      {acts !== undefined && <span {...stylex.props(styles.acts)}>{acts}</span>}
    </div>
  )
}

/** a few of them before anybody knows how they stand; the names there are, are written */
export function AccountLinesWait({ names }: { names: readonly (string | null)[] }) {
  return (
    <div aria-hidden>
      {names.map((name, at) => (
        <div key={at} {...stylex.props(styles.line, waveAt(at))}>
          <span {...stylex.props(styles.glyph)}>
            <Bone w={18} h={18} />
          </span>
          <span {...stylex.props(styles.words)}>
            <span {...stylex.props(styles.name)}>{name ?? <Words w={72} />}</span>
            <Words w={[132, 168, 148][at % 3]!} h={9} xstyle={styles.under} />
          </span>
          <Bone w={64} h={24} />
        </div>
      ))}
    </div>
  )
}
