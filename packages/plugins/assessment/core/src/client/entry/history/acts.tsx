import * as stylex from '@stylexjs/stylex'
import type { Message } from '@qualy/i18n-contract'
import { Badge } from '@qualy/ui/badge'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { AttachmentLink } from '../AttachmentLink.tsx'
import { answerOf } from '../model.ts'
import { FiledFields, Suggestion } from './FiledFields.tsx'
import { Determined, LifecycleMark, Line, Quoted } from './Line.tsx'
import type { Recognition, Revision, Round, Supplement } from './model.ts'
import { historyStyles } from './styles.ts'
import { actTitle, commentLabelOf } from './words.ts'

// What happened to a claim, one component per kind of thing.

const styles = stylex.create({
  stack: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  },
  reasonRow: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  plainBadge: {
    fontWeight: 400,
  },
  standingBadge: {
    flexShrink: 0,
    fontWeight: 400,
  },
  chipRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    borderRadius: tokens.radiusMd,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    paddingInline: 8,
    paddingBlock: 2,
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  chipKind: {
    color: tokens.mutedForeground,
  },
  term: {
    minWidth: 0,
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
    color: tokens.mutedForeground,
  },
})

/** how a re-routed round begins: where it came from, and on whose word */
export function RerouteStart({
  no,
  from,
  reason,
  at,
}: {
  no: number
  from: number | null
  reason: string | null
  at: string
}) {
  return (
    <div {...stylex.props(styles.stack)}>
      <Line title={m.entry_roundReroutedStart()} at={at} />
      <LifecycleMark marker="started" no={no} />
      {from !== null && (
        <p {...stylex.props(historyStyles.quietNote)}>{m.entry_roundReroutedFrom({ no: from })}</p>
      )}
      {reason !== null && reason !== '' && (
        <Quoted label={m.entry_trailReasonLabel()}>{reason}</Quoted>
      )}
    </div>
  )
}

export function Version({
  revision,
  subject,
  marker,
  markerNo,
  determinations = [],
}: {
  revision: Revision
  subject: string | undefined
  marker?: 'started'
  markerNo?: number
  /** what this version was determined as without a round to say it in */
  determinations?: readonly Recognition[]
}) {
  return (
    <>
      <Line
        title={
          // what this version IS, said by where it came from. A settled
          // administrative fact was not filed by the person it is about, and
          // telling them they wrote it is telling them something untrue.
          revision.source === 'record' || revision.source === 'import'
            ? subject === undefined
              ? (revision.source === 'import' ? m.entry_trailImported : m.entry_trailRecorded)()
              : (revision.source === 'import' ? m.entry_trailImportedBy : m.entry_trailRecordedBy)({
                  who: subject,
                })
            : subject === undefined
              ? (revision.revisionNo === 1 ? m.entry_trailVersionFirst : m.entry_trailVersion)({
                  no: revision.revisionNo,
                })
              : (revision.revisionNo === 1 ? m.entry_trailVersionFirstBy : m.entry_trailVersionBy)({
                  who: subject,
                  no: revision.revisionNo,
                })
        }
        at={revision.createdAt}
      />
      {marker !== undefined && markerNo !== undefined && (
        <LifecycleMark marker={marker} no={markerNo} />
      )}
      <FiledFields
        payload={revision.payload}
        formConfig={revision.formConfig}
        attachments={revision.attachments}
        note={
          revision.note === null
            ? null
            : {
                // a record's words are what it stands on; a filer's are their note
                label: (revision.source === 'record' || revision.source === 'import'
                  ? m.entry_recordBasis
                  : m.entry_note)(),
                text: revision.note,
              }
        }
      />
      {determinations.map((one) => (
        <Determined key={one.id} recognition={one} />
      ))}
    </>
  )
}

