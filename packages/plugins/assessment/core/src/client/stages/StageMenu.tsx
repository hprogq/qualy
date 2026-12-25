import { EllipsisIcon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { useTemplateChoices } from '../phase/template-choices.tsx'
import { swapped } from './arranging.ts'
import type { Ask } from './asks.ts'
import type { Stages } from './use-stages.ts'
import * as m from '#messages'

/** what may be done with one stage besides what stands on its page */
export function StageMenu({
  work,
  index,
  onAsk,
}: {
  work: Stages
  index: number
  onAsk: (ask: Ask) => void
}) {
  const { stages, put, arrange, arranged, zone } = work
  const templates = useTemplateChoices('phase')
  const stage = stages[index]!
  const [before, after] = [stages[index - 1], stages[index + 1]]
  if (!work.may || stage.standing === 'over') return null
  /** two of the same standing change places: with a time, or both without one */
  const trades = (other: typeof stage | undefined) =>
    other?.standing === stage.standing && stage.standing !== 'now'
  const move = (first: number, up: boolean) => {
    if (stage.standing === 'later') onAsk({ kind: 'swap', index: first, up })
    // without a time there is nothing to look at first
    else
      arrange.mutate({
        next: swapped(stages, first, zone),
        from: arranged,
        done: m.stages_ordered(),
      })
  }
  const may = stage.standing === 'later' || stage.standing === 'undated'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label={commonMessages.action_more()}>
          <EllipsisIcon aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {templates.items.length > 0 && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{m.stages_fromTemplate()}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {templates.items.map((template) => (
                <DropdownMenuItem
                  key={template.id}
                  onSelect={() =>
                    put(stage.id, { opens: template.phases[0]?.permissionProfile ?? [] })
                  }
                >
                  {template.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {trades(before) && (
          <DropdownMenuItem onSelect={() => move(index - 1, true)}>
            {m.stages_up()}
          </DropdownMenuItem>
        )}
        {trades(after) && (
          <DropdownMenuItem onSelect={() => move(index, false)}>{m.stages_down()}</DropdownMenuItem>
        )}
        {may && <DropdownMenuSeparator />}
        {stage.standing === 'later' && (
          <DropdownMenuItem onSelect={() => onAsk({ kind: 'undate', index })}>
            {m.stages_undate()}
          </DropdownMenuItem>
        )}
        {may && (
          <DropdownMenuItem onSelect={() => onAsk({ kind: 'drop', index })}>
            {m.stages_drop()}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
