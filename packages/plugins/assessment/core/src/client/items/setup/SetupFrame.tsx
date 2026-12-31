import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { WorkFrame } from '@qualy/ui/work-frame'
import { PreviewSheet } from '../preview/Preview.tsx'
import { BasicsPage } from './basics/BasicsPage.tsx'
import { BasisPage } from './basis/BasisPage.tsx'
import { FieldsPage } from './fields/FieldsPage.tsx'
import { FlowPage } from './flow/FlowPage.tsx'
import { FlowTools } from './flow/FlowTools.tsx'
import { partOf, type SetupLeaf } from './parts.ts'
import { ScoringPage } from './scoring/ScoringPage.tsx'
import type { Setup } from './setup.ts'
import { SetupHead } from './SetupHead.tsx'
import { SetupRail } from './SetupRail.tsx'
import { useBeside } from './use-beside.ts'
import { VersionsPage } from './versions/VersionsPage.tsx'
import * as m from '#messages'

// The pages of one question from a tablet up: all of them in a rail of their
// own, the one that is open on its sheet, and beside it the question tried
// out where that is of use.

const styles = stylex.create({
  page: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    backgroundColor: tokens.surface,
  },
  // What is out of use, or belongs to a round that is over, is read here and
  // changed nowhere: every control on the page is held at once.
  held: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    margin: 0,
    padding: 0,
    borderWidth: 0,
  },
})

const PAGE: Readonly<Record<SetupLeaf, (props: { setup: Setup }) => ReactNode>> = {
  basics: BasicsPage,
  scoring: ScoringPage,
  fields: FieldsPage,
  review: FlowPage,
  basis: BasisPage,
  versions: VersionsPage,
}

/** the fields of a question that is scored by one amount are one list, which leaves half of the page */
const sparse = ({ question: { draft } }: Setup, leaf: SetupLeaf) =>
  leaf === 'fields' && draft.scoring.method === 'fixed'

export function SetupFrame({ setup, leaf }: { setup: Setup; leaf: SetupLeaf }) {
  const { question, work, placement, readOnly, to } = setup
  const { draft } = question
  const reviewed = draft.mode === 'review'
  const shows = leaf !== 'versions' && (leaf !== 'review' || reviewed)
  const beside = leaf === 'review' ? 'close' : 'near'
  const desk = useBeside(setup.preview, leaf, shows && (leaf === 'review' || sparse(setup, leaf)))
  const laid = shows && desk.open !== false
  // brought and put away, it goes with what is in it
  const lasting = useLingering(laid ? true : null)
  const Page = PAGE[leaf]
  return (
    <WorkFrame
      testId="setup"
      status={question.status ?? 'new'}
      labels={{ rail: m.setup_rail(), resize: m.setup_resize() }}
      rail={<SetupRail setup={setup} leaf={leaf} />}
      beside={beside}
      side={
        laid &&
        lasting !== null && (
          <PreviewSheet
            given={{
              question,
              under: setup.composing,
              materialRange: work.batch.materialRange,
              placement,
              onGo: (problem) => to(partOf(problem)),
            }}
            desk={desk}
            roomy={desk.open === undefined}
          />
        )
      }
    >
      <div data-testid="setup-page" data-leaf={leaf} {...stylex.props(styles.page)}>
        <SetupHead
          setup={{ ...setup, preview: desk }}
          leaf={leaf}
          beside={shows ? beside : null}
          note={
            leaf === 'review' && reviewed && !draft.participant && draft.administrative
              ? m.setup_officeDirect()
              : undefined
          }
          tools={leaf === 'review' && reviewed && !readOnly ? <FlowTools setup={setup} /> : null}
        />
        <fieldset disabled={readOnly && leaf !== 'versions'} {...stylex.props(styles.held)}>
          <Page setup={{ ...setup, preview: desk }} />
        </fieldset>
      </div>
    </WorkFrame>
  )
}
