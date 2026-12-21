'use client'
import { assertNever, useLocale } from '@qualy/web-i18n'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@qualy/web-runtime/query'
import {
  PageLink,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
  usePageRouteParams,
} from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { AsyncSection, Field } from '@qualy/ui/admin'
import { Card, CardEmpty, CardHead, CardHint, Screen, Status } from '@qualy/ui/screen'
import { Badge } from '@qualy/ui/badge'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import type { ConfirmedItemSummary } from '../proposal.ts'
import { assistApi } from './api.ts'
import * as m from '#messages'

// Questions drafted from the rules, for whoever runs the round. A piece of
// the rules goes in - pasted, or a picture of a table - and each question the
// model saw comes back as a draft that says what it rests on, what reviewers
// verify per filing, and what open policy points remain. Adopting always hands
// off into the full item editor, where review stages and final settings are
// confirmed and saved in a single transaction as a draft question.

const styles = stylex.create({
  page: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    gap: { default: 20, [breakpoints.phone]: 16 },
  },
  body: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    paddingBlock: 16,
  },
  row: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  actions: { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  quiet: { margin: 0, fontSize: 13, color: tokens.mutedForeground },
  sectionLabel: { margin: 0, fontSize: 12, fontWeight: 600, color: tokens.mutedForeground },
  text: { margin: 0, fontSize: 14, lineHeight: 1.7 },
  title: { margin: 0, fontSize: 15, fontWeight: 600 },
  list: { margin: 0, paddingInlineStart: 18, fontSize: 13, lineHeight: 1.7 },
  quote: {
    margin: 0,
    paddingInlineStart: 10,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  run: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    width: '100%',
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    paddingBlock: 10,
    borderWidth: 0,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    textAlign: 'start',
    fontSize: 14,
    cursor: 'pointer',
  },
  chosen: { backgroundColor: tokens.surfaceMuted },
  candidate: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    paddingBlock: 14,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
})

/** as much of a run read back as the polling needs */
type Detail = { readonly run: { readonly status: string } }

type Proposal = {
  readonly title: string
  readonly description: string | null
  readonly channel: 'participant' | 'administrative'
  readonly maxEntries: number | null
  readonly fields: readonly {
    readonly key: string
    readonly type: 'text' | 'date' | 'integer' | 'decimal' | 'choice' | 'boolean' | 'attachment'
    readonly label: string
    readonly required: boolean
    readonly options: readonly { readonly value: string; readonly label: string }[] | null
    readonly inMaterialRange: boolean | null
    readonly maxCount: number | null
  }[]
  readonly scoring: {
    readonly kind: 'fixed' | 'formula'
    readonly value: string | null
    readonly intent: string | null
  }
  readonly aggregator: 'sum' | 'max'
  readonly groupHint: string | null
  readonly references: readonly { readonly clause: string; readonly quote: string }[]
  readonly verificationHints?: readonly string[]
  readonly unresolved: readonly {
    readonly topic: string
    readonly detail: string
    readonly blocking: boolean
  }[]
}

type Candidate = {
  readonly id: string
  readonly revision: number
  readonly proposal: Proposal
  readonly scoreGroupId: string | null
  readonly policyItemId: string | null
  readonly level: 'blocked' | 'check-failed' | 'needs-review' | 'adoptable' | 'adopted'
  readonly blockers: readonly (
    | 'needs-formula'
    | 'value-missing'
    | 'unresolved-blocking'
    | 'group-required'
    | 'policy-required'
    | 'editor-required'
  )[]
  readonly issues: readonly { readonly path: string; readonly reason: string }[]
  readonly adoption: {
    readonly itemId: string
    readonly itemState: 'openable' | 'deleted' | 'unavailable'
    readonly confirmed: ConfirmedItemSummary | null
  } | null
}

const STEP = {
  queued: m.step_queued,
  reading: m.step_reading,
  generating: m.step_generating,
  repairing: m.step_repairing,
  done: m.step_done,
  failed: m.step_failed,
  cancelled: m.step_cancelled,
} as const

const STATUS = {
  queued: m.status_queued,
  running: m.status_running,
  succeeded: m.status_succeeded,
  failed: m.status_failed,
  cancelled: m.status_cancelled,
} as const

const LEVEL = {
  blocked: m.level_blocked,
  'check-failed': m.level_checkFailed,
  'needs-review': m.level_needsReview,
  adoptable: m.level_adoptable,
  adopted: m.level_adopted,
} as const

