import { type ReactNode, useCallback, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Ring } from '@qualy/ui/ring'
import { Arrives, OutlineRows } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useArrival } from '@qualy/ui/use-arrival'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { Quiet } from './Quiet.tsx'
import { TaskKey, TaskRow, TaskTelling } from './TaskRow.tsx'
import type { Task } from './tasks.ts'
import { type AskAgain, Unreadable } from './Unreadable.tsx'
import * as m from '#messages'

// What waits on the reader, a line each with its key: the five nearest their
// end, and the others at a press.

const FEW = 5

const styles = stylex.create({
  part: {
    // whether any part of the product has something to do here
    '--told-nothing': { default: 'flex', ':has([data-task])': 'none' },
    minWidth: 0,
    paddingInline: { default: 0, [breakpoints.phone]: layout.pageGutter },
  },
  head: { display: 'flex', minHeight: 30, alignItems: 'center', gap: 9 },
  title: {
    margin: 0,
    fontSize: { default: 16, [breakpoints.phone]: 17 },
    lineHeight: '24px',
    fontWeight: 600,
  },
  many: {
    minWidth: 22,
    boxSizing: 'border-box',
    paddingInline: 7,
    borderRadius: 11,
    fontSize: 12.5,
    lineHeight: '21px',
    fontWeight: 600,
    textAlign: 'center',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.foreground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 22%, transparent)`,
  },
  drop: {
    height: { default: 36, [breakpoints.phone]: 44 },
    color: tokens.surfaceMutedForeground,
  },
  rest: { marginBlockStart: 6, marginInlineStart: 26, color: tokens.surfaceMutedForeground },
  // with a row of another part of the product in the list there is something to do
  clear: {
    // one of the two it is set to: the type of a box's styles knows no variable here
    display: 'var(--told-nothing)' as 'flex',
  },
})

/** a mark for what is not a claim: a pile to get through, an answer that came, something to mend */
function TaskMark({ task }: { task: Task }): ReactNode {
  if (task.kind === 'asked' || task.kind === 'returned')
    return <ClaimRing state="todo" course={null} size={24} />
  if (task.kind === 'draft') return <ClaimRing state="draft" course={null} size={24} />
  return <Ring size={24} pieces={['due']} mark={task.kind === 'answered' ? 'check' : 'due'} />
}

export function TaskList({
  tasks,
  now,
  pending,
  busy,
  clear,
  failed,
  onOpen,
  onAct,
  onDrop,
  before,
}: {
  tasks: readonly Task[]
  now: number
  pending: boolean
  busy: boolean
  /** what is said when nothing waits */
  clear: { readonly says: string | null }
  /** some of it could not be read: the list is not all there is */
  failed: AskAgain | null
  onOpen: (task: Task) => void
  onAct: (task: Task) => void
  onDrop: (task: Task) => void
  /** what other parts of the product have to tell first */
  before?: ReactNode
}) {
  const [whole, setWhole] = useState(false)
  const arrival = useArrival()
  const [told, setTold] = useState(0)
  const tell = useCallback((by: 1 | -1) => setTold((was) => was + by), [])
  const count = tasks.length + told
  const many = tasks.length > FEW + 1
  const shown = many && !whole ? tasks.slice(0, FEW) : tasks
  return (
    <section
      aria-label={m.desk_todo()}
      data-testid="desk-tasks"
      data-count={tasks.length}
      {...stylex.props(styles.part)}
    >
      <div {...stylex.props(styles.head)}>
        <h2 {...stylex.props(styles.title)}>{m.desk_todo()}</h2>
        {count > 0 && <span {...stylex.props(styles.many)}>{count}</span>}
      </div>
      {before !== undefined && (
        <div>
          <TaskTelling value={tell}>{before}</TaskTelling>
        </div>
      )}
      {pending ? (
        <OutlineRows flush rows={2} height={62} lead="ring" />
      ) : (
        <Arrives>
          {shown.map((task) => {
            return (
              <TaskRow
                key={task.key}
                task={task.key}
                data-kind={task.kind}
                data-count={task.count}
                {...(task.items === undefined ? {} : { 'data-items': task.items.join(' ') })}
                mark={<TaskMark task={task} />}
                title={task.title}
                where={task.where}
                note={task.note}
                dueAt={task.dueAt}
                now={now}
                onOpen={() => onOpen(task)}
                keys={
                  <>
                    {task.droppable && (
                      <Button
                        variant="ghost"
                        disabled={busy}
                        onClick={() => onDrop(task)}
                        className={stylex.props(styles.drop).className}
                      >
                        {m.claims_drop()}
                      </Button>
                    )}
                    <TaskKey
                      strong={task.dueAt !== null && task.kind !== 'draft'}
                      disabled={busy}
                      onPress={() => onAct(task)}
                    >
                      {task.act}
                    </TaskKey>
                  </>
                }
              />
            )
          })}
          {many && (
            <Button
              variant="ghost"
              onClick={() => setWhole(!whole)}
              className={stylex.props(styles.rest).className}
            >
              {whole ? m.claims_less() : m.desk_showAll({ count: tasks.length })}
            </Button>
          )}
          {failed !== null && <Unreadable says={m.overview_adminFailed()} again={failed} />}
        </Arrives>
      )}
      {/* beside what stands before it, which takes it away again */}
      {!pending && tasks.length === 0 && failed === null && (
        <Quiet
          data-testid="desk-clear"
          kind="done"
          title={m.desk_clear()}
          says={clear.says}
          xstyle={[styles.clear, arrival]}
        />
      )}
    </section>
  )
}
