import * as stylex from '@stylexjs/stylex'
import { CircleAlertIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { AtomicSchema } from '@qualy/value-schema'
import * as m from '#messages'
import { recognitionProblemText } from '../recognition.ts'
import type { PreviewState } from './use-determination-preview.ts'

// What a determination comes to, before anybody confirms it.

const spin = stylex.keyframes({ to: { transform: 'rotate(360deg)' } })

const styles = stylex.create({
  preview: {
    display: 'flex',
    minHeight: 58,
    alignItems: 'center',
    gap: 14,
    borderRadius: 12,
    paddingInline: 14,
    paddingBlock: 10,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.divider}`,
  },
  previewBad: {
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  previewAlert: { width: 15, height: 15, flexShrink: 0, marginTop: 1, color: tokens.danger },
  previewText: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 2 },
  previewTitle: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: '0.04em',
    color: tokens.mutedForeground,
  },
  previewDot: { width: 6, height: 6, borderRadius: 9999, backgroundColor: tokens.border },
  previewDotOn: { backgroundColor: tokens.success },
  previewSpin: {
    width: 8,
    height: 8,
    borderRadius: 9999,
    borderWidth: 2,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderTopColor: tokens.surfaceMutedForeground,
    animationName: spin,
    animationDuration: '0.8s',
    animationTimingFunction: 'linear',
    animationIterationCount: 'infinite',
  },
  previewWords: { fontSize: 12.5, lineHeight: 1.5, color: tokens.mutedForeground },
  previewWordsInk: { fontSize: 13, color: tokens.foreground },
  previewFigure: { display: 'flex', flexShrink: 0, alignItems: 'baseline', gap: 4 },
  previewAmount: {
    flexShrink: 0,
    fontSize: 24,
    fontWeight: 600,
    letterSpacing: '-0.02em',
    fontVariantNumeric: 'tabular-nums',
  },
  previewDash: { color: tokens.border },
  previewUnit: { fontSize: 13, color: tokens.mutedForeground },
})

/**
 * What the determination would score, or what stops it.
 *
 * One card of one height in every state, so the foot of the dialog does not
 * jump while the values are typed: a figure where there is one, a grey dash
 * where there is not yet. Only a refusal changes ground, because it is the
 * one state that also stops the approval.
 */
export function ScorePreview({
  preview,
  fields,
}: {
  preview: PreviewState
  fields: readonly { readonly id: string; readonly schema: AtomicSchema }[]
}) {
  const bad = preview.kind === 'refused' || preview.kind === 'issues'
  const words =
    preview.kind === 'amount'
      ? m.review_previewStands()
      : preview.kind === 'refused'
        ? m.review_previewRefused({ reason: preview.reason })
        : preview.kind === 'issues'
          ? recognitionProblemText(
              fields.find((field) => field.id === preview.issues[0]!.recognitionId)?.schema,
              preview.issues[0]!.reason,
            )
          : preview.kind === 'checking'
            ? m.review_previewChecking()
            : preview.kind === 'unavailable'
              ? m.review_previewUnavailable()
              : m.review_previewIncomplete()
  return (
    <div
      {...stylex.props(styles.preview, bad && styles.previewBad)}
      data-testid="score-preview"
      data-preview={preview.kind}
      {...(preview.kind === 'amount' ? { 'data-amount': preview.amount } : {})}
      aria-live="polite"
    >
      {bad && <CircleAlertIcon aria-hidden {...stylex.props(styles.previewAlert)} />}
      <span {...stylex.props(styles.previewText)}>
        <span {...stylex.props(styles.previewTitle)}>
          {!bad &&
            (preview.kind === 'checking' ? (
              <span aria-hidden {...stylex.props(styles.previewSpin)} />
            ) : (
              <span
                aria-hidden
                {...stylex.props(
                  styles.previewDot,
                  preview.kind === 'amount' && styles.previewDotOn,
                )}
              />
            ))}
          {m.review_previewTitle()}
        </span>
        <span {...stylex.props(styles.previewWords, bad && styles.previewWordsInk)}>{words}</span>
        {bad && <span {...stylex.props(styles.previewWords)}>{m.review_previewFixFirst()}</span>}
      </span>
      {!bad &&
        (preview.kind === 'amount' ? (
          <span {...stylex.props(styles.previewFigure)}>
            <span {...stylex.props(styles.previewAmount)}>{preview.amount}</span>
            <span {...stylex.props(styles.previewUnit)}>{m.review_previewUnit()}</span>
          </span>
        ) : (
          <span aria-hidden {...stylex.props(styles.previewAmount, styles.previewDash)}>
            –
          </span>
        ))}
    </div>
  )
}
