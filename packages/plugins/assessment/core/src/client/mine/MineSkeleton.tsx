'use client'

import * as stylex from '@stylexjs/stylex'
import { Bone, OutlineRows, Wave } from '@qualy/ui/outline'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { FolioOutline, HandBlock, OutlineSeek } from '../outline/FolioOutline.tsx'
import * as m from '#messages'

// The page of claims before its claims are there: the questions beside them,
// a ring to each claim under what it waits for, and the claims themselves.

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
  title: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 10,
    paddingInline: layout.pageGutter,
    paddingBlockStart: 14,
  },
  name: { flexGrow: 1, fontSize: 22, lineHeight: '30px', fontWeight: 600 },
  rule: {
    marginBlockStart: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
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
      hand={
        <>
          <div {...stylex.props(styles.title)}>
            <h1 {...stylex.props(styles.name)}>{m.entry_tab()}</h1>
            <Bone w={72} h={36} />
          </div>
          <HandBlock>
            <Sorts />
          </HandBlock>
          <div {...stylex.props(styles.rule)} />
          <OutlineRows lead="ring" height={76} />
        </>
      }
    >
      <OutlineRows lead="ring" height={58} />
    </FolioOutline>
  )
}
