'use client'

import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { Bone, OutlineLegend, OutlineRows, Wave } from '@qualy/ui/outline'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import {
  FolioOutline,
  HandBlock,
  HandHead,
  OutlineKey,
  OutlineWays,
} from '../outline/FolioOutline.tsx'
import * as m from '#messages'

// The stages of a round before they are here: the chart with a bar to each,
// and what each of them opens under it.

const styles = stylex.create({
  chart: { display: 'flex', paddingBlock: '4px 35px', paddingInline: 28 },
  names: { display: 'flex', width: 188, flexShrink: 0, flexDirection: 'column' },
  row: { display: 'flex', height: 49, alignItems: 'center', gap: 9 },
  words: { display: 'flex', flexDirection: 'column', gap: 7 },
  days: { display: 'flex', height: 42, alignItems: 'end', justifyContent: 'space-between' },
  field: { minWidth: 0, flexGrow: 1 },
  track: { display: 'flex', height: 49, alignItems: 'center' },
  bar: { height: 26, borderRadius: 6, backgroundColor: marks.ahead },
  seat: (from: string, wide: string) => ({ marginInlineStart: from, width: wide }),
  opens: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  line: {
    display: 'grid',
    height: 34,
    gridTemplateColumns: '212fr repeat(5, 140fr) 24fr',
    alignItems: 'center',
    paddingInlineStart: 28,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  lineHead: { height: 44, fontWeight: 600 },
  // as high as the stage in force with its line of time and its two keys
  card: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 194,
    flexDirection: 'column',
    gap: 11,
    marginInline: layout.pageGutter,
    marginBlockStart: 4,
    padding: 16,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 14,
    backgroundColor: tokens.surface,
  },
  pair: { display: 'flex', gap: 8, marginBlockStart: 'auto' },
  half: { flexGrow: 1, flexBasis: '0%' },
})

const LINES = [
  { w: 60, figure: true, tall: true },
  { w: 56 },
  { w: 58, figure: true, head: true },
  { w: 58, figure: true },
  { w: 84 },
  { w: 58 },
  { w: 34 },
]
const BARS = [
  ['2%', '40%'],
  ['42%', '30%'],
  ['64%', '14%'],
  ['76%', '12%'],
  ['88%', '9%'],
] as const

export function StagesOutline({ quiet = false }: { quiet?: boolean }) {
  return (
    <FolioOutline
      quiet={quiet}
      page={m.phase_tab()}
      contents={m.phase_tab()}
      note={m.stages_starts()}
      lines={LINES}
      title={m.stages_all()}
      under={<OutlineLegend names={3} />}
      tools={
        <>
          <OutlineKey name={m.stages_enterNext()} />
          <OutlineKey icon={PlusIcon} name={m.stages_add()} main />
        </>
      }
      hand={
        <HandHead
          name={m.phase_tab()}
          bare
          keys={<OutlineKey icon={PlusIcon} name={m.stages_addKey()} bare />}
        >
          <div {...stylex.props(styles.card)}>
            <Bone w={96} h={15} />
            <Bone w={148} h={11} />
            <Bone w="100%" h={28} />
            <div {...stylex.props(styles.pair)}>
              <Bone w="50%" h={44} xstyle={styles.half} />
              <Bone w="50%" h={44} xstyle={styles.half} />
            </div>
          </div>
          <HandBlock room={9}>
            <OutlineWays names={[m.stages_list(), m.stages_chartWay()]} chosen={0} fit />
          </HandBlock>
          <OutlineRows height={86} lead="ring" />
        </HandHead>
      }
    >
      <div {...stylex.props(styles.chart)}>
        <div {...stylex.props(styles.names)}>
          <div {...stylex.props(styles.days)} />
          {BARS.map((_, at) => (
            <Wave key={at} at={at} xstyle={styles.row}>
              <Bone w={9} h={9} round />
              <span {...stylex.props(styles.words)}>
                <Bone w={[58, 58, 88, 58, 34][at]!} h={12} />
                <Bone w={[78, 82, 64, 88, 92][at]!} h={9} />
              </span>
            </Wave>
          ))}
        </div>
        <div {...stylex.props(styles.field)}>
          <div {...stylex.props(styles.days)}>
            {Array.from({ length: 16 }, (_, at) => (
              <Bone key={at} w={14} h={9} />
            ))}
          </div>
          {BARS.map(([from, wide], at) => (
            <Wave key={at} at={at} xstyle={styles.track}>
              <span {...stylex.props(styles.bar, styles.seat(from, wide))} />
            </Wave>
          ))}
        </div>
      </div>
      <div {...stylex.props(styles.opens)}>
        <div {...stylex.props(styles.line, styles.lineHead)}>
          {m.stages_openings()}
          {[56, 56, 84, 56, 30].map((wide, at) => (
            <Bone key={at} w={wide} h={11} center />
          ))}
        </div>
        {Array.from({ length: 9 }, (_, row) => (
          <Wave key={row} at={row + 3} xstyle={styles.line}>
            <Bone w={58 + ((row * 7) % 4) * 11} h={11} />
            {[0, 1, 2, 3, 4].map((at) =>
              (row + at * 2) % 5 === 0 || (at === 0 && row < 5) ? (
                <Bone key={at} w={13} h={11} center />
              ) : (
                <span key={at} />
              ),
            )}
          </Wave>
        ))}
      </div>
    </FolioOutline>
  )
}
