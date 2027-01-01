import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { DayCalendar } from '@qualy/ui/day-calendar'
import { Input } from '@qualy/ui/input'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useNow } from '../batch/use-now.ts'
import { useBatchZoneUnavailable } from '../batch/zone.ts'
import { useZoneLabel } from '../batch/zone-label.ts'
import { outcomeOf, timed } from './arranging.ts'
import type { Ask } from './asks.ts'
import { Followers } from './Followers.tsx'
import { OutcomeTable, type StageTone } from './OutcomeTable.tsx'
import { useSeen } from './use-seen.ts'
import type { Stages } from './use-stages.ts'
import { DAY, HOUR, hourOf, MINUTE, momentOf, wallOf } from './wall.ts'
import { useStageTimes } from './words.ts'
import * as m from '#messages'

// When a stage is to begin, chosen on a calendar that shows what every day
// falls in, with everything that moves along with it told beside it.
//
// The end of a stage is where the next one begins. Asked as an end, midnight
// is said as people say a deadline: the 24:00 of the day before.

const styles = stylex.create({
  halves: {
    display: 'flex',
    flexWrap: { default: 'wrap', [breakpoints.phone]: 'nowrap' },
    columnGap: 32,
    rowGap: 22,
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
  },
  days: { width: { default: 266, [breakpoints.phone]: '100%' }, flexShrink: 0 },
  clock: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 6,
    marginBlockStart: 10,
  },
  hour: { display: 'flex', alignItems: 'center', gap: 12, fontWeight: 500 },
  hourInput: { width: 84, textAlign: 'center' },
  zone: {
    margin: 0,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  moves: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 400, [breakpoints.phone]: 'auto' },
  },
  later: { display: 'flex', alignItems: 'center', gap: 12, marginBlockEnd: 12 },
  laterWord: { flexShrink: 0, fontWeight: 500 },
  laterChoices: { minWidth: 0, flexGrow: 1 },
  along: {
    display: 'flex',
    minHeight: 32,
    alignItems: 'center',
    gap: 10,
    marginBlockEnd: 12,
    cursor: 'pointer',
  },
  wrong: {
    margin: 0,
    marginBlockStart: 12,
    color: tokens.warningForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
})

/** by how many days a time is put off with one press */
const LATER = [1, 2, 3, 7] as const

const dayText = (wall: number) => new Date(wall).toISOString().slice(0, 10)
const dayWall = (day: string) => Date.parse(`${day}T00:00:00Z`)

/** an hour as it was typed; a day may end at 24:00 */
const hourIn = (typed: string): number | null => {
  const parts = /^(\d{1,2})[:：](\d{2})$/.exec(typed.trim())
  if (parts === null) return null
  const [hour, minute] = [Number(parts[1]), Number(parts[2])]
  return (hour < 24 && minute < 60) || (hour === 24 && minute === 0)
    ? hour * HOUR + minute * 60_000
    : null
}