export function Act({
  event,
  subject,
  roundNo,
  revisionNo,
  marker,
  continuedBy,
  determined = null,
  formConfig,
}: {
  event: Round['events'][number]
  subject: string | undefined
  roundNo: number
  /** the version the round judges, so a submission can name what it carried */
  revisionNo?: number | null
  /** whether this act is the round's own beginning or end */
  marker?: 'started' | 'ended' | undefined
  /** the round that carries on from here, when a re-route ended this one */
  continuedBy?: number | null
  /** what this act determined the claim as, when it determined anything */
  determined?: Recognition | null
  /** the form the judged version was written under, for reading advice back */
  formConfig?: unknown
}) {
  // "submitted" alone does not say WHAT went in; where the version is
  // known, the sentence carries it
  const title =
    event.kind === 'submitted' && revisionNo != null
      ? subject === undefined
        ? m.entry_trailSubmitted({ no: revisionNo })
        : m.entry_trailSubmittedBy({ who: subject, no: revisionNo })
      : actTitle(event, subject)
  return (
    <>
      <Line title={title} at={event.at} />
      {marker !== undefined && <LifecycleMark marker={marker} no={roundNo} />}
      {continuedBy != null && (
        <p {...stylex.props(historyStyles.quietNote)}>
          {m.entry_roundReroutedNext({ no: continuedBy })}
        </p>
      )}
      {event.reason !== null && (
        <div {...stylex.props(styles.reasonRow)}>
          <Badge variant="secondary" className={stylex.props(styles.plainBadge).className}>
            {m.entry_trailReason({ value: event.reason })}
          </Badge>
        </div>
      )}
      {event.comment !== null && event.comment !== '' && (
        // Whose words these are depends on the act. A reviewer deciding
        // writes a review opinion; somebody contesting a decision writes
        // why they contest it, and calling that "审核意见" put the filer's
        // own sentence under the reviewer's name for it.
        <Quoted label={commentLabelOf(event.kind)()}>{event.comment}</Quoted>
      )}
      {/* advice given with the decision is part of the decision's line: it
          is not a second thing that happened, and it says it is advice */}
      {event.suggestedPayload != null && (
        <Suggestion payload={event.suggestedPayload} formConfig={formConfig} subject={subject} />
      )}
      {determined !== null && <Determined recognition={determined} />}
    </>
  )
}

export function Ask({
  supplement,
  subject,
  endedBy,
}: {
  supplement: Supplement
  subject: string | undefined
  /** how the round that asked ended, which is why an unanswered ask closed */
  endedBy: string | null
}) {
  const standing: Message =
    supplement.status === 'answered'
      ? m.supplement_statusAnswered
      : supplement.status === 'cancelled'
        ? m.entry_trailAskCancelled
        : supplement.status === 'superseded'
          ? endedBy === 'subject-excluded'
            ? m.outcome_subjectExcluded
            : m.entry_trailAskSuperseded
          : m.entry_trailAskWaiting
  return (
    <>
      <Line
        title={(subject === undefined ? m.entry_supplementTitle : m.entry_trailAskOut)()}
        tone="alert"
        aside={
          <Badge variant="secondary" className={stylex.props(styles.standingBadge).className}>
            {standing()}
          </Badge>
        }
        at={supplement.requestedAt}
      />
      {supplement.requestedByName !== null && (
        <p {...stylex.props(historyStyles.quietNote)}>{supplement.requestedByName}</p>
      )}
      <Quoted tone="alert" label={m.entrySheet_supAsk()}>
        {supplement.instructions}
      </Quoted>
      <div {...stylex.props(styles.chipRow)}>
        {supplement.requirements.map((asked) => (
          <span key={asked.key} {...stylex.props(styles.chip)}>
            {asked.label}
            <span {...stylex.props(styles.chipKind)}>
              {(asked.kind === 'file' ? m.supplement_addFile : m.supplement_addText)()}
            </span>
          </span>
        ))}
      </div>
    </>
  )
}

export function Answer({
  supplement,
  revisionNo,
  subject,
}: {
  supplement: Supplement
  revisionNo: number | null
  subject: string | undefined
}) {
  const response = supplement.response
  if (response === null) return null
  const answers = (response.payload ?? {}) as Record<string, unknown>
  return (
    <>
      <Line
        title={
          subject === undefined
            ? m.entry_trailAnswered()
            : m.entry_trailAnsweredBy({ who: subject })
        }
        at={response.respondedAt}
      />
      <div {...stylex.props(historyStyles.card)}>
        <dl {...stylex.props(historyStyles.grid)}>
          {supplement.requirements
            .filter((asked) => asked.kind === 'text')
            .map((asked) => (
              <div key={asked.key} {...stylex.props(historyStyles.gridRow)}>
                <dt {...stylex.props(styles.term)}>{asked.label}</dt>
                <dd {...stylex.props(historyStyles.detail)}>
                  {typeof answerOf(answers, asked.key) === 'string'
                    ? (answerOf(answers, asked.key) as string)
                    : '–'}
                </dd>
              </div>
            ))}
        </dl>
        {response.attachments.map((attachment) => (
          <AttachmentLink
            key={attachment.attachmentId}
            attachmentId={attachment.attachmentId}
            variant="line"
          />
        ))}
        {/* the one thing about a supplement a reader cannot see for
            themselves: it did not overwrite what they had already filed */}
        {revisionNo !== null && (
          <p {...stylex.props(historyStyles.softNote)}>
            {(subject === undefined ? m.entry_trailAnswerKept : m.entry_trailAnswerKeptOut)({
              no: revisionNo,
            })}
          </p>
        )}
      </div>
    </>
  )
}
