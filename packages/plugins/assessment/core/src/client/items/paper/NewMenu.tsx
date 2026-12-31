import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, FilePlusIcon, FolderPlusIcon, PlusIcon } from 'lucide-react'
import { AiMark } from '@qualy/ui/ai-mark'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { FolioKey, useInLevel } from '@qualy/ui/folio'
import { UiSlot } from '@qualy/web-runtime'
import { questionMakingSlot } from '../../../surfaces.ts'
import { newQuestion } from '../question-keys.ts'
import type { PaperGo } from '../use-place.ts'
import type { Ask } from './asks.ts'
import type { PaperWork } from './use-paper.ts'
import * as m from '#messages'

// What may be made here: a question, a group, or both in whichever way another
// plugin brings. In a group they are made in that.

const styles = stylex.create({
  more: { width: 14, height: 14, marginInlineStart: 1, marginInlineEnd: -3 },
  glyph: { width: 15, height: 15 },
})

export function NewMenu({
  work,
  go,
  ask,
  into,
}: {
  work: PaperWork
  go: PaperGo
  ask: Ask
  /** the group it is made in; the paper itself where it is not said */
  into?: string
}) {
  const level = useInLevel()
  const root = work.tree.root
  if (work.closed || root === undefined) return null
  // where it counts is the first thing a new question asks, unless there is
  // nowhere else it could
  const start = into ?? (work.tree.kidsOf(root.id).length === 0 ? root.id : '')
  return (
    <DropdownMenu align="end">
      <DropdownMenuTrigger asChild>
        {level ? (
          <FolioKey icon={PlusIcon} label={m.items_structureNew()} />
        ) : (
          <Button>
            <PlusIcon aria-hidden />
            {m.items_structureNew()}
            <ChevronDownIcon aria-hidden {...stylex.props(styles.more)} />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={() => go.toSetup(newQuestion(), 'home', { into: start })}>
          <FilePlusIcon aria-hidden {...stylex.props(styles.glyph)} />
          {m.items_new()}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => ask({ kind: 'new-group', parentId: into ?? root.id })}>
          <FolderPlusIcon aria-hidden {...stylex.props(styles.glyph)} />
          {into === undefined ? m.items_groupNew() : m.paper_newInner()}
        </DropdownMenuItem>
        <UiSlot
          token={questionMakingSlot}
          context={{
            batch: { id: work.batchId, name: work.batch.name },
            draw: ({ action, run }) => (
              <DropdownMenuItem onSelect={run}>
                <AiMark size={15} />
                {action}
              </DropdownMenuItem>
            ),
          }}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
