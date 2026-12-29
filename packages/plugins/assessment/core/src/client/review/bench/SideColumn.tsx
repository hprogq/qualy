import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type Face, Faces } from './Faces.tsx'
import type { SideFace } from './side.ts'
import { bench, columns } from './widths.stylex.ts'
import * as m from '#messages'

// What the claim is read against: the rule and its limits, how it came to be
// here, and what else the same person handed in. One of them at a time, each
// as tall as the bench.

const styles = stylex.create({
  column: {
    position: { default: 'relative', [bench.narrow]: 'absolute' },
    insetBlock: { default: null, [bench.narrow]: 0 },
    insetInlineEnd: { default: null, [bench.narrow]: 0 },
    zIndex: { default: null, [bench.narrow]: 6 },
    boxSizing: 'border-box',
    display: { default: 'flex', [bench.narrow]: 'none' },
    width: { default: columns.side, [bench.narrow]: 'var(--q-side-column-width, 372px)' },
    minWidth: 280,
    maxWidth: '100%',
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    boxShadow: { default: 'none', [bench.narrow]: tokens.elevation3 },
    backgroundColor: tokens.background,
  },
  out: { display: 'flex' },
})

export function SideColumn({
  faces,
  face,
  out,
  onFace,
}: {
  faces: readonly Face<SideFace>[]
  face: SideFace
  /** brought out over the papers, where there is no room for it beside them */
  out: boolean
  onFace: (face: SideFace) => void
}) {
  return (
    <aside
      aria-label={m.bench_side()}
      data-testid="bench-side"
      data-bench-side=""
      data-out={out || undefined}
      {...stylex.props(styles.column, out && styles.out)}
    >
      <Faces faces={faces} face={face} onFace={onFace} />
    </aside>
  )
}
