import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { entrance } from '@qualy/ui/entrance'
import { useWhen } from '@qualy/plugin-assessment/client/round'
import { useDocumentNow } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useEnters } from '@qualy/ui/use-enters'
import type { PublicationDetail, PublicationStage, PublicationSummary } from '../api.ts'
import { type LineWord, roundLine, type Stretch } from './line.ts'
import { useWindowWords } from '../words.ts'
import * as m from '#messages'

// The round under the name of a publication: its stages, and when each of its
// publications is on show, the one being read the darkest.

const styles = stylex.create({
  strip: {
    position: 'relative',
    height: 60,
    marginBlockStart: 12,
    fontSize: 12.5,
    lineHeight: '18px',
    fontVariantNumeric: 'tabular-nums',
  },
  stripPhone: { height: 58, marginBlockStart: 10, fontSize: 12, lineHeight: '17px' },
  pieces: {
    position: 'absolute',
    insetInline: 0,
    top: 21,
    display: 'flex',
    height: 16,
    alignItems: 'flex-end',
    gap: 3,
  },
  piecesPhone: { gap: 1 },
  piece: { height: 10, flexGrow: 1, flexBasis: '0%', borderRadius: 1.5 },
  tall: { height: 16 },
  past: { backgroundColor: tokens.foreground },
  own: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 44%, transparent)` },
  other: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 22%, transparent)` },
  none: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 9%, transparent)` },
  word: {
    position: 'absolute',
    top: 0,
    boxSizing: 'border-box',
    paddingInlineEnd: 8,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  day: { top: 41, overflow: 'visible', paddingInlineEnd: 0 },
  strong: { fontWeight: 600, color: tokens.foreground },
  today: { fontWeight: 500, color: tokens.foreground },
  at: (left: string, width: string) => ({ insetInlineStart: left, width }),
  end: { insetInlineEnd: 0 },
})

const PIECES = { desk: 96, hand: 72 } as const
/** how wide a piece is with the gap after it, where the page is as wide as it usually is */
const WIDE = { desk: 11.4, hand: 4.95 } as const
const GAP = { desk: 3, hand: 1 } as const

const stretchOf = ({
  opensAt,
  closesAt,
}: Pick<PublicationSummary, 'opensAt' | 'closesAt'>): Stretch => ({
  from: opensAt === null ? null : Date.parse(opensAt),
  to: closesAt === null ? null : Date.parse(closesAt),
})

export function RoundStrip({
  stages,
  publication,
  others,
  compact = false,
}: {
  stages: readonly PublicationStage[]
  /** none while the round has no publication */
  publication: PublicationDetail | undefined
  others: readonly PublicationSummary[]
  compact?: boolean
}) {
  const enters = useEnters()
  const now = useDocumentNow()
  const { day, moment } = useWhen()
  const windowOf = useWindowWords()
  const kind = compact ? 'hand' : 'desk'
  const count = PIECES[kind]
  const line = useMemo(
    () =>
      roundLine({
        stages,
        now,
        own: publication === undefined ? null : stretchOf(publication),
        begun: publication?.state === 'open' || publication?.state === 'ended',
        others: others.map(stretchOf),
        count,
        wide: WIDE[kind],
        dayOf: day,
        today: (date) => m.strip_today({ day: date }),
      }),
    [stages, now, publication, others, count, kind, day],
  )
  if (line === null) return null
  const said = [
    ...stages.flatMap(({ name, startsAt }) =>
      startsAt === null ? [] : [m.strip_stage({ name, at: moment(Date.parse(startsAt)) })],
    ),
    ...(publication === undefined
      ? []
      : [m.strip_stage({ name: publication.name, at: windowOf(publication) })]),
  ].join('; ')
  const seat = (at: number) =>
    `calc(${((at / count) * 100).toFixed(3)}% + ${((at / count) * GAP[kind]).toFixed(2)}px)`
  const placed = ({ at, wide, ends }: LineWord, day: boolean) =>
    ends ? styles.end : styles.at(seat(at), day ? 'auto' : `${((wide / count) * 100).toFixed(3)}%`)
  return (
    <div
      role="img"
      aria-label={said}
      data-testid="round-strip"
      {...stylex.props(styles.strip, compact && styles.stripPhone)}
    >
      {line.names.map((word) => (
        <span
          key={`${String(word.at)} ${word.text}`}
          title={word.text}
          {...stylex.props(styles.word, placed(word, false), word.strong && styles.strong)}
        >
          {word.text}
        </span>
      ))}
      <div
        {...stylex.props(styles.pieces, compact && styles.piecesPhone, enters && entrance.drawn)}
      >
        {line.pieces.map(({ tone, tall }, piece) => (
          <span
            key={piece}
            data-tone={tone}
            {...stylex.props(styles.piece, tall && styles.tall, styles[tone])}
          />
        ))}
      </div>
      {line.days.map((word) => (
        <span
          key={`${String(word.at)} ${word.text}`}
          {...stylex.props(
            styles.word,
            styles.day,
            placed(word, true),
            word.strong && styles.today,
          )}
        >
          {word.text}
        </span>
      ))}
    </div>
  )
}
