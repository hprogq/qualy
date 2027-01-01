import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useNow } from '../batch/use-now.ts'
import { spanWord } from '../claims/words.ts'
import { OPERATION_ORDER } from '../phase/operation-words.ts'
import { outcomeOf, type Placed, swapped, undatedFrom, without } from './arranging.ts'
import { Followers } from './Followers.tsx'
import { OutcomeTable } from './OutcomeTable.tsx'
import type { Stage } from './plan.ts'
import { useSeen } from './use-seen.ts'
import type { Stages } from './use-stages.ts'
import { actsSaid, useStageTimes } from './words.ts'
import * as m from '#messages'

// What takes effect at once and moves the whole round: entering the next
// stage, changing the order of what has not begun, taking a stage or its time
// away. Each says what comes of it before it is done.

const styles = stylex.create({
  lines: {
    margin: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  line: {
    display: 'grid',
    gridTemplateColumns: { default: '86px minmax(0, 1fr)', [breakpoints.phone]: 'minmax(0, 1fr)' },
    columnGap: 12,
    paddingBlock: 10,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    lineHeight: '22px',
  },
  name: { display: 'flex', alignItems: 'center', gap: 7, color: tokens.mutedForeground },
  value: { margin: 0, textWrap: 'var(--q-tidy-wrap)' },
  dot: { width: 8, height: 8, flexShrink: 0, borderRadius: 4 },
  shuts: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 36%, transparent)` },
  opens: { backgroundColor: tokens.success },
  stays: { backgroundColor: tokens.foreground },
  note: { margin: 0, lineHeight: '22px', color: tokens.surfaceMutedForeground },
  gone: { display: 'flex', minHeight: 38, alignItems: 'center' },
  was: {
    marginInlineStart: 'auto',
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
    fontVariantNumeric: 'tabular-nums',
  },
  choices: {
    margin: 0,
    padding: 0,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 10,
    overflow: 'hidden',
  },
  choice: {
    display: 'flex',
    minHeight: { default: 42, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 10,
    paddingInline: 14,
    cursor: 'pointer',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  second: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  radio: { width: 16, height: 16, margin: 0, accentColor: tokens.foreground },
  chosen: { fontWeight: 600 },
})

/** the window every one of them is asked in */
function Asked({
  open,
  title,
  about,
  act,
  back = commonMessages.action_cancel(),
  disabled = false,
  onAct,
  onClose,
  children,
}: {
  open: boolean
  title: string
  about: string | undefined
  act: string
  back?: string
  disabled?: boolean
  onAct: () => void
  onClose: () => void
  children: ReactNode
}) {
  return (
    <FormDialog
      open={open}
      size="medium"
      restfulFocus
      title={title}
      description={about}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {back}
          </Button>
          <Button disabled={disabled} onClick={onAct}>
            {act}
          </Button>
        </>
      }
    >
      {children}
    </FormDialog>
  )
}

interface Asking {
  readonly open: boolean
  readonly work: Stages
  readonly index: number
  readonly onClose: () => void
}

export function EnterDialog({ open, work, index, onClose }: Asking) {
  const { enter, said, forces } = work
  const { stages, shape } = useSeen(work)
  const [reason, setReason] = useState('')
  const { moment } = useStageTimes()
  const now = useNow()
  const stage = stages[index]!
  const current = stages[shape.now]
  // a stage with a time of its own is entered against it: by whom that is
  // given to, and with why
  const early = stage.at !== null
  const barred = early && !forces
  const both = OPERATION_ORDER.filter(
    (code) => stage.opens.includes(code) || current?.opens.includes(code) === true,
  )
  const has = (one: Stage | undefined, code: string) => one?.opens.includes(code) === true
  const lines = [
    {
      name: m.stages_shuts(),
      tone: 'shuts' as const,
      codes: both.filter((code) => has(current, code) && !has(stage, code)),
    },
    {
      name: m.stages_opens(),
      tone: 'opens' as const,
      codes: both.filter((code) => !has(current, code) && has(stage, code)),
    },
    {
      name: m.stages_stays(),
      tone: 'stays' as const,
      codes: both.filter((code) => has(current, code) && has(stage, code)),
    },
  ].filter(({ codes }) => codes.length > 0)
  return (
    <Asked
      open={open}
      title={m.stages_enterTitle({ name: stage.name })}
      about={
        early
          ? m.stages_enterEarly({
              at: moment(stage.at),
              by: spanWord(Math.max(0, stage.at - now)),
            })
          : current === undefined
            ? undefined
            : m.stages_enterEnds()
      }
      act={m.stages_enterKey({ name: stage.name })}
      disabled={enter.isPending || barred || (early && reason.trim() === '')}
      onAct={() =>
        enter.mutate(
          { id: stage.id, name: stage.name, reason: early ? reason.trim() : null },
          { onSuccess: onClose },
        )
      }
      onClose={onClose}
    >
      <dl {...stylex.props(styles.lines)}>
        {current !== undefined && (
          <div {...stylex.props(styles.line)}>
            <dt {...stylex.props(styles.name)}>{m.stages_enterOver()}</dt>
            <dd {...stylex.props(styles.value)}>{current.name}</dd>
          </div>
        )}
        {lines.map(({ name, tone, codes }) => (
          <div key={tone} data-line={tone} {...stylex.props(styles.line)}>
            <dt {...stylex.props(styles.name)}>
              <span aria-hidden {...stylex.props(styles.dot, styles[tone])} />
              {name}
            </dt>
            <dd {...stylex.props(styles.value)}>{actsSaid(codes)}</dd>
          </div>
        ))}
      </dl>
      {barred ? (
        <p role="alert" {...stylex.props(styles.note)}>
          {m.stages_enterBarred()}
        </p>
      ) : (
        early && (
          <Field label={m.stages_enterWhy()} required>
            {(id, control) => (
              <Textarea
                id={id}
                {...control}
                rows={2}
                maxLength={500}
                placeholder={m.stages_enterWhyHint()}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        )
      )}
      <p {...stylex.props(styles.note)}>{m.stages_enterForGood()}</p>
      <Feedback message={enter.error === null ? null : said(enter.error)} />
    </Asked>
  )
}

export function UndateDialog({ open, work, index, onClose }: Asking) {
  const { arrange, said, batch } = work
  const { stages, from } = useSeen(work)
  const { moment } = useStageTimes()
  const stage = stages[index]!
  const before = stages[index - 1]
  const gone = stages.slice(index).filter(({ at }) => at !== null)
  const next = undatedFrom(stages, index)
  return (
    <Asked
      open={open}
      title={
        gone.length === 1
          ? m.stages_undateOne({ name: stage.name })
          : m.stages_undateSome({ name: stage.name, count: gone.length - 1 })
      }
      about={undefined}
      act={m.stages_undate()}
      back={commonMessages.action_back()}
      disabled={arrange.isPending}
      onAct={() =>
        arrange.mutate({ next, from, done: m.stages_undateDone() }, { onSuccess: onClose })
      }
      onClose={onClose}
    >
      <div {...stylex.props(styles.lines)}>
        {gone.map(({ id, name, at }) => (
          <div key={id} {...stylex.props(styles.line, styles.gone)}>
            <span>{name}</span>
            <span {...stylex.props(styles.was)}>{moment(at!)}</span>
          </div>
        ))}
      </div>
      {before !== undefined && (
        <p {...stylex.props(styles.note)}>{m.stages_undateLeaves({ name: before.name })}</p>
      )}
      <Followers batchId={batch.id} stages={stages} next={next} />
      <Feedback message={arrange.error === null ? null : said(arrange.error)} />
    </Asked>
  )
}

export function SwapDialog({ open, work, index, up, onClose }: Asking & { readonly up: boolean }) {
  const { arrange, said, batch, zone } = work
  const { stages, from } = useSeen(work)
  const [first, second] = [stages[index]!, stages[index + 1]!]
  const next = swapped(stages, index, zone)
  return (
    <Asked
      open={open}
      title={m.stages_order()}
      about={
        up
          ? m.stages_orderBefore({ name: second.name, other: first.name })
          : m.stages_orderAfter({ name: first.name, other: second.name })
      }
      act={m.stages_order()}
      disabled={arrange.isPending}
      onAct={() => arrange.mutate({ next, from, done: m.stages_ordered() }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <OutcomeTable rows={outcomeOf(stages, next)} />
      <Followers batchId={batch.id} stages={stages} next={next} />
      <Feedback message={arrange.error === null ? null : said(arrange.error)} />
    </Asked>
  )
}

export function DropDialog({
  open,
  work,
  index,
  onClose,
  onGone,
}: Asking & { readonly onGone: () => void }) {
  const { arrange, said, batch, zone } = work
  const { stages, from } = useSeen(work)
  const { moment } = useStageTimes()
  const stage = stages[index]!
  const before = stages[index - 1]
  const long = stage.at === null || stage.until === null ? null : stage.until - stage.at
  const [closing, setClosing] = useState(true)
  const next: readonly Placed[] = without(stages, index, closing, zone)
  const dated = next.some(({ at }, here) => here >= index && at !== null)
  const choice = (value: boolean, words: string) => (
    <label {...stylex.props(styles.choice, !value && styles.second)}>
      <input
        type="radio"
        name="stages-closing"
        checked={closing === value}
        onChange={() => setClosing(value)}
        {...stylex.props(styles.radio)}
      />
      <span {...stylex.props(closing === value && styles.chosen)}>{words}</span>
    </label>
  )
  return (
    <Asked
      open={open}
      title={m.stages_dropTitle({ name: stage.name })}
      about={
        stage.at === null
          ? undefined
          : long === null
            ? m.stages_dropWas({ at: moment(stage.at) })
            : m.stages_dropWasLong({ at: moment(stage.at), long: spanWord(long) })
      }
      act={m.stages_drop()}
      disabled={arrange.isPending}
      onAct={() =>
        arrange.mutate(
          { next, from, done: m.stages_dropped({ name: stage.name }) },
          {
            onSuccess: () => {
              onClose()
              onGone()
            },
          },
        )
      }
      onClose={onClose}
    >
      {long !== null && before !== undefined && (
        <fieldset aria-label={m.stages_dropRest()} {...stylex.props(styles.choices)}>
          {choice(true, m.stages_dropCloses({ by: spanWord(long) }))}
          {choice(false, m.stages_dropStays({ name: before.name }))}
        </fieldset>
      )}
      {dated ? (
        <OutcomeTable rows={outcomeOf(stages, next)} />
      ) : (
        <p {...stylex.props(styles.note)}>{m.stages_dropPlain()}</p>
      )}
      <Followers batchId={batch.id} stages={stages} next={next} />
      <Feedback message={arrange.error === null ? null : said(arrange.error)} />
    </Asked>
  )
}
