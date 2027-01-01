import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { usePageNavigate } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { Ring } from '@qualy/ui/ring'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { BatchDto } from '../phase/model.ts'
import { TaskRow } from './TaskRow.tsx'
import * as m from '#messages'

// What a round is made of before it begins, for whoever runs it: who is in it,
// when what happens, and what is asked - which of them are there, and the page
// that makes each. It stands where the list of what waits is going to be, and
// goes away with the round's beginning.

const styles = stylex.create({
  part: {
    paddingBlockStart: { default: 8, [breakpoints.phone]: 14 },
    paddingBlockEnd: { default: 22, [breakpoints.phone]: 12 },
    paddingInline: { default: 36, [breakpoints.phone]: layout.pageGutter },
    borderBlockWidth: 1,
    borderBlockStyle: 'solid',
    borderBlockColor: tokens.border,
    backgroundColor: tokens.background,
  },
  head: { display: 'flex', minHeight: 30, alignItems: 'baseline', gap: 12 },
  title: {
    margin: 0,
    fontSize: { default: 16, [breakpoints.phone]: 17 },
    lineHeight: '24px',
    fontWeight: 600,
  },
  many: {
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  key: { height: { default: 36, [breakpoints.phone]: 44 }, minWidth: 92 },
})

type SetupPage =
  | 'assessment/batch-results'
  | 'assessment/batch-phases'
  | 'assessment/batch-items'
  | 'assessment/batch-settings'

interface Part {
  readonly key: string
  readonly page: SetupPage
  readonly search?: Record<string, string>
  readonly title: string
  readonly note: string
  readonly done: boolean
  readonly act: string
}

export function SetupList({
  batch,
  stages,
  items,
}: {
  batch: BatchDto
  /** how many stages and questions it has; undefined while they are read */
  stages: number | undefined
  items: number | undefined
}): ReactNode {
  const navigate = usePageNavigate()
  const people = batch.participantCount
  const parts: readonly Part[] = [
    {
      key: 'people',
      page: 'assessment/batch-results',
      title: m.people_title(),
      note: people === 0 ? m.setup_noPeople() : m.setup_people({ count: people }),
      done: people > 0,
      act: people === 0 ? m.items_add() : m.batch_view(),
    },
    {
      key: 'stages',
      page: 'assessment/batch-phases',
      title: m.navigation_phases(),
      note:
        stages === undefined
          ? ''
          : stages === 0
            ? m.setup_noStages()
            : m.stages_count({ count: stages }),
      done: (stages ?? 0) > 0,
      act: stages === 0 ? m.items_add() : m.batch_view(),
    },
    {
      key: 'items',
      page: 'assessment/batch-items',
      title: m.items_tab(),
      note:
        items === undefined
          ? ''
          : items === 0
            ? m.setup_noItems()
            : m.setup_items({ count: items }),
      done: (items ?? 0) > 0,
      act: items === 0 ? m.items_add() : m.batch_view(),
    },
  ]
  const done = parts.filter((part) => part.done).length
  const ready = done === parts.length
  const go = (part: Pick<Part, 'page' | 'search'>) =>
    navigate(part.page, {
      params: { batchId: batch.id },
      ...(part.search === undefined ? {} : { search: part.search }),
    })
  // a batch starts by its first stage having a time
  const begin = { page: 'assessment/batch-phases' } as const
  return (
    <section
      aria-label={m.setup_title()}
      data-testid="desk-setup"
      data-done={done}
      {...stylex.props(styles.part)}
    >
      <div {...stylex.props(styles.head)}>
        <h2 {...stylex.props(styles.title)}>{m.setup_title()}</h2>
        <span {...stylex.props(styles.many)}>{m.setup_done({ done, of: parts.length })}</span>
      </div>
      {parts.map((part) => (
        <TaskRow
          key={part.key}
          task={part.key}
          data-done={String(part.done)}
          mark={
            part.done ? (
              <Ring size={24} pieces={['settled']} mark="check" />
            ) : (
              <Ring size={24} pieces={[]} faint />
            )
          }
          title={part.title}
          where=""
          note={part.note}
          dueAt={null}
          now={0}
          onOpen={() => go(part)}
          keys={
            <Button
              variant="outline"
              aria-label={m.setup_actOn({ act: part.act, name: part.title })}
              onClick={() => go(part)}
              className={stylex.props(styles.key).className}
            >
              {part.act}
            </Button>
          }
        />
      ))}
      <TaskRow
        task="begin"
        data-done="false"
        mark={<Ring size={24} pieces={[]} faint />}
        title={m.setup_begin()}
        where=""
        note={(ready ? m.setup_beginReady : m.setup_beginLater)()}
        dueAt={null}
        now={0}
        onOpen={() => go(begin)}
        keys={
          <Button
            variant={ready ? 'default' : 'outline'}
            onClick={() => go(begin)}
            className={stylex.props(styles.key).className}
          >
            {m.setup_toBegin()}
          </Button>
        }
      />
    </section>
  )
}