const BLOCKER = {
  'needs-formula': m.blocker_needsFormula,
  'value-missing': m.blocker_valueMissing,
  'unresolved-blocking': m.blocker_unresolved,
  'group-required': m.blocker_group,
  'policy-required': m.blocker_policy,
  'editor-required': m.blocker_editor,
} as const

const UNAVAILABLE = {
  'tenant-disabled': m.unavailable_off,
  'needs-confirmation': m.unavailable_confirm,
  unconfigured: m.unavailable_unconfigured,
} as const

/** why a run ended without drafts, in words a reader can act on */
const failureOf = (code: string | null): string => {
  switch (code) {
    case 'tenant-disabled':
    case 'superseded':
    case 'needs-confirmation':
    case 'discarded':
      return m.failure_switch()
    case 'busy':
    case 'rate-limited':
      return m.failure_busy()
    case 'call-budget':
    case 'run-budget':
    case 'tenant-budget':
      return m.failure_budget()
    case 'output-invalid':
      return m.failure_output()
    case 'access-lost':
      return m.failure_access()
    case 'input-rejected':
      return m.failure_input()
    default:
      return m.failure_other()
  }
}

const readAsBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

function CandidateCard({
  batchId,
  candidate,
  groups,
}: {
  batchId: string
  candidate: Candidate
  groups: readonly { readonly id: string; readonly name: string }[]
}) {
  const p = candidate.proposal
  const confirmed = candidate.adoption?.confirmed ?? null
  const displayTitle = confirmed?.title ?? p.title
  const groupId = confirmed?.scoreGroupId ?? candidate.scoreGroupId
  const groupName = groups.find((g) => g.id === groupId)?.name ?? null
  const verificationHints = p.verificationHints ?? []

  return (
    <div {...stylex.props(styles.candidate)} data-testid="assist-candidate">
      <div {...stylex.props(styles.row)}>
        <h3 {...stylex.props(styles.title)}>{displayTitle}</h3>
        <Status
          tone={
            candidate.level === 'adoptable' || candidate.level === 'adopted'
              ? 'ok'
              : candidate.level === 'needs-review'
                ? 'warn'
                : 'bad'
          }
        >
          {LEVEL[candidate.level]()}
        </Status>
        {candidate.revision > 1 && <Badge>{m.candidate_edited()}</Badge>}
        {groupName !== null && <Badge>{groupName}</Badge>}
      </div>
      {confirmed !== null ? (
        <>
          <p {...stylex.props(styles.text)} data-testid="assist-confirmed-summary">
            {confirmed.scoring.kind === 'fixed'
              ? m.candidate_fixed({ value: confirmed.scoring.value })
              : m.candidate_otherScoring({ ref: confirmed.scoring.calculatorRef })}
            {'　'}
            {confirmed.aggregation.kind === 'max'
              ? m.candidate_max()
              : confirmed.aggregation.kind === 'top-n-sum'
                ? m.candidate_topN({ count: confirmed.aggregation.n })
                : confirmed.aggregation.kind === 'sum'
                  ? m.candidate_sum()
                  : confirmed.aggregation.aggregatorRef}
            {confirmed.maxEntries !== null &&
              `　${m.candidate_maxEntries({ count: confirmed.maxEntries })}`}
          </p>
          {confirmed.fields.length > 0 && (
            <p {...stylex.props(styles.quiet)}>
              {m.candidate_fields({
                fields: confirmed.fields
                  .map((field) =>
                    field.required
                      ? field.label
                      : m.candidate_optionalField({ label: field.label }),
                  )
                  .join('、'),
              })}
            </p>
          )}
          {confirmed.title !== p.title && (
            <p {...stylex.props(styles.quiet)}>
              {m.candidate_modelOriginalTitle({ title: p.title })}
            </p>
          )}
        </>
      ) : (
        <>
          {candidate.adoption !== null && (
            <p {...stylex.props(styles.quiet)} data-testid="assist-legacy-summary-unavailable">
              {m.candidate_confirmedUnavailable()}
            </p>
          )}
          <p {...stylex.props(styles.text)}>
            {p.scoring.kind === 'fixed'
              ? m.candidate_fixed({ value: p.scoring.value ?? '—' })
              : m.candidate_formula({ intent: p.scoring.intent ?? '' })}
            {'　'}
            {(p.aggregator === 'max' ? m.candidate_max : m.candidate_sum)()}
            {p.maxEntries !== null && `　${m.candidate_maxEntries({ count: p.maxEntries })}`}
          </p>
          {p.fields.length > 0 && (
            <p {...stylex.props(styles.quiet)}>
              {m.candidate_fields({ fields: p.fields.map((field) => field.label).join('、') })}
            </p>
          )}
        </>
      )}
      {p.references.map((reference) => (
        <p key={reference.clause + reference.quote} {...stylex.props(styles.quote)}>
          {reference.clause}　{reference.quote}
        </p>
      ))}
      {verificationHints.length > 0 && (
        <div data-testid="assist-verification-hints">
          <p {...stylex.props(styles.sectionLabel)}>{m.candidate_verificationHintsTitle()}</p>
          <ul {...stylex.props(styles.list)}>
            {verificationHints.map((hint) => (
              <li key={hint}>{hint}</li>
            ))}
          </ul>
        </div>
      )}
      {p.unresolved.length > 0 && (
        <div data-testid="assist-unresolved">
          <p {...stylex.props(styles.sectionLabel)}>{m.candidate_unresolvedTitle()}</p>
          <ul {...stylex.props(styles.list)}>
            {p.unresolved.map((one) => (
              <li key={one.topic}>
                {one.blocking ? m.candidate_blocking({ topic: one.topic }) : one.topic}：
                {one.detail}
              </li>
            ))}
          </ul>
        </div>
      )}
      {candidate.blockers.length > 0 && (
        <ul {...stylex.props(styles.list)} data-testid="assist-blockers">
          {candidate.blockers.map((blocker) => (
            <li key={blocker}>{BLOCKER[blocker]()}</li>
          ))}
        </ul>
      )}
      {candidate.issues.length > 0 && (
        <p {...stylex.props(styles.quiet)}>
          {m.candidate_issues({ count: candidate.issues.length })}
        </p>
      )}
      <div {...stylex.props(styles.actions)}>
        {candidate.adoption !== null ? (
          candidate.adoption.itemState === 'openable' ? (
            <PageLink
              page="assessment/batch-items"
              params={{ batchId }}
              search={{ question: candidate.adoption.itemId }}
            >
              {m.candidate_open()}
            </PageLink>
          ) : (
            <p {...stylex.props(styles.quiet)} data-testid="assist-adopted-unavailable">
              {candidate.adoption.itemState === 'deleted'
                ? m.candidate_adoptedDeleted()
                : m.candidate_adoptedUnavailable()}
            </p>
          )
        ) : candidate.blockers.length === 0 ? (
          <PageLink
            page="assessment/batch-items"
            params={{ batchId }}
            search={{ draftSource: `assist:${candidate.id}:${candidate.revision}` }}
          >
            {m.candidate_openInEditor()}
          </PageLink>
        ) : null}
      </div>
    </div>
  )
}

