import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Folded } from '@qualy/ui/folded'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import type { ItemDto } from '../../entry/model.ts'
import type { ItemOptions } from '../options.ts'
import type { Ask } from '../paper/asks.ts'
import type { PaperWork } from '../paper/use-paper.ts'
import type { SetupPanel } from '../place.ts'
import type { PaperGo } from '../use-place.ts'
import { AboutPart } from './AboutPart.tsx'
import { BasisPart } from './BasisPart.tsx'
import { FieldsPart } from './FieldsPart.tsx'
import { ScoringPart } from './ScoringPart.tsx'
import { useReading } from './use-reading.ts'
import { useStaffing } from './use-staffing.ts'
import { WayPart } from './WayPart.tsx'

const styles = stylex.create({
  says: { marginBlockEnd: 30, color: tokens.surfaceMutedForeground },
  words: { fontSize: 14, lineHeight: '25px' },
})

/** the parts of a question, apart from where each of them stands */
export const useQuestionParts = ({
  work,
  go,
  ask,
  item,
  options,
}: {
  work: PaperWork
  go: PaperGo
  ask: Ask
  item: ItemDto
  options: ItemOptions
}): { readonly main: ReactNode; readonly side: ReactNode } => {
  const { batchId, groups } = work
  const reading = useReading({ batchId, item, groups, options })
  const staffing = useStaffing(work, item, reading.draft)
  const { draft } = reading
  // what is stopped or over is read here and changed nowhere
  const fixed = work.closed || item.status === 'voided'
  const to = (panel: SetupPanel) => () => go.toSetup(item.id, panel)
  const edit = (panel: SetupPanel) => (fixed ? undefined : to(panel))
  const says = draft.description.trim()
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
        <ScoringPart
          reading={reading}
          onEdit={edit('scoring')}
          onLater={fixed ? undefined : to('scoring')}
        />
        <FieldsPart reading={reading} onEdit={edit('fields')} />
        <BasisPart reading={reading} onEdit={edit('basis')} />
      </>
    ),
    side: (
      <>
        <WayPart {...{ reading, options, staffing, ask }} onEdit={edit('review')} />
        <AboutPart item={item} standing={work.standing.get(item.id)} onVersions={to('versions')} />
      </>
    ),
  }
}
