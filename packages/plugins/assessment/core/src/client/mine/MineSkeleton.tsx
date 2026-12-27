'use client'

import * as stylex from '@stylexjs/stylex'
import { Bone, OutlineRows, Wave } from '@qualy/ui/outline'
import {
  FolioOutline,
  HandBlock,
  HandHead,
  OutlineSeek,
  OutlineWays,
} from '../outline/FolioOutline.tsx'
import { HandUntil, KnownUntil } from '../times/KnownUntil.tsx'
import { useOpenNow } from '../times/use-open-now.ts'
import * as m from '#messages'

// The page of claims before its claims are there: the questions beside them,
// a ring to each claim under what it waits for, and the claims themselves. In
// the hand it opens on all of them, one of its three faces.

const styles = stylex.create({
  sorts: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 34,
    rowGap: 12,
    paddingBlock: '10px 19px',
  },
  word: { display: 'flex', height: 22, alignItems: 'center' },
  sort: { display: 'flex', flexDirection: 'column', gap: 10 },
  rings: { display: 'flex', gap: 7 },
})

const LINES = [
  { w: 60, figure: true, tall: true },
  { w: 58 },
  { w: 64, figure: true, head: true },
  { w: 88, figure: true, deep: true },
  { w: 64, figure: true, head: true },
  { w: 58 },
  { w: 74, figure: true, deep: true },
  { w: 74, figure: true, deep: true },
  { w: 64, figure: true, head: true },
  { w: 92, figure: true },
  { w: 118, figure: true },
  { w: 60, figure: true },
]

/** how many of each sort there are, as so many rings */
function Sorts() {
  return (
    <div {...stylex.props(styles.sorts)}>
      {[1, 3, 6].map((many, at) => (
        <Wave key={at} at={at} xstyle={styles.sort}>
          <span {...stylex.props(styles.word)}>
            <Bone w={52} h={11} />
          </span>
          <span {...stylex.props(styles.rings)}>
            {Array.from({ length: many }, (_, ring) => (
              <Bone key={ring} w={20} h={20} round />
            ))}
          </span>
        </Wave>
      ))}
    </div>
  )
}

export function MineSkeleton({ quiet = false }: { quiet?: boolean }) {
  // there is a key to begin one with where any may be begun at the moment
  const begins = useOpenNow('assessment.entry.create')
  return (
    <FolioOutline
      quiet={quiet}
      page={m.entry_tab()}
      contents={m.entry_tab()}
      note={<Bone w={62} h={18} />}
      wide
      lines={LINES}
      title={m.mine_all()}
      tools={<OutlineSeek hint={m.mine_find()} wide={232} />}
      under={<Sorts />}
      known={<KnownUntil code="assessment.entry.submit" />}
      hand={
        <HandHead name={m.entry_tab()} keys={begins && <Bone w={72} h={36} />}>
          <HandBlock room={14}>
            <OutlineWays names={[m.mine_all(), m.mine_items(), m.mine_log()]} chosen={0} />
          </HandBlock>
          <HandUntil code="assessment.entry.submit" room={10} />
          <HandBlock row room={10}>
            <OutlineSeek hint={m.mine_find()} />
          </HandBlock>
          <HandBlock>
            <Sorts />
          </HandBlock>
          <OutlineRows lead="ring" height={62} />
        </HandHead>
      }
    >
      <OutlineRows lead="ring" height={58} />
    </FolioOutline>
  )
}
