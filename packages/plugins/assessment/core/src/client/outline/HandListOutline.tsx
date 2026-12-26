import * as stylex from '@stylexjs/stylex'
import { Bone, Wave } from '@qualy/ui/outline'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The contents of a page in the hand before they are here: the two lists of
// everything, and a card to each group of questions (contents/HandContents).

const styles = stylex.create({
  tiles: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 10,
    paddingInline: layout.pageGutter,
    paddingBlockStart: 14,
  },
  card: {
    boxSizing: 'border-box',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 14,
    backgroundColor: tokens.surface,
  },
  tile: {
    display: 'flex',
    height: 72,
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 10,
    paddingInline: 16,
  },
  group: { paddingInline: layout.pageGutter, paddingBlockStart: 22 },
  heading: {
    display: 'flex',
    height: 24,
    alignItems: 'center',
    marginBlockEnd: 8,
    paddingInline: 4,
  },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 65,
    alignItems: 'center',
    gap: 14,
    paddingInlineStart: 16,
    paddingInlineEnd: 16,
  },
  words: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 9 },
})

export function HandListOutline() {
  return (
    <>
      <div {...stylex.props(styles.tiles)}>
        {[64, 64].map((wide, at) => (
          <div key={at} {...stylex.props(styles.card, styles.tile)}>
            <Bone w={wide} h={14} />
            <Bone w={44} h={10} />
          </div>
        ))}
      </div>
      {[1, 2, 3].map((many, group) => (
        <Wave key={group} at={group * 2} xstyle={styles.group}>
          <div {...stylex.props(styles.heading)}>
            <Bone w={58} />
          </div>
          <div {...stylex.props(styles.card)}>
            {Array.from({ length: many }, (_, row) => (
              <div key={row} {...stylex.props(styles.line)}>
                <Bone w={26} h={26} round />
                <span {...stylex.props(styles.words)}>
                  <Bone w={[86, 112, 68][(row + group) % 3]!} h={13} />
                  <Bone w={[128, 96, 142][(row + group) % 3]!} h={10} />
                </span>
              </div>
            ))}
          </div>
        </Wave>
      ))}
    </>
  )
}
