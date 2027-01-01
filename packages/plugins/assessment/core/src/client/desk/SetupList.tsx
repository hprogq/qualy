import { Fragment, type ReactNode, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CalendarRangeIcon } from 'lucide-react'
import { usePageNavigate } from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { entrance } from '@qualy/ui/entrance'
import { Ring } from '@qualy/ui/ring'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { BatchDto } from '../phase/model.ts'
import { openTimes } from '../times/open.ts'
import { AtWidth } from '@qualy/ui/at-width'
import { DeskNote, type DrawnNote, NoteKey } from './DeskNote.tsx'
import { TaskRow } from './TaskRow.tsx'
import { useAtFront } from './use-at-front.ts'
import * as m from '#messages'

// The front page of a round before it begins, for whoever runs it: who is in
// it, when what happens, and what is asked - which of them are there, and the
// page that makes each. A ring at the head says how many of them are, as it
// says what is left of a stage once the round runs; the first that is missing
// has the one strong key. All of it goes away with the round's beginning.

const styles = stylex.create({
  head: {
    display: 'flex',
    alignItems: 'center',
    gap: { default: 36, [breakpoints.phone]: 20 },
    paddingInline: { default: 0, [breakpoints.phone]: layout.pageGutter },
    paddingBlock: { default: '8px 30px', [breakpoints.phone]: '18px 22px' },
  },
  words: { minWidth: 0, flexGrow: 1 },
  name: {
    margin: 0,
    fontSize: { default: 30, [breakpoints.phone]: 25 },
    lineHeight: { default: '40px', [breakpoints.phone]: '34px' },
    fontWeight: 600,
    letterSpacing: '-0.025em',
  },
  says: {
    margin: 0,
    marginBlockStart: 4,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  others: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
    marginBlockStart: { default: 18, ':empty': 0 },
  },
  other: { height: { default: 36, [breakpoints.phone]: 44 } },
  ring: {
    width: { default: 124, [breakpoints.phone]: 84 },
    height: { default: 124, [breakpoints.phone]: 84 },
  },
  list: { paddingInline: { default: 0, [breakpoints.phone]: layout.pageGutter } },
  // a line between two of them, and none that a pressed row would run into
  line: {
    height: 1,
    marginBlock: 6,
    borderWidth: 0,
    backgroundColor: tokens.divider,
  },
  // there is room for all of it under the list, as there is beside a round that runs
  note: {
    marginBlockStart: 6,
    paddingBlockStart: 22,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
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
  drafts,
  note,
  comes,
}: {
  batch: BatchDto
  /** how many stages and questions it has; undefined while they are read */
  stages: number | undefined
  items: number | undefined
  /** and how many questions nobody has published yet */
  drafts: number
  note: { readonly text: string; readonly drawn: DrawnNote['drawn'] | undefined } | null
  /** the page is come to, and its parts rise one after another */
  comes: boolean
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
            ? drafts > 0
              ? m.setup_draftItems({ count: drafts })
              : m.setup_noItems()
            : m.setup_items({ count: items }),
      done: (items ?? 0) > 0,
      act: (items ?? 0) > 0 ? m.batch_view() : drafts > 0 ? m.setup_toPublish() : m.items_add(),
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
  const line = useRef<HTMLHeadingElement>(null)
  useAtFront(line)
  // the one that is to be done now has the strong key
  const next = parts.find((part) => !part.done)?.key
  const known = stages !== undefined && items !== undefined
  const rises = (turn: number) => comes && entrance.rises(turn, '70ms')
  return (
    <section aria-label={m.setup_title()} data-testid="desk-setup" data-done={done}>
      <header {...stylex.props(styles.head, rises(0))}>
        <div {...stylex.props(styles.words)}>
          <h1 ref={line} {...stylex.props(styles.name)}>
            {m.desk_notBegun()}
          </h1>
          <p {...stylex.props(styles.says)}>
            {!known
              ? '\u00a0'
              : ready
                ? m.setup_beginReady()
                : m.setup_left({ left: parts.length - done })}
          </p>
          <div {...stylex.props(styles.others)}>
            {(stages ?? 0) > 0 && (
              <Button
                variant="outline"
                onClick={() => openTimes()}
                className={stylex.props(styles.other).className}
              >
                <CalendarRangeIcon aria-hidden />
                {m.times_title()}
              </Button>
            )}
            {note !== null && (
              <AtWidth below={768}>
                <NoteKey text={note.text} drawn={note.drawn} xstyle={styles.other} />
              </AtWidth>
            )}
          </div>
        </div>
        <Ring
          size={124}
          pieces={parts.map((part) => (part.done ? 'ink' : 'ahead'))}
          words={known ? `${String(done)}/${String(parts.length)}` : undefined}
          label={m.setup_done({ done, of: parts.length })}
          xstyle={styles.ring}
        />
      </header>
      <div {...stylex.props(styles.list, rises(1))}>
        {parts.map((part) => (
          <Fragment key={part.key}>
            <hr {...stylex.props(styles.line)} />
            <TaskRow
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
                  variant={known && part.key === next ? 'default' : 'outline'}
                  aria-label={m.setup_actOn({ act: part.act, name: part.title })}
                  onClick={() => go(part)}
                  className={stylex.props(styles.key).className}
                >
                  {part.act}
                </Button>
              }
            />
          </Fragment>
        ))}
        <hr {...stylex.props(styles.line)} />
        <TaskRow
          task="begin"
          data-done="false"
          mark={<Ring size={24} pieces={[]} faint />}
          title={m.setup_begin()}
          where=""
          note={(ready ? m.setup_beginBy : m.setup_beginLater)()}
          dueAt={null}
          now={0}
          onOpen={() => go(begin)}
          keys={
            ready && (
              <Button onClick={() => go(begin)} className={stylex.props(styles.key).className}>
                {m.setup_toBegin()}
              </Button>
            )
          }
        />
      </div>
      {note !== null && (
        <AtWidth from={768}>
          <div {...stylex.props(styles.note, rises(2))}>
            <DeskNote text={note.text} drawn={note.drawn} />
          </div>
        </AtWidth>
      )}
    </section>
  )
}
