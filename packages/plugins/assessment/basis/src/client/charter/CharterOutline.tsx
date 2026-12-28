'use client'
import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { HandWaits } from '@qualy/ui/folio'
import { Bone, Waits, Wave, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { WorkFrame } from '@qualy/ui/work-frame'
import { Columns, PaperSide, Work } from './Bar.tsx'
import * as m from '#messages'

// A charter before it is here, in the frame it comes in: the same rail, the
// file at the same width and the clauses beside it.

const styles = stylex.create({
  rail: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: 20,
    paddingBlock: 20,
    paddingInline: 24,
  },
  bar: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 52,
    flexShrink: 0,
    alignItems: 'center',
    paddingInline: 24,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  stack: { padding: '18px 22px 40px' },
  // paper is light whatever the reader's scheme is
  sheet: {
    aspectRatio: '1 / 1.414',
    borderRadius: 2,
    backgroundColor: '#ffffff',
    boxShadow: '0 0 0 1px rgb(0 0 0 / 0.08), 0 8px 22px -10px rgb(0 0 0 / 0.28)',
  },
  clause: {
    display: 'grid',
    gridTemplateColumns: '72px minmax(0, 1fr)',
    columnGap: 6,
    paddingBlock: 9,
    paddingInline: 24,
    fontSize: 14,
    lineHeight: '23px',
  },
  lines: { display: 'grid' },
})

const NAMES = ['34%', '72%', '46%', '58%', '40%', '52%'] as const
/** how far the words of each clause go: a line that is full, and one that is not */
const CLAUSES = [
  ['96%', '62%'],
  ['88%'],
  ['98%', '94%', '38%'],
  ['92%', '46%'],
  ['74%'],
  ['97%', '81%'],
  ['95%', '30%'],
] as const

function Desk() {
  return (
    <WorkFrame
      pending
      testId="charter-waiting"
      labels={{ rail: m.rail_label(), resize: m.rail_resize() }}
      rail={
        <div {...stylex.props(styles.rail)}>
          {NAMES.map((width, at) => (
            <Wave key={at} at={at}>
              <Bone w={width} h={12} />
            </Wave>
          ))}
        </div>
      }
    >
      <Columns>
        <PaperSide
          bar={
            <div {...stylex.props(styles.bar)}>
              <Bone w={64} h={13} />
            </div>
          }
        >
          <div {...stylex.props(styles.stack)}>
            <div {...stylex.props(styles.sheet)} />
          </div>
        </PaperSide>
        <Work
          label={m.view_text()}
          bar={
            <div {...stylex.props(styles.bar)}>
              <Bone w={52} h={13} />
            </div>
          }
        >
          {CLAUSES.map((lines, at) => (
            <Wave key={at} at={at} xstyle={styles.clause}>
              <Words w={48} />
              <span {...stylex.props(styles.lines)}>
                {lines.map((width, n) => (
                  <Words key={n} w={width} />
                ))}
              </span>
            </Wave>
          ))}
        </Work>
      </Columns>
    </WorkFrame>
  )
}

export function CharterOutline() {
  return (
    <>
      <AtWidth below={768}>
        <Waits label={m.rail_label()}>
          <HandWaits end={false} />
        </Waits>
      </AtWidth>
      <AtWidth from={768}>
        <Desk />
      </AtWidth>
    </>
  )
}
