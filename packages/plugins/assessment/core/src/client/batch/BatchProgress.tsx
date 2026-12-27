import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Ticker } from '@qualy/ui/ticker'
import { useDocumentNow } from '@qualy/web-runtime'

import { useClockZone } from '@qualy/web-runtime/when'
import { BatchLocalTime } from './BatchZone.tsx'
import {
  displayKey,
  progressOf,
  spanMessage,
  tickOf,
  toneOf,
  type TimelineLike,
} from './progress.ts'
import { type Message } from '@qualy/i18n-contract'
import * as m from '#messages'

// How long until a round's next stage - or, when nothing follows this one yet,
// how long it has been running - in one line of a card.
//
// It re-reads the clock rather than the server: nothing about the answer
// depends on anything the server would say differently a second later, and a
// line that polls once a second to tell you a second has passed is a line that
// costs a request per second. The interval follows the unit shown, so days
// tick by the minute and seconds by the second.
//
// It is sized and coloured to be read after everything else - the colour
// arrives when the time does, not before.

const RING_SIZE = 12

const styles = stylex.create({
  root: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'center',
    gap: { default: 12, [breakpoints.phone]: 6 },
  },
  clock: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    fontWeight: 500,
  },
  ring: {
    width: RING_SIZE,
    height: RING_SIZE,
    flexShrink: 0,
    transform: 'rotate(-90deg)',
  },
  plannedLabel: { color: tokens.mutedForeground },
  calm: { color: tokens.mutedForeground },
  soon: { color: tokens.warningForeground },
  urgent: { color: tokens.danger },
})

/**
 * How far through, as a ring rather than a bar.
 *
 * A bar under the line has to be as wide as the line, which makes a rule
 * across the top of the page out of a detail; a ring is the size of the text
 * beside it and stays a detail.
 */
function Ring({ fraction }: { fraction: number }) {
  const radius = 5
  const circumference = 2 * Math.PI * radius
  return (
    <svg viewBox="0 0 14 14" {...stylex.props(styles.ring)} aria-hidden>
      <circle
        cx="7"
        cy="7"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        opacity="0.2"
      />
      <circle
        cx="7"
        cy="7"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - fraction)}
      />
    </svg>
  )
}

export function BatchProgress({
  timeline,
  xstyle,
}: {
  timeline: readonly TimelineLike[]
  xstyle?: stylex.StyleXStyles
}) {
  const locale = useLocale()
  const zone = useClockZone()
  // read once, as a server-drawn page says it while the page takes it over
  const documentNow = useDocumentNow()
  const [now, setNow] = useState(documentNow)
  const progress = progressOf(timeline, now)
  const tick = tickOf(progress)
  // the clock is read on the interval; the component is only told about it
  // when the reading would look different
  const shown = useRef(displayKey(progress))
  useEffect(() => {
    const timer = setInterval(() => {
      const at = Date.now()
      const key = displayKey(progressOf(timeline, at))
      if (key === shown.current) return
      shown.current = key
      setNow(at)
    }, tick)
    return () => clearInterval(timer)
  }, [tick, timeline])

  if (progress.kind === 'none') return null
  const facts =
    progress.kind === 'starts'
      ? {}
      : {
          'data-unit': progress.span.unit,
          'data-count': String(progress.span.value),
          'data-rest': String(progress.span.rest),
        }
  return (
    <span {...stylex.props(styles.root, xstyle)}>
      <span
        data-testid="stage-clock"
        data-span={progress.kind}
        {...facts}
        {...stylex.props(styles.clock, styles[toneOf(progress)])}
      >
        {progress.kind === 'until' && progress.fraction !== null && (
          <Ring fraction={progress.fraction} />
        )}
        {progress.kind === 'starts' ? (
          <>
            <span {...stylex.props(styles.plannedLabel)}>{m.batch_plannedStart()}</span>
            <BatchLocalTime at={progress.at}>
              {formatDateTime(new Date(progress.at), locale, 'date-time', zone)}
            </BatchLocalTime>
          </>
        ) : (
          <Ticker
            value={((span) => (span.message as Message)(span.values))(spanMessage(progress))}
          />
        )}
      </span>
    </span>
  )
}
