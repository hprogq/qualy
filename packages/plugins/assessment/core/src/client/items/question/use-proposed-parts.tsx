import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Folded } from '@qualy/ui/folded'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import type { ProposedQuestion } from '../../../surfaces.ts'
import type { ItemOptions } from '../options.ts'
import type { Ask } from '../paper/asks.ts'
import type { PaperWork } from '../paper/use-paper.ts'
import type { SetupPanel } from '../place.ts'
import { FieldsPart } from './FieldsPart.tsx'
import { useProposedReading } from './proposed.ts'
import { ScoringPart } from './ScoringPart.tsx'
import { useStaffing } from './use-staffing.ts'
import { WayPart } from './WayPart.tsx'

const styles = stylex.create({
  says: { marginBlockEnd: 30, color: tokens.surfaceMutedForeground },
  words: { fontSize: 14, lineHeight: '25px' },
})

/** the parts of a question that is only proposed, apart from where each of them stands */
export const useProposedParts = ({
  work,
  ask,
  proposed,
  options,
  onEdit,
}: {
  work: PaperWork
  ask: Ask
  proposed: ProposedQuestion
  options: ItemOptions
  /** opens the page this part is set on */
  onEdit: ((panel: SetupPanel) => void) | undefined
}): { readonly main: ReactNode; readonly way: ReactNode } => {
  const { batchId, groups } = work
  const reading = useProposedReading({ batchId, proposed, groups, options })
  const staffing = useStaffing(work, null, reading.draft)
  const edit = (panel: SetupPanel) => (onEdit === undefined ? undefined : () => onEdit(panel))
  const says = reading.draft.description.trim()
  return {
    main: (
      <>
        {says !== '' && (
          <div {...stylex.props(styles.says)}>
            <Folded
              keyed
              text={says}
              lines={3}
              room={38}
              words={{ more: commonMessages.action_unfold(), less: commonMessages.action_fold() }}
              xstyle={styles.words}
            />
          </div>
        )}
        <ScoringPart reading={reading} onEdit={edit('scoring')} onLater={undefined} />
        <FieldsPart reading={reading} onEdit={edit('fields')} />
      </>
    ),
    way: <WayPart {...{ reading, options, staffing, ask }} onEdit={edit('review')} />,
  }
}
