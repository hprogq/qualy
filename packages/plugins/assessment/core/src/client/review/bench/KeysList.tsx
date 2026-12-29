import * as stylex from '@stylexjs/stylex'
import { Kbd, KbdGroup } from '@qualy/ui/kbd'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  title: { fontWeight: 600, fontSize: 14 },
  row: { display: 'flex', minHeight: 34, alignItems: 'center', gap: 12, fontSize: 14 },
  name: { minWidth: 0, flexGrow: 1, color: tokens.surfaceMutedForeground },
  foot: {
    margin: 0,
    marginBlockStart: 6,
    paddingBlockStart: 8,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
})

/** every key of the desk, in the order they come to hand */
export function KeysList() {
  const keys: readonly (readonly [readonly string[], string])[] = [
    [['A'], m.bench_pass()],
    [['R'], m.bench_refuse()],
    [['S'], m.bench_ask()],
    [['E'], m.bench_raise()],
    [['⌘', '↵'], m.bench_keyConfirm()],
    [['⌘', 'Z'], m.bench_keyUndo()],
    [['J', 'K'], m.bench_keyMove()],
    [['Q'], m.bench_queue()],
    [['1', '9'], m.bench_keyPapers()],
    [['↑', '↓', 'Space'], m.bench_keyScroll()],
    [['+', '−', '0'], m.bench_keySize()],
    [['F'], m.bench_keyWide()],
    [['B'], m.bench_keyTurn()],
    [['D'], m.bench_keyCompare()],
    [['N', 'P'], m.bench_keyWalk()],
    [['Esc'], m.bench_keyClose()],
  ]
  return (
    <div>
      <div {...stylex.props(styles.title)}>{m.review_keysTitle()}</div>
      {keys.map(([caps, name]) => (
        <div key={name} {...stylex.props(styles.row)}>
          <span {...stylex.props(styles.name)}>{name}</span>
          <KbdGroup>
            {caps.map((cap) => (
              <Kbd key={cap}>{cap}</Kbd>
            ))}
          </KbdGroup>
        </div>
      ))}
      <p {...stylex.props(styles.foot)}>{m.bench_keysFoot()}</p>
    </div>
  )
}