export function TimeDialog({
  open,
  work,
  ask,
  onClose,
}: {
  open: boolean
  work: Stages
  ask: Extract<Ask, { kind: 'time' }>
  onClose: () => void
}) {
  const { zone, arrange, said } = work
  const { stages, shape, from } = useSeen(work)
  const { index, ending, dragged } = ask
  const locale = useLocale()
  const now = useNow()
  const { moment } = useStageTimes()
  const zoneSaid = useZoneLabel(zone)
  // a wall this browser cannot read tells no moment, and guessing one would keep a wrong time
  const blind = useBatchZoneUnavailable()
  const stage = stages[index]!
  const before = stages[index - 1]
  const later = stages.slice(index + 1).filter(({ at }) => at !== null)
  const first = stage.at === null
  const old = stage.at === null ? null : wallOf(stage.at, zone)
  /** a wall reading as it is typed: midnight at an end is the end of the day before */
  const typedOf = (wall: number) =>
    ending && hourOf(wall) === '00:00'
      ? { day: dayText(wall - DAY), hour: '24:00' }
      : { day: dayText(wall), hour: hourOf(wall) }
  const [typed, type] = useState<{ readonly day: string | null; readonly hour: string }>(() =>
    dragged !== null
      ? typedOf(wallOf(dragged, zone))
      : old !== null
        ? typedOf(old)
        : { day: null, hour: '09:00' },
  )
  // where nothing is chosen yet the days that can be begin after the stage before
  const [month, turn] = useState(
    () => typed.day ?? dayText(wallOf(Math.max(now, before?.at ?? 0), zone)),
  )
  // dragged over the next one, it can only have been meant to push it along
  const [along, setAlong] = useState(
    dragged !== null && later[0]?.at != null && dragged >= later[0].at,
  )
  const hour = hourIn(typed.hour)
  // what is typed is said to the minute: an hour that reads as it did keeps the
  // seconds it had, so that a day later is a day later
  const sameHour = old !== null && hour === hourIn(typedOf(old).hour)
  const wall =
    typed.day === null || hour === null
      ? null
      : dayWall(typed.day) + hour + (sameHour ? old % MINUTE : 0)
  const same = sameHour && typedOf(old).day === typed.day
  const at = wall === null ? null : same ? stage.at! : momentOf(wall, zone)
  const next = later[0]
  const wrong =
    at === null
      ? typed.day === null
        ? null
        : m.stages_wrongTime()
      : at <= now
        ? m.stages_wrongPast()
        : before?.at != null && at <= before.at
          ? m.stages_wrongBefore({ name: before.name })
          : !along && next?.at != null && at >= next.at
            ? m.stages_wrongAfter({ name: next.name, at: moment(next.at) })
            : null
  const placed = at === null ? null : timed(stages, index, at, along, zone)
  const rows = [
    ...outcomeOf(stages, placed ?? stages).filter(({ index: here }) => here >= index - 1),
    // it stands there without a time as well, until it is given one
    ...(at === null && first
      ? [
          {
            id: stage.id,
            name: stage.name,
            index,
            was: null,
            at,
            moved: false,
            wasLong: null,
            long: null,
          },
        ]
      : []),
  ]
  const moved = at !== null && at !== stage.at
  const starts = (placed ?? stages).map((one) => (one.at === null ? null : wallOf(one.at, zone)))
  /** the stage a day falls in once it is so: by its noon, for a day two of them share */
  const inWhich = (day: number) =>
    starts.findLastIndex((begins) => begins !== null && begins <= day + 12 * HOUR)
  const toneAt = (here: number): StageTone =>
    here === shape.now ? 'current' : here === index ? 'marked' : here % 2 === 1 ? 'one' : 'other'
  const put = (days: number) => {
    const to = typedOf(old! + days * DAY)
    type(to)
    turn(to.day)
  }
  const ahead =
    old === null || wall === null ? null : Math.round((wall - old) / 60_000) / (DAY / 60_000)
  const quick = !first && (
    <div {...stylex.props(styles.later)}>
      <span {...stylex.props(styles.laterWord)}>{m.stages_putOff()}</span>
      <div {...stylex.props(styles.laterChoices)}>
        <ToggleGroup
          aria-label={m.stages_putOff()}
          fill
          value={ahead === null ? '' : String(ahead)}
          onValueChange={(days) => put(Number(days))}
        >
          {LATER.map((days) => (
            <ToggleGroupItem key={days} value={String(days)}>
              {days === 7 ? m.stages_week() : commonMessages.span_days({ days })}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
    </div>
  )
  return (
    <FormDialog
      open={open}
      size="wide"
      restfulFocus
      title={
        ending
          ? (first ? m.stages_setEndOf : m.stages_changeEndOf)({ name: before!.name })
          : (first ? m.stages_setStartOf : m.stages_changeStartOf)({ name: stage.name })
      }
      description={
        ending
          ? m.stages_endIsStart({ next: stage.name })
          : before === undefined
            ? undefined
            : m.stages_startIsEnd({ before: before.name })
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={!moved || wrong !== null || blind || arrange.isPending}
            onClick={() =>
              arrange.mutate(
                {
                  next: placed!,
                  from,
                  done: first ? m.stages_timeSet() : m.stages_timeChanged(),
                },
                { onSuccess: onClose },
              )
            }
          >
            {first ? m.stages_setTime() : m.stages_changeTime()}
          </Button>
        </>
      }
    >
      <div {...stylex.props(styles.halves)}>
        <div {...stylex.props(styles.days)}>
          <DayCalendar
            value={typed.day}
            onChange={(day) => type({ ...typed, day })}
            month={month}
            onMonth={turn}
            min={dayText(wallOf(now, zone))}
            localeTag={locale}
            previousLabel={m.stages_monthBefore()}
            nextLabel={m.stages_monthAfter()}
            monthLabel={commonMessages.calendar_month()}
            yearLabel={commonMessages.calendar_year()}
            stripeOf={(day) => {
              const on = dayWall(day)
              const here = inWhich(on)
              if (here === -1) return null
              const monday = new Date(on).getUTCDay() === 1
              const sunday = new Date(on).getUTCDay() === 0
              return {
                tone: toneAt(here),
                name: stages[here]!.name,
                starts: monday || inWhich(on - DAY) !== here,
                ends: sunday || inWhich(on + DAY) !== here,
              }
            }}
          />
          <div {...stylex.props(styles.clock)}>
            <label {...stylex.props(styles.hour)}>
              {m.stages_hour()}
              <Input
                inputMode="numeric"
                value={typed.hour}
                onChange={(event) => type({ ...typed, hour: event.target.value })}
                className={stylex.props(styles.hourInput).className}
              />
            </label>
            {zoneSaid !== null && <p {...stylex.props(styles.zone)}>{zoneSaid.label}</p>}
          </div>
        </div>
        <div {...stylex.props(styles.moves)}>
          {quick}
          {!first && later.length > 0 && (
            <label {...stylex.props(styles.along)}>
              <Checkbox checked={along} onCheckedChange={(on) => setAlong(on === true)} />
              {later.length === 1
                ? m.stages_alongOne({ name: later[0]!.name })
                : m.stages_along({ count: later.length })}
            </label>
          )}
          <OutcomeTable rows={rows} toneOf={({ index: here }) => toneAt(here)} />
          {(wrong !== null || blind) && (
            <p role="alert" {...stylex.props(styles.wrong)}>
              {blind ? m.zone_unavailable() : wrong}
            </p>
          )}
          {/* the clocks went over this hour: it is kept as the one they went on to */}
          {at !== null && wrong === null && !blind && !same && wallOf(at, zone) !== wall && (
            <p role="status" {...stylex.props(styles.wrong)}>
              {m.zone_skipped({ time: moment(at) })}
            </p>
          )}
          {placed !== null && wrong === null && (
            <Followers batchId={work.batch.id} stages={stages} next={placed} />
          )}
          <Feedback message={arrange.error === null ? null : said(arrange.error)} />
        </div>
      </div>
    </FormDialog>
  )
}
