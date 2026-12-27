import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OtherClaimFiles } from '../../../attachment/contexts.ts'
import { assessmentApi } from '../../api.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { Long } from '../../claims/Long.tsx'
import { points } from '../../claims/words.ts'
import { AttachmentScope } from '../../entry/AttachmentScope.tsx'
import { answerOf, displayValueOf, fieldsOf } from '../../entry/model.ts'
import type { OtherFilingDto } from '../dto.ts'
import { OTHER_STATE_WORD } from './other-words.ts'
import { numbered } from './papers.ts'
import { PaperKey, PaperView } from './PaperPane.tsx'
import { showPaper } from './show-paper.ts'
import { FiledOutline } from '../../outline/FaceOutline.tsx'
import * as m from '#messages'

// Another claim of the same person, whole, where the papers lie: what was
// filed and what came with it, for the two to be read against each other.

const styles = stylex.create({
  body: { padding: 18, paddingBlockEnd: 28 },
  card: {
    marginBlockEnd: 16,
    paddingBlockStart: 6,
    paddingBlockEnd: 8,
    paddingInline: 18,
    borderRadius: 8,
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation1,
  },
  list: { margin: 0 },
  filed: {
    marginBlockStart: 4,
    paddingBlockStart: 4,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  line: { display: 'flex', gap: 16, paddingBlock: 6 },
  name: {
    width: { default: 112, [breakpoints.phone]: 92 },
    flexShrink: 0,
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  says: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 8,
    margin: 0,
    flexGrow: 1,
    flexBasis: '0%',
    overflowWrap: 'anywhere',
  },
  answer: { fontWeight: 500 },
  none: { fontWeight: 400, color: tokens.mutedForeground },
  twice: {
    display: 'flex',
    flexShrink: 0,
    minHeight: { default: 50, [breakpoints.phone]: 64 },
    alignItems: 'center',
    gap: 12,
    paddingInlineStart: 18,
    paddingInlineEnd: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  twiceSays: { minWidth: 0, color: tokens.surfaceMutedForeground },
  twiceKey: {
    height: { default: 34, [breakpoints.phone]: 44 },
    flexShrink: 0,
    marginInlineStart: 'auto',
  },
})

/** what its card says of it before what was filed */
function Line({ name, children, answer }: { name: string; children: ReactNode; answer?: boolean }) {
  return (
    <div {...stylex.props(styles.line)}>
      <dt {...stylex.props(styles.name)}>{name}</dt>
      <dd {...stylex.props(styles.says, answer === true && styles.answer)}>{children}</dd>
    </div>
  )
}

function useOtherFiling(instanceId: string, entryId: string | null) {
  const query = useApiQuery(assessmentApi)
  return useQuery({
    ...query.assessment.getOtherClaim.queryOptions({
      params: { instanceId, entryId: entryId ?? '' },
    }),
    enabled: entryId !== null,
    placeholderData: undefined,
  })
}

function Filing({
  claim,
  instanceId,
  batchName,
}: {
  claim: OtherFilingDto
  instanceId: string
  batchName: string
}) {
  const when = useWhen()
  const payload = (claim.payload ?? {}) as Record<string, unknown>
  const words = { yes: m.recognition_yes(), no: m.recognition_no() }
  const fields = fieldsOf(claim.form.formConfig)
  const filesOf = (key: string): readonly string[] => {
    const held = answerOf(payload, key)
    return Array.isArray(held) ? held.map(String) : []
  }
  // every file under the field it answers: they may come from several, and
  // below they lie one after the other
  const papers = numbered([
    ...fields.flatMap((field) =>
      field.type === 'attachment'
        ? filesOf(field.key).map((id) => ({ id, added: false, of: field.label }))
        : [],
    ),
    ...claim.later.flatMap(({ label, files }) =>
      files.map((id) => ({ id, added: true, of: label })),
    ),
    ...claim.files.map(({ id, added }) => ({ id, added, of: null })),
  ]).filter(({ id }) => claim.files.some((file) => file.id === id))
  const keysOf = (ids: readonly string[]) =>
    papers
      .filter(({ id }) => ids.includes(id))
      .map(({ id, n }) => (
        <PaperKey key={id} id={id} n={n} onPick={() => showPaper(n, 'other-papers')} />
      ))
  const said = fields.flatMap(
    (field): readonly { key: string; name: string; says: ReactNode }[] => {
      const line = { key: field.key, name: field.label }
      if (field.type === 'attachment') {
        const keys = keysOf(filesOf(field.key))
        return keys.length === 0 ? [] : [{ ...line, says: keys }]
      }
      const says = displayValueOf(field, answerOf(payload, field.key), words)
      return says === '' ? [] : [{ ...line, says: <Long text={says} lines={6} room={24} /> }]
    },
  )
  return (
    <AttachmentScope
      files={claim.files}
      context={OtherClaimFiles.at({ instanceId, entryId: claim.entryId })}
    >
      <div {...stylex.props(styles.card)}>
        <dl {...stylex.props(styles.list)}>
          <Line name={m.bench_otherBatch()}>{claim.batch?.name ?? batchName}</Line>
          <Line name={m.queue_item()}>{claim.itemTitle}</Line>
          <Line name={m.queue_filed()}>{when.moment(Date.parse(claim.submittedAt))}</Line>
          <Line name={m.bench_otherState()}>
            {OTHER_STATE_WORD[claim.state]()}
            {claim.worth !== null && `　${m.entries_points({ value: points(claim.worth) })}`}
          </Line>
        </dl>
        <dl {...stylex.props(styles.list, styles.filed)}>
          {said.map(({ key, name, says }) => (
            <Line key={key} name={name} answer>
              {says}
            </Line>
          ))}
          {claim.note !== null && claim.note !== '' && (
            <Line name={m.entry_note()} answer>
              <Long text={claim.note} lines={6} room={24} />
            </Line>
          )}
        </dl>
        {claim.later.length > 0 && (
          <dl data-testid="other-later" {...stylex.props(styles.list, styles.filed)}>
            <Line name={m.bench_later()}>{null}</Line>
            {claim.later.map(({ label, text, files }, index) => {
              const keys = keysOf(files)
              return (
                <Line key={index} name={label} answer>
                  {keys.length > 0 ? (
                    keys
                  ) : text === null || text === '' ? (
                    <span {...stylex.props(styles.none)}>
                      {(text === null ? m.bench_noFiles : m.claims_blank)()}
                    </span>
                  ) : (
                    <Long text={text} lines={6} room={24} />
                  )}
                </Line>
              )
            })}
          </dl>
        )}
      </div>
      {papers.map(({ id, n, of, added }) => (
        <PaperView
          key={id}
          id={id}
          n={n}
          of={of}
          added={added}
          same={claim.files.some((file) => file.id === id && file.same)}
        />
      ))}
    </AttachmentScope>
  )
}

export function OtherReader({
  instanceId,
  entryId,
  batchName,
}: {
  instanceId: string
  entryId: string
  batchName: string
}) {
  const failures = useLoadFailure()
  const other = useOtherFiling(instanceId, entryId)
  return (
    <div data-testid="other-reader" {...stylex.props(styles.body)}>
      <AsyncSection
        pending={other.isPending && !other.isError}
        error={other.isError && other.data === undefined ? failures.of(other.error) : null}
        retrying={other.isFetching}
        headingLevel={3}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void other.refetch()}
        skeleton={<FiledOutline />}
      >
        {other.data !== undefined && (
          <Filing claim={other.data.claim} instanceId={instanceId} batchName={batchName} />
        )}
      </AsyncSection>
    </div>
  )
}

/** what to do where it turns out to be the same activity again */
export function SameAgain({ onRefuse }: { onRefuse: () => void }) {
  return (
    <div {...stylex.props(styles.twice)}>
      <span {...stylex.props(styles.twiceSays)}>{m.bench_ifSame()}</span>
      <Button
        variant="outline"
        data-testid="refuse-duplicate"
        onClick={onRefuse}
        className={stylex.props(styles.twiceKey).className}
      >
        {m.bench_ifSameRefuse()}
      </Button>
    </div>
  )
}
