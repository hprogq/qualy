import { useCallback, useId } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Textarea } from '@qualy/ui/textarea'
import { UiSlot } from '@qualy/web-runtime'

import { BASIS_MOST } from '../../../api/limits.ts'
import { type QuestionBasisRow, questionBasisSlot } from '../../../surfaces.ts'
import type { Draft } from './draft/shape.ts'
import { FormCard, FormPart, Setting } from './Rows.tsx'
import * as m from '#messages'

// What the question is judged by: the rule in its own words, read by whoever
// files and whoever reviews, and whatever another plugin keeps for judging by.
//
// The rule is saved with the question. What others keep stands beside it and
// takes effect as it is changed there: it belongs to the round, and no
// version of the question has it.

const styles = stylex.create({
  // as tall as what is written in it, from two lines up to a paragraph; a
  // browser that cannot size a box to its words gives it a scrollbar
  words: {
    fieldSizing: 'content',
    minHeight: 58,
    maxHeight: 280,
    paddingBlock: 7,
    lineHeight: 1.55,
    resize: 'vertical',
  },
})

export function BasisPart({
  batchId,
  item,
  draft,
  readOnly,
  onPatch,
}: {
  batchId: string
  /** the question as it is saved; null while it never was */
  item: { readonly id: string; readonly title: string } | null
  draft: Draft
  readOnly: boolean
  onPatch: (next: Partial<Draft>) => void
}) {
  const seat = useId()
  const row = useCallback(
    ({ label, children }: QuestionBasisRow) => <Setting label={label}>{children}</Setting>,
    [],
  )
  return (
    <FormPart title={m.items_tabBasis()} area="basis" block="basis" testId="item-basis">
      <FormCard>
        <Setting label={m.items_basis()} labelFor={`${seat}-basis`}>
          <Textarea
            id={`${seat}-basis`}
            className={stylex.props(styles.words).className}
            maxLength={BASIS_MOST}
            value={draft.basis}
            placeholder={m.items_basisHint()}
            onChange={(event) => onPatch({ basis: event.target.value })}
          />
        </Setting>
        <UiSlot token={questionBasisSlot} context={{ batchId, item, editable: !readOnly, row }} />
      </FormCard>
    </FormPart>
  )
}
