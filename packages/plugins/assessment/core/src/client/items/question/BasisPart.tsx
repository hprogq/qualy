import * as stylex from '@stylexjs/stylex'
import { Folded } from '@qualy/ui/folded'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot } from '@qualy/web-runtime'
import { questionBasisSlot } from '../../../surfaces.ts'
import type { Previewed } from '../preview/previewed.ts'
import { Part, Quiet } from './Part.tsx'
import * as m from '#messages'

// What claims to a question are judged by: the rule in its own words, and
// under it whatever another plugin keeps for judging by.

const styles = stylex.create({
  rule: {
    lineHeight: { default: '25px', [breakpoints.phone]: '27px' },
  },
})

export function BasisPart({
  reading: { batchId, item, draft, parts },
  onEdit,
}: {
  reading: Previewed
  onEdit?: (() => void) | undefined
}) {
  const rule = draft.basis.trim()
  const none = rule === '' ? <Quiet>{m.question_noBasis()}</Quiet> : null
  return (
    <Part name={m.question_basis()} onEdit={onEdit} data-testid="question-basis">
      {rule !== '' && (
        <Folded
          keyed
          text={rule}
          lines={4}
          room={38}
          words={{ more: commonMessages.action_unfold(), less: commonMessages.action_fold() }}
          xstyle={styles.rule}
        />
      )}
      <UiSlot
        token={questionBasisSlot}
        context={{
          batchId,
          item: item === null ? null : { id: item.id, title: item.title },
          parts,
          shown: { kind: 'summary', none },
        }}
        fallback={none}
      />
    </Part>
  )
}
