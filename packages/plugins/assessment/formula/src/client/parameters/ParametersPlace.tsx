import type { ReactNode } from 'react'
import { TrialPanel } from '../trial/TrialPanel.tsx'
import type { Bench } from '../workbench/bench.ts'
import { DraftEnds, type DraftEnd } from '../workbench/DraftEnds.tsx'
import { Work } from '../workbench/Frame.tsx'
import { WorkHead } from '../workbench/WorkHead.tsx'
import { ParameterGrid } from './ParameterGrid.tsx'
import * as m from '#messages'

/** the parameters on a page of their own, beside a try of the formula */
export function ParametersPlace({
  bench,
  end,
  notices,
}: {
  readonly bench: Bench
  readonly end: DraftEnd
  readonly notices: ReactNode
}) {
  return (
    <Work
      head={
        <WorkHead of={bench.formula.name} title={m.parameters_label()}>
          <DraftEnds bench={bench} end={end} />
        </WorkHead>
      }
      notices={notices}
      sideLabel={m.editor_tryTitle()}
      side={<TrialPanel trial={bench.trial} lit={bench.lit} onLit={bench.onLit} />}
    >
      <ParameterGrid bench={bench} />
    </Work>
  )
}
