import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { UiSlot } from '@qualy/web-runtime'
import { calculatorSummarySlot, questionBasisSlot } from '../../../surfaces.ts'
import { FIXED_REF } from '../../../scoring/configuration.ts'
import { trimAmount } from '../../entry/model.ts'
import { stagesOn } from '../editor/draft/writing.ts'
import { groupNameOf } from '../paper/words.ts'
import { tableIn } from '../table/scoring.ts'
import type { SetupLeaf } from './parts.ts'
import type { Setup } from './setup.ts'
import * as m from '#messages'

// What each page of a question says of it at present, on the line under the
// name of the page.

const styles = stylex.create({
  // the second thing is left out whole where the line has no room for it
  two: { display: 'flex', height: '1lh', flexWrap: 'wrap', overflow: 'hidden' },
  first: {
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
})

/** as many letters as the names of its steps may have before only the first is said */
const STEPS_MOST = 15

const basicsWords = ({ question: { draft } }: Setup): string => {
  const { mode, participant, administrative } = draft
  if (mode === 'automatic') return m.setup_saysAutomatic()
  if (participant && administrative) return m.setup_saysBoth()
  if (administrative) return m.setup_saysOffice()
  return mode === 'direct' ? m.setup_saysDirect() : m.setup_saysReviewed()
}

const fieldsWords = ({ question: { draft } }: Setup): string => {
  const { mode, scoring, fields } = draft
  if (mode === 'automatic') {
    return scoring.method === 'calculated' ? m.setup_saysConstants() : m.setup_saysNoFields()
  }
  const judged = scoring.method === 'calculated' ? Object.keys(scoring.recognitions).length : 0
  const filed = fields.length
  if (judged > 0 && mode === 'review') return m.setup_saysJudged({ judged, filed })
  return filed === 0 ? m.setup_saysNoFiled() : m.setup_saysFiled({ count: filed })
}

const reviewWords = ({ question: { draft } }: Setup): string => {
  if (draft.mode !== 'review') return m.setup_saysNoReview()
  const [normal, again] = [stagesOn(draft, 'normal'), stagesOn(draft, 'escalation')]
  if (!draft.participant) return m.setup_saysAgain({ count: again.length })
  const names = normal.map(({ label }) => label.trim()).filter((name) => name !== '')
  if (names.length === 0) return m.setup_saysSteps({ count: normal.length })
  const all = names.join(m.items_listSeparator())
  return all.length > STEPS_MOST && normal.length > 1
    ? m.setup_saysStepsFrom({ name: names[0]!, count: normal.length })
    : all
}

function ScoringSays({ setup: { work, question } }: { setup: Setup }) {
  const { draft, item, chosenCalculator } = question
  const group = work.tree.groupOf(draft.scoreGroupId)
  const table = tableIn(draft.scoring)
  const amount = trimAmount(draft.fixedValue.trim() === '' ? '0' : draft.fixedValue)
  const named = (title: string | undefined) => title?.trim() || m.items_conditionUnnamed()
  const rule =
    table !== null ? (
      table.axes.length > 1 ? (
        m.setup_saysByTwo({ one: named(table.axes[0]?.title), two: named(table.axes[1]?.title) })
      ) : (
        m.setup_saysByOne({ one: named(table.axes[0]?.title) })
      )
    ) : chosenCalculator.ref === FIXED_REF ? (
      (draft.mode === 'automatic' ? m.paper_eachPerson : m.paper_eachClaim)({ amount })
    ) : (
      <UiSlot
        token={calculatorSummarySlot}
        context={{
          batchId: work.batchId,
          itemId: item?.id ?? null,
          calculator: chosenCalculator,
          as: 'name',
        }}
      />
    )
  return (
    <span {...stylex.props(styles.two)}>
      <span {...stylex.props(styles.first)}>{rule}</span>
      {group !== undefined && (
        <span>
          {group.parentGroupId === null
            ? m.setup_saysIntoAll()
            : m.setup_saysInto({ group: groupNameOf(group.name) })}
        </span>
      )}
    </span>
  )
}

/** the version it is, and since when; or that it has been changed since */
export const useVersionWords = ({ question }: Pick<Setup, 'question'>): string => {
  const { day } = useWhen()
  const revision = question.item?.currentRevision ?? null
  if (revision === null) return m.items_versionNew()
  return question.dirty
    ? m.items_unsaved()
    : m.setup_saysVersion({
        no: revision.revisionNo,
        when: day(Date.parse(revision.createdAt)),
      })
}

export const useSays = (setup: Setup): Readonly<Record<SetupLeaf, ReactNode>> => {
  const versions = useVersionWords(setup)
  const { question, work } = setup
  const { item, draft, parts } = question
  const none = draft.basis.trim() === '' ? m.setup_saysNoBasis() : m.setup_saysBasis()
  return {
    basics: basicsWords(setup),
    scoring: <ScoringSays setup={setup} />,
    fields: fieldsWords(setup),
    review: reviewWords(setup),
    basis: (
      <UiSlot
        token={questionBasisSlot}
        context={{
          batchId: work.batchId,
          item: item === null ? null : { id: item.id, title: item.title },
          parts,
          shown: { kind: 'count', none },
        }}
        fallback={none}
      />
    ),
    versions,
  }
}
