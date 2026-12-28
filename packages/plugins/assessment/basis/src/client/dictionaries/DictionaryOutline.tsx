'use client'
import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { HandWaits } from '@qualy/ui/folio'
import { Bone, Waits, Wave } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { WorkFrame } from '@qualy/ui/work-frame'
import { Columns, Work } from '../charter/Bar.tsx'
import { RowGrid } from './rows/RowGrid.tsx'
import * as m from '#messages'

// A dictionary before it is here, in the frame it comes in: the same rail and
// the lines of its table.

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
})

const NAMES = ['34%', '64%', '46%', '58%', '40%', '52%'] as const

export function DictionaryOutline() {
  return (
    <>
      <AtWidth below={768}>
        <Waits label={m.dictionary_rail()}>
          <HandWaits />
        </Waits>
      </AtWidth>
      <AtWidth from={768}>
        <WorkFrame
          pending
          testId="dictionary-waiting"
          labels={{ rail: m.dictionary_rail(), resize: m.rail_resize() }}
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
            <Work
              still
              label={m.rows_title()}
              bar={
                <div {...stylex.props(styles.bar)}>
                  <Bone w={52} h={13} />
                </div>
              }
            >
              <RowGrid
                dictionaryId=""
                columns={undefined}
                rows={undefined}
                adding={false}
                onAdding={() => {}}
              />
            </Work>
          </Columns>
        </WorkFrame>
      </AtWidth>
    </>
  )
}
