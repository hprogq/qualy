import { useId } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useClockZone, useWhen } from '@qualy/web-runtime/when'
import { ZoneNote } from '@qualy/plugin-assessment/client/round'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { DateTimePicker } from '@qualy/ui/date-time-picker'
import { RadioGroup, RadioGroupItem } from '@qualy/ui/radio-group'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import type { PublicationDetail, PublicationStage, PublicationTiming } from '../../api.ts'
import { useStageWindow } from '../../words.ts'
import { lines } from './lines.ts'
import * as m from '#messages'

// When it is on show: for as long as a stage of the round lasts, or between
// two times somebody sets. Once it has opened, when that was is a fact, and
// only its end is still to be decided.

const styles = stylex.create({
  held: { marginBlockStart: 12 },
  times: { display: 'flex', flexDirection: 'column', gap: 12, marginBlockStart: 12 },
  time: { display: 'flex', flexDirection: 'column', gap: 6 },
  fixed: { fontVariantNumeric: 'tabular-nums' },
  radio: { flexShrink: 0 },
  appeals: { alignSelf: 'flex-start', paddingBlockStart: 1 },
})

export function TimeFold({
  publication,
  timing,
  stages,
  touch,
  onChange,
}: {
  publication: PublicationDetail
  timing: PublicationTiming
  /** the ones it could follow */
  stages: readonly PublicationStage[]
  touch: boolean
  onChange: (timing: PublicationTiming) => void
}) {
  const id = useId()
  const locale = useLocale()
  const zone = useClockZone()
  const { moment } = useWhen()
  const lasts = useStageWindow()
  const { state, opensAt } = publication
  const open = state === 'open'
  const saved = publication.timing
  const followed = saved.kind === 'stage' ? saved.stageId : ''
  // one that opened by itself cannot begin to follow a stage any more
  const follows = stages.length > 0 && !(open && saved.kind !== 'stage')
  const picker = (
    label: string,
    value: string | null,
    next: (value: string | null) => void,
    placeholder: string,
  ) => (
    <DateTimePicker
      id={label}
      value={value}
      onChange={next}
      placeholder={placeholder}
      {...(zone === undefined ? {} : { timeZone: zone })}
      clearLabel={commonMessages.action_clear()}
      closeLabel={commonMessages.action_close()}
      hourLabel={commonMessages.clock_hour()}
      minuteLabel={commonMessages.clock_minute()}
      secondLabel={commonMessages.clock_second()}
      monthLabel={commonMessages.calendar_month()}
      yearLabel={commonMessages.calendar_year()}
      localeTag={locale}
    />
  )
  return (
    <div>
      <ToggleGroup
        aria-label={m.set_timing()}
        fill
        size={touch ? 'touch' : 'sm'}
        value={timing.kind}
        onValueChange={(kind) =>
          onChange(
            kind === 'stage'
              ? { kind: 'stage', stageId: followed === '' ? (stages[0]?.id ?? '') : followed }
              : saved.kind === 'times'
                ? saved
                : { kind: 'times', opensAt: open ? opensAt : null, closesAt: null },
          )
        }
      >
        <ToggleGroupItem value="stage" disabled={!follows}>
          {m.set_timingStage()}
        </ToggleGroupItem>
        <ToggleGroupItem value="times">{m.set_timingOwn()}</ToggleGroupItem>
      </ToggleGroup>
      {timing.kind === 'stage' ? (
        <div {...stylex.props(styles.held)}>
          <span id={`${id}-stage`} {...stylex.props(lines.label)}>
            {m.set_stage()}
          </span>
          <RadioGroup
            aria-labelledby={`${id}-stage`}
            name={`${id}-stage`}
            value={timing.stageId}
            onValueChange={(stageId) => onChange({ kind: 'stage', stageId })}
            xstyle={lines.list}
          >
            {stages.map((stage) => {
              // it goes on with the one it opened with, or by itself
              const off = open && stage.id !== followed
              return (
                <label key={stage.id} {...stylex.props(lines.line, off && lines.off)}>
                  <RadioGroupItem
                    value={stage.id}
                    disabled={off}
                    className={stylex.props(styles.radio).className ?? ''}
                  />
                  <span {...stylex.props(lines.words)}>
                    {stage.name}
                    <span {...stylex.props(lines.under)}>{lasts(stage)}</span>
                  </span>
                  <span {...stylex.props(lines.about, styles.appeals)}>
                    {stage.appeals ? m.stage_appeals() : m.stage_noAppeals()}
                  </span>
                </label>
              )
            })}
          </RadioGroup>
        </div>
      ) : (
        <div {...stylex.props(styles.times)}>
          <div {...stylex.props(styles.time)}>
            <label htmlFor={`${id}-opens`} {...stylex.props(lines.label)}>
              {m.set_opens()}
            </label>
            {open ? (
              <span {...stylex.props(styles.fixed)}>
                {opensAt === null ? '' : moment(Date.parse(opensAt))}
              </span>
            ) : (
              <>
                {picker(
                  `${id}-opens`,
                  timing.opensAt,
                  (next) => onChange({ ...timing, opensAt: next }),
                  m.set_opensNow(),
                )}
                <ZoneNote purpose="enter" at={timing.opensAt} />
              </>
            )}
          </div>
          <div {...stylex.props(styles.time)}>
            <label htmlFor={`${id}-closes`} {...stylex.props(lines.label)}>
              {m.set_closes()}
            </label>
            {picker(
              `${id}-closes`,
              timing.closesAt,
              (next) => onChange({ ...timing, closesAt: next }),
              m.set_closesNever(),
            )}
            <ZoneNote purpose="enter" at={timing.closesAt} />
          </div>
        </div>
      )}
    </div>
  )
}
