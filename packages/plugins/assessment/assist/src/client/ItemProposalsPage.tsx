'use client'
import { assertNever, useLocale } from '@qualy/web-i18n'
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@qualy/web-runtime/query'
import {
  PageLink,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  usePageRouteParams,
} from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { AsyncSection, Field } from '@qualy/ui/admin'
import { Card, CardEmpty, CardHead, CardHint, Screen, Status } from '@qualy/ui/screen'
import { Badge } from '@qualy/ui/badge'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { NativeSelect } from '@qualy/ui/native-select'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { assistApi } from './api.ts'
import * as m from '#messages'

// Questions drafted from the rules, for whoever runs the round. A piece of
// the rules goes in - pasted, or a picture of a table - and each question the
// model saw comes back as a draft that says what it rests on, what it could
// not settle, and whether the item editor would take it. Nothing becomes a
// question until somebody adopts it, and an adopted draft is a draft
// question in the editor, published there like any other.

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
  grid: {
    display: 'grid',
    gap: 12,
    gridTemplateColumns: {
      default: 'repeat(3, minmax(0, 1fr))',
      '@media (max-width: 899.98px)': 'minmax(0, 1fr)',
    },
  },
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

type Options = {
  readonly groups: readonly { readonly id: string; readonly name: string }[]
  readonly policySources: readonly { readonly id: string; readonly title: string }[]
}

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
  options,
  onChanged,
}: {
  batchId: string
  candidate: Candidate
  options: Options
  onChanged: () => void
}) {
  const api = useApi(assistApi)
  const p = candidate.proposal
  const [title, setTitle] = useState(p.title)
  const [value, setValue] = useState(p.scoring.value ?? '')
  const [maxEntries, setMaxEntries] = useState(p.maxEntries === null ? '' : String(p.maxEntries))
  const [aggregator, setAggregator] = useState(p.aggregator)
  const [group, setGroup] = useState(candidate.scoreGroupId ?? '')
  const [policy, setPolicy] = useState(candidate.policyItemId ?? '')
  // one key per attempt to adopt, kept across retries so a lost answer is
  // asked for again rather than adopted twice
  const key = useRef<string | null>(null)
  const edited =
    title !== p.title ||
    value !== (p.scoring.value ?? '') ||
    maxEntries !== (p.maxEntries === null ? '' : String(p.maxEntries)) ||
    aggregator !== p.aggregator ||
    group !== (candidate.scoreGroupId ?? '') ||
    policy !== (candidate.policyItemId ?? '')

  const revise = useApiMutation({
    mutationFn: () =>
      api.assist.reviseItemCandidate({
        params: { candidateId: candidate.id },
        payload: {
          expectedRevision: candidate.revision,
          proposal: {
            ...p,
            title: title.trim() === '' ? p.title : title.trim(),
            maxEntries: maxEntries === '' ? null : Math.max(1, Math.trunc(Number(maxEntries))),
            aggregator,
            scoring:
              p.scoring.kind === 'fixed'
                ? { ...p.scoring, value: value.trim() === '' ? null : value.trim() }
                : p.scoring,
          },
          scoreGroupId: group === '' ? null : group,
          policyItemId: policy === '' ? null : policy,
        },
      }),
    onSuccess: () => toast.success(m.candidate_saved()),
    onError: (error) => {
      switch (error._tag) {
        case 'ASSIST_CANDIDATE_CHANGED':
          toast.error(m.error_changed())
          return
        case 'ASSIST_CANDIDATE_NOT_FOUND':
          toast.error(m.error_candidateGone())
          return
        case 'ASSESSMENT_BATCH_NOT_FOUND':
          toast.error(m.error_candidateGone())
          return
        default:
          assertNever(error)
      }
    },
    onSettled: onChanged,
  })

  const adopt = useApiMutation({
    mutationFn: () => {
      key.current ??= crypto.randomUUID()
      return api.assist.adoptItemCandidate({
        params: { candidateId: candidate.id },
        payload: { revision: candidate.revision, idempotencyKey: key.current },
      })
    },
    onSuccess: (result) => {
      key.current = null
      if (result.itemState === 'openable') {
        toast.success(m.candidate_adopted())
      } else if (result.itemState === 'deleted') {
        toast.info(m.candidate_adoptedDeleted())
      } else {
        toast.info(m.candidate_adoptedUnavailable())
      }
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSIST_CANDIDATE_CHANGED':
          key.current = null
          toast.error(m.error_changed())
          return
        case 'ASSIST_CANDIDATE_ALREADY_ADOPTED':
          key.current = null
          toast.error(m.error_alreadyAdopted())
          return
        case 'ASSIST_IDEMPOTENCY_KEY_REUSED':
          key.current = null
          toast.error(m.error_idempotencyReused())
          return
        case 'ASSIST_CANDIDATE_NOT_ADOPTABLE':
        case 'ASSESSMENT_ITEM_CONFIG_INVALID':
          key.current = null
          toast.error(m.error_notAdoptable())
          return
        case 'ASSIST_CANDIDATE_NOT_FOUND':
        case 'ASSESSMENT_BATCH_NOT_FOUND':
          toast.error(m.error_candidateGone())
          return
        case 'ASSIST_UNAVAILABLE':
          toast.error(m.failure_switch())
          return
        case 'ASSESSMENT_BATCH_READ_ONLY':
          toast.error(m.error_readOnly())
          return
        default:
          assertNever(error)
      }
    },
    onSettled: onChanged,
  })

  return (
    <div {...stylex.props(styles.candidate)} data-testid="assist-candidate">
      <div {...stylex.props(styles.row)}>
        <h3 {...stylex.props(styles.title)}>{p.title}</h3>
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
      </div>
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
      {p.references.map((reference) => (
        <p key={reference.clause + reference.quote} {...stylex.props(styles.quote)}>
          {reference.clause}　{reference.quote}
        </p>
      ))}
      {p.unresolved.length > 0 && (
        <ul {...stylex.props(styles.list)} data-testid="assist-unresolved">
          {p.unresolved.map((one) => (
            <li key={one.topic}>
              {one.blocking ? m.candidate_blocking({ topic: one.topic }) : one.topic}：{one.detail}
            </li>
          ))}
        </ul>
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
      {candidate.adoption !== null ? (
        <div {...stylex.props(styles.actions)}>
          {candidate.adoption.itemState === 'openable' ? (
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
          )}
        </div>
      ) : (
        <>
          <div {...stylex.props(styles.grid)}>
            <Field label={m.field_title()}>
              {(id) => (
                <Input
                  id={id}
                  value={title}
                  maxLength={60}
                  onChange={(event) => setTitle(event.currentTarget.value)}
                />
              )}
            </Field>
            {p.scoring.kind === 'fixed' && (
              <Field label={m.field_value()}>
                {(id) => (
                  <Input
                    id={id}
                    value={value}
                    inputMode="decimal"
                    onChange={(event) => setValue(event.currentTarget.value)}
                  />
                )}
              </Field>
            )}
            <Field label={m.field_maxEntries()} hint={m.field_maxEntriesHint()}>
              {(id) => (
                <Input
                  id={id}
                  value={maxEntries}
                  inputMode="numeric"
                  onChange={(event) => setMaxEntries(event.currentTarget.value.replace(/\D/g, ''))}
                />
              )}
            </Field>
            <Field label={m.field_aggregator()}>
              {(id) => (
                <NativeSelect
                  id={id}
                  value={aggregator}
                  onChange={(event) => setAggregator(event.currentTarget.value as 'sum' | 'max')}
                >
                  <option value="sum">{m.candidate_sum()}</option>
                  <option value="max">{m.candidate_max()}</option>
                </NativeSelect>
              )}
            </Field>
            <Field label={m.field_group()}>
              {(id) => (
                <NativeSelect
                  id={id}
                  value={group}
                  onChange={(event) => setGroup(event.currentTarget.value)}
                >
                  <option value="">{m.field_choose()}</option>
                  {options.groups.map((one) => (
                    <option key={one.id} value={one.id}>
                      {one.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label={m.field_policy()} hint={m.field_policyHint()}>
              {(id) => (
                <NativeSelect
                  id={id}
                  value={policy}
                  onChange={(event) => setPolicy(event.currentTarget.value)}
                >
                  <option value="">{m.field_choose()}</option>
                  {options.policySources.map((one) => (
                    <option key={one.id} value={one.id}>
                      {one.title}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          </div>
          <div {...stylex.props(styles.actions)}>
            <Button
              variant="outline"
              disabled={!edited || revise.isPending}
              onClick={() => revise.mutate()}
            >
              {m.candidate_save()}
            </Button>
            <Button
              disabled={
                edited ||
                adopt.isPending ||
                candidate.level === 'blocked' ||
                candidate.level === 'check-failed'
              }
              onClick={() => adopt.mutate()}
            >
              {m.candidate_adopt()}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

export default function ItemProposalsPage() {
  const { batchId } = usePageRouteParams('batchId')
  const query = useApiQuery(assistApi)
  const api = useApi(assistApi)
  const failures = useLoadFailure()
  const locale = useLocale()
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<'text' | 'image'>('text')
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [selected, setSelected] = useState<string | null>(null)

  const list = useQuery(
    query.assist.listItemProposals.queryOptions({ params: { batchId }, query: {} }),
  )
  const runs = list.data?.items ?? []
  const chosen = selected ?? runs[0]?.id ?? null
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
                  onClick={() => setSelected(run.id)}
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
                  options={detail.data.options}
                  onChanged={() => void refresh()}
                />
              ))}
            </div>
          </Card>
        )}
      </div>
    </Screen>
  )
}
