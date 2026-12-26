'use client'

import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
import { ScreenFill } from '@qualy/web-runtime'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { Bone, Outline, OutlineRows } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { StageHead } from './StageHead.tsx'
import { TaskList } from './TaskList.tsx'
import { desk as at } from './widths.stylex.ts'

// The round's front page before it is here: the stage it is in and what waits
// on the reader, each as it draws itself while it waits, over what happened
// lately. Who the reader is in the round is not known yet, so what stands
// under the two has no name.

const styles = stylex.create({
  whole: { flexBasis: '0%' },
  room: { containerType: 'inline-size', containerName: 'desk' },
  lower: {
    display: 'grid',
    columnGap: 48,
    rowGap: 28,
    paddingBlockStart: { default: 28, [breakpoints.phone]: 20 },
    paddingInline: { default: 36, [breakpoints.phone]: layout.pageGutter },
    gridTemplateColumns: { default: 'minmax(0, 1fr)', [at.two]: 'minmax(0, 1.7fr) minmax(0, 1fr)' },
  },
  part: { minWidth: 0 },
  words: { display: 'flex', flexDirection: 'column', gap: 14, paddingBlockStart: 26 },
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
              <StageHead stages={[]} pending status="active" now={0} dues={[]} near={null} />
              <TaskList
                tasks={[]}
                now={0}
                pending
                busy={false}
                clear={{ says: null, act: null }}
                failed={null}
                onOpen={nothing}
                onAct={nothing}
                onDrop={nothing}
                onNear={nothing}
              />
              <div {...stylex.props(styles.lower)}>
                <div {...stylex.props(styles.part)}>
                  <Bone w={72} h={15} />
                  <OutlineRows flush rows={5} height={56} lead="ring" />
                </div>
                <div {...stylex.props(styles.part)}>
                  <Bone w={72} h={15} />
                  <div {...stylex.props(styles.words)}>
                    <Bone w="92%" />
                    <Bone w="84%" />
                    <Bone w="46%" />
                  </div>
                </div>
              </div>
            </div>
          </FolioBody>
        </FolioSheet>
      </Folio>
    </Outline>
  )
}
