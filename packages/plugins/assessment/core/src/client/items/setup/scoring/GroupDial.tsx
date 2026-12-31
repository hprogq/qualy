import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useEnters } from '@qualy/ui/use-enters'
import { trimAmount } from '../../../entry/model.ts'
import type { TreeGroup } from '../../paper.ts'
import type { PaperTree } from '../../paper/tree.ts'
import { groupNameOf } from '../../paper/words.ts'
import { setupPage } from '../shape.stylex.ts'
import * as m from '#messages'

// All the points of a round as a ring of short pieces, a piece for so many
// points, with a gap between one group and the next: those of the group that
// is meant are in ink. On a page that is gone to they are inked one after
// another, as every ring of the product is drawn round.

const PIECES = 60
const GAP = 0.05
const TURN = 2 * Math.PI
const REDUCE = '@media (prefers-reduced-motion: reduce)'
/** how long the last of them waits for its turn, however many there are */
const ROUND_MS = 420

const inked = stylex.keyframes({
  from: { fill: `color-mix(in oklab, ${tokens.foreground} 9%, transparent)` },
})

const styles = stylex.create({
  seat: {
    position: 'relative',
    display: 'grid',
    marginBlockStart: { default: 14, [setupPage.narrow]: 8 },
    placeItems: 'center',
  },
  ring: { display: 'block' },
  piece: {
    fill: `color-mix(in oklab, ${tokens.foreground} 9%, transparent)`,
    transitionProperty: 'fill',
    transitionDuration: '200ms',
  },
  beside: { fill: `color-mix(in oklab, ${tokens.foreground} 28%, transparent)` },
  meant: { fill: tokens.foreground },
  later: (at: number) => ({ transitionDelay: `${String(at * 5)}ms` }),
  comes: (at: number, of: number) => ({
    animationName: { default: inked, [REDUCE]: 'none' },
    animationDuration: '160ms',
    animationDelay: `${String(Math.round((ROUND_MS * at) / of))}ms`,
    animationTimingFunction: 'ease-out',
    animationFillMode: 'backwards',
  }),
  middle: {
    position: 'absolute',
    display: 'flex',
    width: 128,
    flexDirection: 'column',
    alignItems: 'center',
    textAlign: 'center',
  },
  name: {
    maxWidth: '100%',
    overflow: 'hidden',
    fontSize: 12.5,
    lineHeight: '18px',
    fontWeight: 500,
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  figure: {
    fontSize: 42,
    lineHeight: '46px',
    fontWeight: 600,
    letterSpacing: '-0.035em',
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
  figureLong: { fontSize: 28 },
  under: { fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
})

const capOf = (group: TreeGroup | undefined): number => Number(group?.cap ?? 0) || 0
const at = (radius: number, turn: number) =>
  `${(radius * Math.cos(turn)).toFixed(2)} ${(radius * Math.sin(turn)).toFixed(2)}`
const sector = (from: number, to: number): string =>
  `M${at(100, from)}A100 100 0 0 1 ${at(100, to)}L${at(75, to)}A75 75 0 0 0 ${at(75, from)}Z`

export function GroupDial({ tree, at: groupId }: { tree: PaperTree; at: string }) {
  const enters = useEnters()
  const { root } = tree
  const meant = tree.groupOf(groupId)
  const kids = root === undefined ? [] : tree.kidsOf(root.id)
  // a round without any group is one whole
  const firsts = kids.length === 0 && root !== undefined ? [root] : kids
  // one without a limit of its own is as wide as the others are on average
  const capped = firsts.map(capOf).filter((cap) => cap > 0)
  const usual = capped.length === 0 ? 1 : capped.reduce((a, b) => a + b, 0) / capped.length
  const weights = firsts.map((group) => capOf(group) || usual)
  const all = weights.reduce((a, b) => a + b, 0)
  /** the one of them the group that is meant adds up into */
  const outer = (() => {
    let one = meant
    while (one !== undefined && one.parentGroupId !== null && one.parentGroupId !== root?.id) {
      one = tree.groupOf(one.parentGroupId)
    }
    return one
  })()
  const whole = meant !== undefined && meant.id === root?.id
  const room = TURN - firsts.length * GAP
  let turned = -Math.PI / 2 + GAP / 2
  const pieces = firsts.flatMap((group, index) => {
    const wide = (weights[index]! / all) * room
    const count = Math.max(1, Math.round((weights[index]! / all) * PIECES))
    const each = wide / count
    const from = turned
    turned += wide + GAP
    const inside = !whole && group.id === outer?.id
    const dark =
      whole || group.id === meant?.id
        ? count
        : inside
          ? Math.max(1, Math.round(((capOf(meant) || capOf(group)) / (capOf(group) || 1)) * count))
          : 0
    return Array.from({ length: count }, (_, piece) => ({
      key: `${group.id}:${String(piece)}`,
      d: sector(from + piece * each + 0.015, from + (piece + 1) * each - 0.015),
      look: piece < dark ? styles.meant : inside ? styles.beside : undefined,
      piece,
      count,
    }))
  })
  const figure = meant?.cap == null ? m.setup_unlimited() : trimAmount(meant.cap)
  return (
    <div aria-hidden {...stylex.props(styles.seat)}>
      <svg viewBox="-104 -104 208 208" width={196} height={196} {...stylex.props(styles.ring)}>
        {pieces.map(({ key, d, look, piece, count }) => (
          <path
            key={key}
            d={d}
            {...stylex.props(
              styles.piece,
              look,
              styles.later(piece),
              enters && look !== undefined && styles.comes(piece, count),
            )}
          />
        ))}
      </svg>
      {meant !== undefined && (
        <div {...stylex.props(styles.middle)}>
          <span {...stylex.props(styles.name)}>
            {whole ? m.setup_total() : groupNameOf(meant.name)}
          </span>
          <span {...stylex.props(styles.figure, figure.length > 4 && styles.figureLong)}>
            {figure}
          </span>
          {!whole && root !== undefined && (
            <span {...stylex.props(styles.under)}>
              {root.cap === null
                ? m.setup_totalFree()
                : m.setup_totalOf({ total: trimAmount(root.cap) })}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
