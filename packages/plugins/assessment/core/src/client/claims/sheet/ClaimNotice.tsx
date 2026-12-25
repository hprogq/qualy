import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '../../batch/when.ts'
import { answerOf, displayValueOf, fieldsOf } from '../../entry/model.ts'
import { type Claim, dueOf } from '../model.ts'
import * as m from '#messages'

// What somebody said that the owner has to know before anything else: what
// they want added, why it came back, or why it was refused - with what is
// wanted, until when, and what happens after that.

const styles = stylex.create({
  notice: {
    marginBlockStart: 12,
    marginBlockEnd: 10,
    paddingBlock: 16,
    paddingInline: { default: 18, [breakpoints.phone]: 16 },
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
    lineHeight: '22px',
  },
  // it waits on the reader
  waits: {
    borderColor: `color-mix(in oklab, ${tokens.warning} 30%, transparent)`,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 9%, ${tokens.surface})`,
  },
  head: { display: 'flex', alignItems: 'baseline', gap: 12, fontWeight: 600 },
  at: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  says: {
    margin: 0,
    marginBlockStart: 4,
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap',
    textWrap: 'pretty',
  },
  wants: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 18,
    rowGap: 8,
    marginBlockStart: 12,
  },
  want: { fontSize: 13.5 },
  kind: { marginInlineStart: 6, color: tokens.mutedForeground },
  answer: { marginInlineStart: 'auto', height: { default: null, [breakpoints.phone]: 44 } },
  late: {
    margin: 0,
    marginBlockStart: 12,
    paddingBlockStart: 10,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: `color-mix(in oklab, ${tokens.warning} 26%, transparent)`,
    fontSize: 13,
    color: tokens.warningForeground,
  },
  suggested: {
    display: 'grid',
    gridTemplateColumns: 'fit-content(10rem) minmax(0, 1fr)',
    columnGap: 14,
    rowGap: 4,
    margin: 0,
    marginBlockStart: 12,
    fontSize: 13.5,
  },
  suggestedTitle: { gridColumn: '1 / -1', fontSize: 13, color: tokens.mutedForeground },
  suggestedName: { color: tokens.mutedForeground },
  suggestedValue: { margin: 0, overflowWrap: 'anywhere', fontWeight: 500 },
})

/** the answers a reviewer proposed instead of the ones filed */
function Suggested({ claim }: { claim: Claim }) {
  const suggested = claim.entry.refusal?.suggestedPayload
  if (suggested === null || typeof suggested !== 'object') return null
  const proposed = suggested as Record<string, unknown>
  const filed = (claim.entry.currentRevision?.payload ?? {}) as Record<string, unknown>
  const words = { yes: m.recognition_yes(), no: m.recognition_no() }
  const rows = fieldsOf(claim.item.currentRevision?.formConfig).filter(
    (field) =>
      field.type !== 'attachment' &&
      Object.hasOwn(proposed, field.key) &&
      String(answerOf(proposed, field.key) ?? '') !== String(answerOf(filed, field.key) ?? ''),
  )
  if (rows.length === 0) return null
  return (
    <dl data-testid="suggested-changes" {...stylex.props(styles.suggested)}>
      <div {...stylex.props(styles.suggestedTitle)}>{m.entry_suggestedTitle()}</div>
      {rows.map((field) => (
        <div key={field.key} style={{ display: 'contents' }}>
          <dt {...stylex.props(styles.suggestedName)}>{field.label}</dt>
          <dd {...stylex.props(styles.suggestedValue)}>
            {displayValueOf(field, answerOf(proposed, field.key), words) || m.claims_blank()}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function ClaimNotice({
  claim,
  onAnswer,
}: {
  claim: Claim
  /** answers what was asked for; only its owner has it */
  onAnswer?: (() => void) | undefined
}) {
  const { moment, until } = useWhen()
  const { entry, state } = claim
  if (state !== 'todo' && state !== 'refused') return null
  const ask = state === 'todo' ? entry.supplement : null
  const back = ask === null ? entry.refusal : null
  if (ask === null && back === null) return null
  const due = state === 'todo' ? dueOf(entry) : null
  const contested = entry.openRound?.origin === 'appeal' || entry.openRound?.origin === 'reopen'
  const head =
    ask !== null
      ? m.claims_noticeAsked()
      : state === 'todo'
        ? m.claims_noticeReturned()
        : (back?.reason ?? m.claims_noticeRefused())
  const at = ask?.requestedAt ?? back?.at ?? null
  // sent back for a reason picked from the round's list, the reason is said first
  const says = ask?.instructions ?? back?.comment ?? null
  const reason = state === 'todo' && ask === null ? (back?.reason ?? null) : null
  return (
    <section
      data-testid="claim-notice"
      data-kind={ask !== null ? 'asked' : state === 'todo' ? 'returned' : 'refused'}
      {...stylex.props(styles.notice, state === 'todo' && styles.waits)}
    >
      <div {...stylex.props(styles.head)}>
        {head}
        {at !== null && <span {...stylex.props(styles.at)}>{moment(Date.parse(at))}</span>}
      </div>
      {reason !== null && <p {...stylex.props(styles.says)}>{reason}</p>}
      {says !== null && says.trim() !== '' && <p {...stylex.props(styles.says)}>{says}</p>}
      <Suggested claim={claim} />
      {ask !== null && (
        <div {...stylex.props(styles.wants)}>
          {ask.requirements.map((one) => (
            <span key={one.key} {...stylex.props(styles.want)}>
              {one.label}
              <span {...stylex.props(styles.kind)}>
                {(one.kind === 'file'
                  ? one.required
                    ? m.claims_wantsFile
                    : m.claims_mayFile
                  : one.required
                    ? m.claims_wantsText
                    : m.claims_mayText)()}
              </span>
            </span>
          ))}
          {onAnswer !== undefined && (
            <Button onClick={onAnswer} className={stylex.props(styles.answer).className}>
              {m.entry_supplementAnswer()}
            </Button>
          )}
        </div>
      )}
      {due !== null && (
        <p {...stylex.props(styles.late)}>
          {(ask === null
            ? m.claims_lateReturn
            : contested
              ? m.claims_lateUpheld
              : m.claims_lateAsk)({ at: until(due) })}
        </p>
      )}
    </section>
  )
}
