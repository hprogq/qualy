import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import * as m from '#messages'
import { AttachmentLink } from '../../entry/AttachmentLink.tsx'
import { answerOf, displayValueOf, fieldsOf } from '../../entry/model.ts'
import { idsOf, type ReviewDto, valueOf } from '../model.ts'
import { FadedScroll } from './DecisionSheet.tsx'
import { decideStyles } from './styles.ts'

// What was filed, beside what it is being determined as.

const styles = stylex.create({
  filing: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexDirection: 'column',
    overflow: 'hidden',
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.divider}`,
  },
  filingHead: { paddingInline: 16, paddingTop: 14 },
  filingList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    margin: 0,
    paddingInline: 16,
    paddingBottom: 14,
  },
  filingRow: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
  filingLabel: { fontSize: 12, color: tokens.mutedForeground },
  filingValue: { margin: 0, fontSize: 14, lineHeight: 1.55, overflowWrap: 'anywhere' },
  filingFiles: { display: 'flex', flexDirection: 'column', gap: 4 },
  previewQuiet: { color: tokens.mutedForeground },
})

/** the filing being judged, beside the form that judges it */
export function FiledValues({
  review,
  linked,
  xstyle,
}: {
  xstyle?: stylex.StyleXStyles
  review: ReviewDto
  /** payload key of a filed field -> the determinations that take their value from it */
  linked?: ReadonlyMap<string, readonly string[]>
}) {
  const listJoin = useList()
  const words = { yes: m.recognition_yes(), no: m.recognition_no() }
  const record = (review.revision.payload ?? {}) as Record<string, unknown>
  const fields = fieldsOf(review.form.formConfig)
  return (
    <section
      {...stylex.props(styles.filing, xstyle)}
      data-testid="approve-filing"
      aria-label={m.review_payloadTitle()}
    >
      <div {...stylex.props(decideStyles.halfHead, styles.filingHead)}>
        <p {...stylex.props(decideStyles.halfTitle)}>{m.review_payloadTitle()}</p>
        <span {...stylex.props(decideStyles.spacer)} />
        <p {...stylex.props(decideStyles.halfNote)}>
          {m.entry_versionNo({ no: review.revision.revisionNo })}
        </p>
      </div>
      <FadedScroll ground="inset">
        <dl {...stylex.props(styles.filingList)}>
          {fields.map((field) => {
            const raw = answerOf(record, field.key)
            const ids = field.type === 'attachment' ? idsOf(raw) : []
            const text = displayValueOf(field, raw, words) || valueOf(raw)
            return (
              <div key={field.key} {...stylex.props(styles.filingRow)}>
                <dt {...stylex.props(styles.filingLabel)}>
                  {field.label}
                  {(linked?.get(field.key)?.length ?? 0) > 0 && (
                    <>
                      {' '}
                      <span
                        {...stylex.props(decideStyles.linkTag)}
                        data-testid="filed-linked"
                        data-field={field.key}
                        title={m.review_linkedTo({
                          names: listJoin(linked?.get(field.key) ?? []),
                        })}
                      >
                        {m.review_linkedTag()}
                      </span>
                    </>
                  )}
                </dt>
                <dd {...stylex.props(styles.filingValue)}>
                  {field.type === 'attachment' ? (
                    ids.length === 0 ? (
                      <span {...stylex.props(styles.previewQuiet)}>
                        {m.review_previewNoFiles()}
                      </span>
                    ) : (
                      <span {...stylex.props(styles.filingFiles)}>
                        {ids.map((attachmentId) => (
                          <AttachmentLink
                            key={attachmentId}
                            attachmentId={attachmentId}
                            variant="line"
                          />
                        ))}
                      </span>
                    )
                  ) : text === '' ? (
                    '–'
                  ) : (
                    text
                  )}
                </dd>
              </div>
            )
          })}
          {review.revision.note !== null && review.revision.note !== '' && (
            <div {...stylex.props(styles.filingRow)}>
              <dt {...stylex.props(styles.filingLabel)}>{m.entry_note()}</dt>
              <dd {...stylex.props(styles.filingValue)}>{review.revision.note}</dd>
            </div>
          )}
        </dl>
      </FadedScroll>
    </section>
  )
}
