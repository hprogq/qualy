import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Ring } from '@qualy/ui/ring'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '../batch/when.ts'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { spanWord } from '../claims/words.ts'
import type { Task } from './tasks.ts'
import { type AskAgain, Unreadable } from './Unreadable.tsx'
import * as m from '#messages'

// What waits on the reader, a line each with its key: the five nearest their
// end, and the others at a press.

const FEW = 5
const DAY = 86_400_000

const styles = stylex.create({
  part: {
    paddingBlockStart: { default: 18, [breakpoints.phone]: 14 },
    paddingBlockEnd: { default: 22, [breakpoints.phone]: 12 },
    paddingInline: { default: 36, [breakpoints.phone]: layout.pageGutter },
    borderBlockWidth: 1,
    borderBlockStyle: 'solid',
    borderBlockColor: tokens.border,
    backgroundColor: tokens.background,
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
  row: {
    boxSizing: 'border-box',
    display: 'flex',
    minHeight: 66,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 16,
    rowGap: { default: 8, [breakpoints.phone]: 10 },
    marginInline: -12,
    paddingBlock: { default: 10, [breakpoints.phone]: 11 },
    paddingInline: 12,
    borderRadius: 10,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  open: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 300, [breakpoints.phone]: '100%' },
    alignItems: 'flex-start',
    gap: { default: 14, [breakpoints.phone]: 12 },
    // a line of its own under a thumb is taller than its words
    marginBlock: { default: 0, [breakpoints.phone]: -10 },
    paddingBlock: { default: 0, [breakpoints.phone]: 10 },
    paddingInline: 0,
    borderRadius: tokens.radiusSm,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  words: { minWidth: 0 },
  names: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10 },
  name: {
    minWidth: 0,
    fontSize: { default: 15, [breakpoints.phone]: 16 },
    lineHeight: '23px',
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  where: { fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  note: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
    overflow: 'hidden',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
  },
  left: {
    flexShrink: 0,
    width: { default: 150, [breakpoints.phone]: 'auto' },
    marginInlineStart: { default: 0, [breakpoints.phone]: 36 },
    textAlign: { default: 'end', [breakpoints.phone]: 'start' },
    fontVariantNumeric: 'tabular-nums',
  },
  leftTop: { display: 'block', fontSize: 14, lineHeight: '21px', fontWeight: 500 },
  soon: { fontWeight: 600, color: tokens.warningForeground },
  leftBy: { display: 'block', fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  keys: {
    display: 'flex',
    flexShrink: 0,
    width: { default: 180, [breakpoints.phone]: 'auto' },
    marginInlineStart: 'auto',
    justifyContent: 'flex-end',
    gap: 4,
  },
  key: { height: { default: 36, [breakpoints.phone]: 44 }, minWidth: 92 },
  drop: {
    height: { default: 36, [breakpoints.phone]: 44 },
    color: tokens.surfaceMutedForeground,
  },
  rest: { marginBlockStart: 6, marginInlineStart: 26, color: tokens.surfaceMutedForeground },
  clear: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 16,
    paddingBlockStart: 16,
    paddingBlockEnd: 12,
  },
  clearMark: {
    display: 'grid',
    width: 44,
    height: 44,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 22,
    color: marks.settled,
    backgroundColor: `color-mix(in oklab, ${tokens.success} 14%, transparent)`,
  },
  clearGlyph: { width: 22, height: 22 },
  clearWords: { minWidth: 200, flexGrow: 1, flexBasis: '0%' },
  clearTitle: { fontWeight: 600, lineHeight: '22px' },
  clearSays: { lineHeight: '22px', color: tokens.surfaceMutedForeground, textWrap: 'pretty' },
  bones: { display: 'flex', flexDirection: 'column', gap: 26, paddingBlock: 18 },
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
  onNear,
  before,
}: {
  tasks: readonly Task[]
  now: number
  pending: boolean
  busy: boolean
  /** what is said when nothing waits, and what may be begun then */
  clear: { readonly says: string | null; readonly act: ReactNode }
  /** some of it could not be read: the list is not all there is */
  failed: AskAgain | null
  onOpen: (task: Task) => void
  onAct: (task: Task) => void
  onDrop: (task: Task) => void
  /** the row the pointer or the keyboard is at, for the axis to show which day is its */
  onNear: (task: Task | null) => void
  /** what other parts of the product have to tell first */
  before?: ReactNode
}) {
  const when = useWhen()
  const [whole, setWhole] = useState(false)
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
        {tasks.length > 0 && <span {...stylex.props(styles.many)}>{tasks.length}</span>}
      </div>
      {before}
      {pending ? (
        <div {...stylex.props(styles.bones)}>
          <Skeleton height={18} width="52%" />
          <Skeleton height={18} width="38%" />
        </div>
      ) : (
        <>
          {shown.map((task) => {
            const left = task.dueAt === null ? null : task.dueAt - now
            return (
              <div
                key={task.key}
                data-task={task.key}
                data-kind={task.kind}
                data-count={task.count}
                {...(task.items === undefined ? {} : { 'data-items': task.items.join(' ') })}
                onMouseEnter={() => onNear(task)}
                onMouseLeave={() => onNear(null)}
                onFocus={() => onNear(task)}
                onBlur={() => onNear(null)}
                {...stylex.props(styles.row)}
              >
                <button type="button" onClick={() => onOpen(task)} {...stylex.props(styles.open)}>
                  <TaskMark task={task} />
                  <span {...stylex.props(styles.words)}>
                    <span {...stylex.props(styles.names)}>
                      <span {...stylex.props(styles.name)}>{task.title}</span>
                      {task.where !== task.title && (
                        <span {...stylex.props(styles.where)}>{task.where}</span>
                      )}
                    </span>
                    {task.note !== null && task.note !== '' && (
                      <span {...stylex.props(styles.note)}>{task.note}</span>
                    )}
                  </span>
                </button>
                <span {...stylex.props(styles.left)}>
                  {left !== null && task.dueAt !== null && (
                    <>
                      <span {...stylex.props(styles.leftTop, left < DAY && styles.soon)}>
                        {m.claims_timeLeft({ left: spanWord(left) })}
                      </span>
                      <span {...stylex.props(styles.leftBy)}>
                        {m.deadline_at({ at: when.until(task.dueAt) })}
                      </span>
                    </>
                  )}
                </span>
                <span {...stylex.props(styles.keys)}>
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
                  <Button
                    variant={task.dueAt !== null && task.kind !== 'draft' ? 'default' : 'outline'}
                    disabled={busy}
                    onClick={() => onAct(task)}
                    className={stylex.props(styles.key).className}
                  >
                    {task.act}
                  </Button>
                </span>
              </div>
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
          {tasks.length === 0 && failed === null && (
            <div data-testid="desk-clear" {...stylex.props(styles.clear)}>
              <span {...stylex.props(styles.clearMark)}>
                <CheckIcon aria-hidden {...stylex.props(styles.clearGlyph)} />
              </span>
              <div {...stylex.props(styles.clearWords)}>
                <div {...stylex.props(styles.clearTitle)}>{m.desk_clear()}</div>
                {clear.says !== null && <div {...stylex.props(styles.clearSays)}>{clear.says}</div>}
              </div>
              {clear.act}
            </div>
          )}
        </>
      )}
    </section>
  )
}
