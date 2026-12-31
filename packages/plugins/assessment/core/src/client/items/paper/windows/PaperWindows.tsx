import { useApi, useApiMutation } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import { assessmentApi } from '../../../api.ts'
import { UnreachableDialog } from '../../../roster/UnreachableDialog.tsx'
import type { TreeGroup } from '../../paper.ts'
import type { PaperGo } from '../../use-place.ts'
import type { PaperAsk } from '../asks.ts'
import { groupsRefused, groupSpec, type PaperEdits } from '../use-edits.ts'
import type { PaperWork } from '../use-paper.ts'
import { groupNameOf } from '../words.ts'
import { GroupWindow } from './GroupWindow.tsx'
import {
  CopyWindow,
  DropGroupWindow,
  MoveWindow,
  RemoveWindow,
  ResumeWindow,
  StopWindow,
} from './QuestionWindows.tsx'
import { StrandedWindow } from './StrandedWindow.tsx'
import { VacantWindow } from './VacantWindow.tsx'
import { WaitingWindow } from './WaitingWindow.tsx'

/** whichever window is asked for, with what it is about */
export function PaperWindows({
  open,
  ask,
  work,
  go,
  edits,
  onClose,
  onGroupGone,
}: {
  /** false while it goes away; it still says what it said */
  open: boolean
  ask: PaperAsk
  work: PaperWork
  go: PaperGo
  edits: PaperEdits
  onClose: () => void
  onGroupGone: (groupId: string) => void
}) {
  const api = useApi(assessmentApi)
  const drop = useApiMutation({
    mutationFn: (group: TreeGroup) =>
      api.assessment.replaceScoreGroups({
        params: { batchId: work.batchId },
        payload: {
          groups: work.groups.filter(({ id }) => id !== group.id).map(groupSpec),
          expectedVersion: work.version,
        },
      }),
    onSuccess: (_saved, group) => {
      onGroupGone(group.id)
      void work.refresh()
    },
    onError: (error) => toast.error(groupsRefused(error)),
  })
  const at = { open, work, onClose }
  switch (ask.kind) {
    case 'paper':
      return <GroupWindow {...at} group={ask.group} parentId={null} onMade={() => {}} />
    case 'group':
      return <GroupWindow {...at} group={ask.group} parentId={null} onMade={() => {}} />
    case 'new-group':
      return (
        <GroupWindow {...at} group={null} parentId={ask.parentId} onMade={(id) => go.toGroup(id)} />
      )
    case 'drop-group':
      return (
        <DropGroupWindow
          open={open}
          name={groupNameOf(ask.group.name)}
          onClose={onClose}
          onDrop={() => drop.mutate(ask.group)}
        />
      )
    case 'copy':
      return <CopyWindow {...at} item={ask.item} onMade={(id) => go.toQuestion(id)} />
    case 'move':
      return <MoveWindow {...at} edits={edits} item={ask.item} to={ask.to} />
    case 'stop':
      return <StopWindow {...at} item={ask.item} />
    case 'resume':
      return <ResumeWindow open={open} edits={edits} item={ask.item} onClose={onClose} />
    case 'remove':
      return <RemoveWindow {...at} edits={edits} question={ask.question} />
    case 'vacant':
      return <VacantWindow {...at} step={ask.step} />
    case 'stranded':
      return ask.of !== undefined ? (
        <StrandedWindow
          batchId={work.batchId}
          open={open}
          route={ask.route}
          title={ask.of.title}
          levels={ask.of.levels}
          onClose={onClose}
        />
      ) : (
        <UnreachableDialog batchId={work.batchId} open={open} route={ask.route} onClose={onClose} />
      )
    case 'waiting':
      return <WaitingWindow {...at} />
  }
}
