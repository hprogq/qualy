'use client'
import { ScreenFill } from '@qualy/web-runtime'
import { BatchScreen } from './batch/BatchScreen.tsx'
import { Desk } from './desk/Desk.tsx'
import type { DrawnNote } from './desk/DeskNote.tsx'
import * as m from '#messages'

/** the round's front page: where it is, what waits on the reader, and what happened lately */
export default function BatchOverviewPage({ drawnNote }: { drawnNote?: DrawnNote } = {}) {
  return (
    <>
      <ScreenFill from="tablet" />
      <BatchScreen title={m.overview_tab()} chrome="none">
        {(batch) => <Desk key={batch.id} batch={batch} drawnNote={drawnNote} />}
      </BatchScreen>
    </>
  )
}
