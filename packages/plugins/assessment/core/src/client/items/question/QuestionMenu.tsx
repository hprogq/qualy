import {
  CopyIcon,
  FolderInputIcon,
  type LucideIcon,
  PowerIcon,
  PowerOffIcon,
  SendIcon,
  Trash2Icon,
} from 'lucide-react'
import { MoreMenu } from '@qualy/ui/more-menu'
import * as commonMessages from '@qualy/web-i18n/messages'
import type { ItemDto } from '../../entry/model.ts'
import type { Ask } from '../paper/asks.ts'
import type { PaperEdits } from '../paper/use-edits.ts'
import type { PaperWork } from '../paper/use-paper.ts'
import { questionActs } from '../structure.ts'
import { itemKey } from '../question-keys.ts'
import * as m from '#messages'

interface Act {
  readonly name: string
  readonly icon: LucideIcon
  readonly onAct: () => void
  readonly danger?: boolean
}

/** what else may be done with a question: whatever applies as it stands now */
export function QuestionMenu({
  work,
  ask,
  edits,
  item,
  before = [],
}: {
  work: PaperWork
  ask: Ask
  edits: PaperEdits
  item: ItemDto
  /** the ways on that have no room beside the menu */
  before?: readonly (Act | false)[]
}) {
  const acts = questionActs(item.status, work.batch.status)
  const question = {
    key: itemKey(item.id),
    id: item.id,
    groupId: item.scoreGroupId,
    title: item.title,
    item,
    unsaved: work.compositions.unsaved.has(itemKey(item.id)),
  }
  return (
    <MoreMenu
      label={commonMessages.action_more()}
      testId="question-menu"
      groups={[
        [...before],
        [
          acts.publish && {
            name: m.items_publish(),
            icon: SendIcon,
            onAct: () => edits.publish(item.id),
          },
          acts.copy && {
            name: m.items_copy(),
            icon: CopyIcon,
            onAct: () => ask({ kind: 'copy', item }),
          },
          !work.closed &&
            item.status !== 'voided' && {
              name: m.paper_moveTo(),
              icon: FolderInputIcon,
              onAct: () => ask({ kind: 'move', item, to: null }),
            },
          acts.restore && {
            name: m.items_restore(),
            icon: PowerIcon,
            onAct: () => ask({ kind: 'resume', item }),
          },
        ],
        [
          acts.void && {
            name: m.items_void(),
            icon: PowerOffIcon,
            danger: true,
            onAct: () => ask({ kind: 'stop', item }),
          },
          acts.delete && {
            name: m.items_delete(),
            icon: Trash2Icon,
            danger: true,
            onAct: () => ask({ kind: 'remove', question }),
          },
        ],
      ]}
    />
  )
}
