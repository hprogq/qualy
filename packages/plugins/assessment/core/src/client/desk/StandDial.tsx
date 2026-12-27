import { type Elapsed, spanOf } from '@qualy/ui/instant'
import * as commonMessages from '@qualy/web-i18n/messages'
import { LAST } from '../times/acts.ts'
import type { Stand } from '../times/stand.ts'
import { leftWord } from '../times/words.ts'
import { StageDial } from './StageDial.tsx'
import * as m from '#messages'

/** a length of time as the dial says it: the larger unit big, the smaller under it */
const wordsOf = ({ unit, value, rest }: Elapsed): { big: string; small: string | null } =>
  unit === 'days'
    ? {
        big: commonMessages.span_days({ days: value }),
        small: rest > 0 ? commonMessages.span_hours({ hours: rest }) : null,
      }
    : unit === 'hours'
      ? {
          big: commonMessages.span_hours({ hours: value }),
          small: rest > 0 ? commonMessages.span_minutes({ minutes: rest }) : null,
        }
      : {
          big: commonMessages.span_minutes({
            minutes: Math.max(1, unit === 'minutes' ? value : 0),
          }),
          small: null,
        }

/** what is left of the stage in force, or how long it has gone on */
export function StandDial({ stand, size }: { stand: Stand; size: number }) {
  const { stage, left, now, full } = stand
  if (stage === null || (left === null && stage.at === null)) return null
  const word = left === null ? m.desk_running() : m.desk_left()
  const { big, small } =
    left !== null && left < LAST
      ? { big: leftWord(left), small: null }
      : wordsOf(spanOf(left ?? now - stage.at!))
  return (
    <StageDial
      spent={full === null ? null : 1 - full}
      due={stand.loud !== 'open'}
      above={word}
      big={big}
      small={small}
      label={m.desk_dial({
        stage: stage.name,
        word,
        time: small === null ? big : `${big} ${small}`,
      })}
      size={size}
    />
  )
}
