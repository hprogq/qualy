import type { ReactNode } from 'react'
import { ExamplesTable } from '../examples/ExamplesTable.tsx'
import type { DraftExample } from '../draft/content.ts'
import { TrialPanel } from '../trial/TrialPanel.tsx'
import { AskKey } from './AskKey.tsx'
import type { Bench } from './bench.ts'
import { CodePane } from './CodePane.tsx'
import { DraftEnds, type DraftEnd } from './DraftEnds.tsx'
import { FormatKey } from './FormatKey.tsx'
import { Work } from './Frame.tsx'
import { PanelHead } from './PanelHead.tsx'
import { ProblemList } from './ProblemList.tsx'
import { WorkHead } from './WorkHead.tsx'
import * as m from '#messages'

export type FootTab = 'examples' | 'problems'

/** the code, over what it makes of the examples or what is wrong with it */
export function CodePlace({
  bench,
  end,
  notices,
  beginning,
  foot,
  onFoot,
  onTry,
  onTakeKept,
}: {
  readonly bench: Bench
  readonly end: DraftEnd
  readonly notices: ReactNode
  /** the ways to begin, where nothing is written yet */
  readonly beginning: ReactNode | null
  readonly foot: FootTab
  readonly onFoot: (tab: FootTab) => void
  readonly onTry: (example: DraftExample) => void
  readonly onTakeKept: () => void
}) {
  const { formula, asking, archived, compilation, draft, problems, standing } = bench
  const errors = problems.filter(({ severity }) => severity === 'error').length
  return (
    <Work
      head={
        <WorkHead
          of={formula.name}
          title={m.editor_source()}
          tools={
            beginning === null && (
              <>
                {asking !== null && (
                  <>
                    <AskKey ask="check" asking={asking} shortens />
                    <AskKey ask="explain" asking={asking} shortens />
                  </>
                )}
                {!archived && <FormatKey lease={bench.lease} />}
              </>
            )
          }
        >
          <DraftEnds bench={bench} end={end} />
        </WorkHead>
      }
      notices={notices}
      footLabel={m.workbench_foot()}
      foot={
        <>
          <PanelHead
            label={m.workbench_foot()}
            on={foot}
            onTab={onFoot}
            tabs={[
              { key: 'examples', label: m.editor_tests(), count: draft.content.examples.length },
              {
                key: 'problems',
                label: m.problems_title(),
                ...(problems.length === 0 ? {} : { count: problems.length }),
                ...(errors > 0 ? { tone: 'bad' } : problems.length > 0 ? { tone: 'warn' } : {}),
              },
            ]}
          >
            {asking !== null &&
              beginning === null &&
              (foot === 'problems' ? (
                errors > 0 && <AskKey ask="fix" asking={asking} />
              ) : (
                <>
                  {standing.failing > 0 && <AskKey ask="mend" asking={asking} />}
                  <AskKey ask="examples" asking={asking} />
                </>
              ))}
          </PanelHead>
          {foot === 'problems' ? (
            <ProblemList compilation={compilation} problems={problems} onPlace={bench.onPlace} />
          ) : (
            <ExamplesTable bench={bench} onTry={onTry} />
          )}
        </>
      }
      sideLabel={m.editor_tryTitle()}
      side={<TrialPanel trial={bench.trial} lit={bench.lit} onLit={bench.onLit} />}
    >
      {beginning ?? <CodePane bench={bench} onTakeKept={onTakeKept} />}
    </Work>
  )
}