export default function ItemProposalsPage() {
  const { batchId } = usePageRouteParams('batchId')
  const [runParam, setRunParam] = usePageQueryState('run', '', { history: 'replace' })
  const query = useApiQuery(assistApi)
  const api = useApi(assistApi)
  const failures = useLoadFailure()
  const locale = useLocale()
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<'text' | 'image'>('text')
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [selected, setSelected] = useState<string | null>(runParam === '' ? null : runParam)

  const list = useQuery(
    query.assist.listItemProposals.queryOptions({ params: { batchId }, query: {} }),
  )
  const runs = list.data?.items ?? []
  const chosen = selected ?? (runParam !== '' ? runParam : null) ?? runs[0]?.id ?? null
  const detail = useQuery({
    ...query.assist.getItemProposal.queryOptions({ params: { runId: chosen ?? '' } }),
    enabled: chosen !== null,
    // read back while the run is still out, and not after
    refetchInterval: (state) => {
      const status = (state.state.data as Detail | undefined)?.run.status
      return status === 'queued' || status === 'running' ? 2000 : false
    },
  })
  const date = new Intl.DateTimeFormat(locale, {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const refresh = () => queryClient.invalidateQueries({ queryKey: query.assist.key() })

  const start = useApiMutation({
    mutationFn: (payload: { text: string } | { image: { mediaType: string; data: string } }) =>
      api.assist.startItemProposal({ params: { batchId }, payload }),
    onSuccess: (run) => {
      setSelected(run.id)
      setRunParam(run.id)
      setText('')
      setFile(null)
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSIST_UNAVAILABLE':
          toast.error(m.failure_switch())
          return
        case 'ASSIST_INPUT_INVALID':
          toast.error(
            error.reason === 'empty'
              ? m.input_empty()
              : error.reason === 'too-long'
                ? m.input_tooLong()
                : m.input_imageInvalid(),
          )
          return
        case 'ASSESSMENT_BATCH_NOT_FOUND':
          toast.error(m.error_candidateGone())
          return
        default:
          assertNever(error)
      }
    },
    onSettled: () => void refresh(),
  })

  const availability = list.data?.availability
  const ready = availability?.state === 'ready'

  return (
    <Screen title={m.page_title()} description={m.page_hint()}>
      <div {...stylex.props(styles.page)} data-testid="item-proposals-page">
        <AsyncSection
          pending={list.isPending}
          error={list.isError ? failures.of(list.error) : null}
          framed
          loadingLabel={m.page_loading()}
          retryLabel={m.page_retry()}
          onRetry={() => void list.refetch()}
        >
          {availability !== undefined && availability.state !== 'ready' ? (
            <Card>
              <CardEmpty>{UNAVAILABLE[availability.state]()}</CardEmpty>
            </Card>
          ) : (
            <Card>
              <CardHead title={m.input_title()} />
              <CardHint>{m.input_hint()}</CardHint>
              <div {...stylex.props(styles.body)}>
                <div {...stylex.props(styles.row)}>
                  <Button
                    size="sm"
                    variant={mode === 'text' ? 'default' : 'outline'}
                    onClick={() => setMode('text')}
                  >
                    {m.input_text()}
                  </Button>
                  {ready && availability.images && (
                    <Button
                      size="sm"
                      variant={mode === 'image' ? 'default' : 'outline'}
                      onClick={() => setMode('image')}
                    >
                      {m.input_image()}
                    </Button>
                  )}
                </div>
                {mode === 'text' ? (
                  <Field label={m.input_text()} hideLabel>
                    {(id) => (
                      <Textarea
                        id={id}
                        value={text}
                        rows={8}
                        maxLength={20_000}
                        placeholder={m.input_placeholder()}
                        onChange={(event) => setText(event.currentTarget.value)}
                      />
                    )}
                  </Field>
                ) : (
                  <Field label={m.input_image()} hint={m.input_imageHint()}>
                    {(id) => (
                      <input
                        id={id}
                        type="file"
                        accept="image/png,image/jpeg"
                        onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)}
                      />
                    )}
                  </Field>
                )}
                <div {...stylex.props(styles.actions)}>
                  <Button
                    disabled={
                      start.isPending || (mode === 'text' ? text.trim() === '' : file === null)
                    }
                    onClick={() => {
                      if (mode === 'text') {
                        start.mutate({ text })
                        return
                      }
                      // the picture is read before the one request that sends it
                      void readAsBase64(file!).then(
                        (data) => start.mutate({ image: { mediaType: file!.type, data } }),
                        () => toast.error(m.input_imageInvalid()),
                      )
                    }}
                  >
                    {m.input_start()}
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </AsyncSection>

        {ready && (
          <Card>
            <CardHead title={m.runs_title()} />
            {runs.length === 0 ? (
              <CardEmpty>{m.runs_empty()}</CardEmpty>
            ) : (
              runs.map((run) => (
                <button
                  key={run.id}
                  type="button"
                  {...stylex.props(styles.run, run.id === chosen && styles.chosen)}
                  onClick={() => {
                    setSelected(run.id)
                    setRunParam(run.id)
                  }}
                >
                  <span>{date.format(new Date(run.createdAt))}</span>
                  <span>{STATUS[run.status]()}</span>
                </button>
              ))
            )}
          </Card>
        )}

        {ready && chosen !== null && detail.data !== undefined && (
          <Card>
            <CardHead title={m.detail_title()} note={STATUS[detail.data.run.status]()} />
            <div {...stylex.props(styles.body)}>
              <p {...stylex.props(styles.quiet)} data-testid="assist-steps">
                {detail.data.run.steps
                  .map((step) =>
                    step.code in STEP ? STEP[step.code as keyof typeof STEP]() : step.code,
                  )
                  .join(' → ')}
              </p>
              {(detail.data.run.status === 'failed' || detail.data.run.status === 'cancelled') && (
                <p {...stylex.props(styles.text)}>{failureOf(detail.data.run.errorCode)}</p>
              )}
              {detail.data.candidates.map((candidate) => (
                <CandidateCard
                  key={`${candidate.id}:${candidate.revision}`}
                  batchId={batchId}
                  candidate={candidate}
                  groups={detail.data.options.groups}
                />
              ))}
            </div>
          </Card>
        )}
      </div>
    </Screen>
  )
}
