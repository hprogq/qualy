'use client'

import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
import { ScreenFill } from '@qualy/web-runtime'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { Bone, Outline, OutlineRows } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { KnownStage } from './KnownStage.tsx'
import { TaskList } from './TaskList.tsx'
import { TimeSideOutline } from './TimeSide.tsx'
import { desk as at } from './widths.stylex.ts'

// The round's front page before it is here: the stage it is in, which is known
// by then, and what waits on the reader and the time beside them, each as it
// draws itself while it waits. What the reader has in the round is not known
// yet, so what stands under the two has no name.

const styles = stylex.create({
  whole: { flexBasis: '0%' },
  room: { containerType: 'inline-size', containerName: 'desk' },
  page: {
    display: 'grid',
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: 1136,
    marginInline: 'auto',
    alignItems: 'start',
    columnGap: 64,
    gridTemplateColumns: { default: 'minmax(0, 1fr)', [at.beside]: 'minmax(0, 1fr) 312px' },
    paddingBlock: { default: '24px 48px', [breakpoints.phone]: '0 32px' },
    paddingInline: { default: 40, [breakpoints.phone]: 0 },
  },
  main: { display: 'grid', minWidth: 0, gap: { default: 34, [breakpoints.phone]: 22 } },
  side: { display: { default: 'none', [at.beside]: 'block' } },
  part: { minWidth: 0, paddingInline: { default: 0, [breakpoints.phone]: layout.pageGutter } },
})

const nothing = () => undefined

export function OverviewOutline() {
  return (
    <Outline label={state_loading()} xstyle={styles.whole}>
      <ScreenFill from="tablet" />
      <Folio>
        <FolioSheet alone>
          <FolioBody>
            <div {...stylex.props(styles.room)}>
              <div {...stylex.props(styles.page)}>
                <div {...stylex.props(styles.main)}>
                  <KnownStage />
                  <TaskList
                    tasks={[]}
                    now={0}
                    pending
                    busy={false}
                    clear={{ says: null }}
                    failed={null}
                    onOpen={nothing}
                    onAct={nothing}
                    onDrop={nothing}
                  />
                  <div {...stylex.props(styles.part)}>
                    <Bone w={72} h={15} />
                    <OutlineRows flush rows={5} height={56} lead="ring" />
                  </div>
                </div>
                <div {...stylex.props(styles.side)}>
                  <TimeSideOutline />
                </div>
              </div>
            </div>
          </FolioBody>
        </FolioSheet>
      </Folio>
    </Outline>
  )
}
