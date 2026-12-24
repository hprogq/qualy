import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import * as m from '#messages'
import { useBatchZone } from '../../batch/zone.ts'
import { RecognitionValues } from '../RecognitionValues.tsx'
import { recognitionRows } from '../recognition-values.ts'
import type { Recognition } from './model.ts'
import { historyStyles } from './styles.ts'
import { timeOf } from './words.ts'

// The parts one line of a claim's account is written with.

const styles = stylex.create({
  lineTitle: {
    minWidth: 0,
    fontSize: 14,
  },
  lineAlert: {
    fontWeight: 600,
    color: tokens.danger,
  },
  lineWhen: {
    flexShrink: 0,
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  mark: {
    fontSize: 12,
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
  quoted: {
    borderLeftWidth: 2,
    borderLeftStyle: 'solid',
    borderLeftColor: tokens.border,
    paddingLeft: 12,
    fontSize: 14,
    lineHeight: 1.625,
    textWrap: 'pretty',
  },
  quotedAlert: {
    borderLeftColor: `color-mix(in oklab, ${tokens.danger} 30%, transparent)`,
  },
})

/**
 * What an act determined the claim as, under the act: the values in the
 * words of the question version that judged them.
 */
export function Determined({
  recognition,
  bare = false,
}: {
  recognition: Recognition
  bare?: boolean
}) {
  const locale = useLocale()
  // a question with nothing to determine has nothing to list, and a card
  // saying so under every approval would be noise
  if (recognitionRows(recognition, locale).length === 0) return null
  return (
    <div
      {...stylex.props(historyStyles.card)}
      data-testid="history-recognition"
      data-recognition-id={recognition.id}
    >
      {!bare && <p {...stylex.props(historyStyles.cardTitle)}>{m.recognition_history()}</p>}
      <RecognitionValues snapshot={recognition} />
    </div>
  )
}

/** the head of a node: what it is, and when - always in that order */
export function Line({
  title,
  aside,
  at,
  tone,
}: {
  title: string
  aside?: ReactNode
  at: string
  tone?: 'alert'
}) {
  const locale = useLocale()
  const zone = useBatchZone()
  return (
    <div {...stylex.props(historyStyles.headRow)}>
      <p {...stylex.props(styles.lineTitle, tone === 'alert' && styles.lineAlert)}>{title}</p>
      {aside}
      <span {...stylex.props(historyStyles.spacer)} />
      <p {...stylex.props(styles.lineWhen)}>{timeOf(at, locale, zone)}</p>
    </div>
  )
}

/**
 * The round's own lifecycle, said in so many words rather than inferred -
 * and by number, because "this round" under an ended section reads as the
 * one currently running.
 */
export function LifecycleMark({ marker, no }: { marker: 'started' | 'ended'; no: number }) {
  return (
    <p data-testid="round-mark" data-mark={marker} {...stylex.props(styles.mark)}>
      {(marker === 'started' ? m.entry_roundStartedMark : m.entry_roundEndedMark)({ no })}
    </p>
  )
}

/** somebody's own words, quoted rather than restated */
export function Quoted({
  children,
  tone,
  label,
}: {
  children: ReactNode
  tone?: 'alert'
  /** what kind of words these are, where the line above does not say */
  label?: string
}) {
  return (
    <div {...stylex.props(styles.quoted, tone === 'alert' && styles.quotedAlert)}>
      {label !== undefined && <p {...stylex.props(historyStyles.quietNote)}>{label}</p>}
      <p>{children}</p>
    </div>
  )
}
