'use client'

import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { formatPlatformFailure, isUseCaseApiFailure } from '@qualy/web-i18n'
import { useQuery } from '@qualy/web-runtime/query'
import {
  PageLink,
  useApi,
  useApiQuery,
  useHandlePlatformFailure,
  useRunApi,
} from '@qualy/web-runtime'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type {
  ExternalDraftLiveState,
  ExternalDraftPatch,
  ExternalDraftSaveResult,
  ExternalPolicyDecision,
  ExternalPolicyQuestion,
  ItemDraftSourceContext,
} from '@qualy/plugin-assessment/surfaces'
import { assistApi } from './api.ts'
import * as m from '#messages'

// Bridges an AI-drafted question candidate into the assessment item editor.
//
// In `load` phase this resolves the initial candidate once, freezes its
// baseline revision for the active editing session, and provides an atomic save
// callback backed by `adoptItemCandidate`. Subsequent background refetches
// (such as after a 409 invalidation or window focus) report non-destructive
// session conflicts via `onSessionConflict` instead of tearing down the editor.
//
// In `banner` phase it renders from the frozen initial candidate snapshot:
// rule citations, non-blocking per-filing verification hints, and concrete
// config-bound policy controls that mutate the live editor draft rather than
// relying on formalistic checkboxes or AI prefilled defaults.

const PREFIX = 'assist:'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const parseSourceKey = (sourceKey: string): { candidateId: string } | null => {
  if (!sourceKey.startsWith(PREFIX)) return null
  const rest = sourceKey.slice(PREFIX.length)
  const [candidateId] = rest.split(':')
  if (candidateId === undefined || !UUID_RE.test(candidateId)) return null
  return { candidateId }
}

const styles = stylex.create({
  banner: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    paddingInline: 16,
    paddingBlock: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.surfaceInset,
  },
  head: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: { margin: 0, fontSize: 13.5, fontWeight: 600, color: tokens.foreground },
  sectionLabel: { margin: 0, fontSize: 12, fontWeight: 600, color: tokens.mutedForeground },
  quote: {
    margin: 0,
    paddingInlineStart: 10,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    fontSize: 12.5,
    lineHeight: 1.6,
    color: tokens.mutedForeground,
  },
  list: {
    margin: 0,
    paddingInlineStart: 18,
    fontSize: 12.5,
    lineHeight: 1.6,
    color: tokens.foreground,
  },
  policyBlock: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.background,
  },
  policyCard: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    paddingTop: 8,
    borderTopWidth: { default: 1, ':first-of-type': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  policyHeader: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  policyTopic: { margin: 0, fontSize: 13, fontWeight: 600, color: tokens.foreground },
  policyDetail: { margin: 0, fontSize: 12.5, lineHeight: 1.5, color: tokens.foreground },
  policyHint: { margin: 0, fontSize: 12, color: tokens.mutedForeground },
  policyStatusPending: { fontSize: 12, fontWeight: 500, color: tokens.warningForeground },
  policyStatusSettled: { fontSize: 12, fontWeight: 500, color: tokens.foreground },
  policyStatusBlocked: { fontSize: 12, fontWeight: 500, color: tokens.danger },
  optionRow: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  scoreInput: { width: 112 },
})

export default function ItemDraftSourceBridge({ context }: { context: ItemDraftSourceContext }) {
  const parsed = parseSourceKey(context.sourceKey)
  if (parsed === null) return null
  return <AssistDraftLoader context={context} candidateId={parsed.candidateId} />
}

function FixedScoreDecisionRow({
  question,
  initialValue,
  activeValue,
  disabled,
  onApply,
}: {
  question: ExternalPolicyQuestion
  initialValue: string
  activeValue: string | null
  disabled: boolean
  onApply: (value: string) => void
}) {
  const [typed, setTyped] = useState(initialValue)
  return (
    <div {...stylex.props(styles.optionRow)}>
      <Input
        aria-label={`${m.editor_policyFixedLabel()} (${question.topic})`}
        wrapperXstyle={styles.scoreInput}
        value={typed}
        disabled={disabled}
        onChange={(event) => setTyped(event.target.value)}
      />
      <Button
        size="sm"
        variant={activeValue !== null && activeValue === typed.trim() ? 'default' : 'outline'}
        disabled={disabled || typed.trim() === ''}
        data-testid={`policy-fixed-apply-${question.id}`}
        onClick={() => onApply(typed.trim())}
      >
        {m.editor_policyFixedApply()}
      </Button>
    </div>
  )
}

function AssistDraftLoader({
  context,
  candidateId,
}: {
  context: ItemDraftSourceContext
  candidateId: string
}) {
  const {
    batchId,
    sourceKey,
    phase,
    onReady,
    onError,
    onSessionConflict,
    groups,
    liveDraft,
    policyDecisions,
    onApplyPolicyDecision,
    disabled = false,
  } = context

  const query = useApiQuery(assistApi)
  const api = useApi(assistApi)
  const run = useRunApi()
  const handlePlatformFailure = useHandlePlatformFailure()
  const queryClient = useQueryClient()

  // One idempotency key per adoption attempt; retained across transient retries
  // and rotated on key-reuse / conflict / validation failures without auto-resubmitting.
  const keyRef = useRef<string | null>(null)
  const reportedKeyRef = useRef<string | null>(null)
  const frozenLoadRef = useRef<{
    readonly sourceKey: string
    readonly candidateId: string
    readonly baseRevision: number
  } | null>(null)

  const detail = useQuery({
    ...query.assist.getItemCandidate.queryOptions({ params: { candidateId } }),
    retry: false,
  })

  type LoadedDetail = NonNullable<typeof detail.data>
  const [frozenBanner, setFrozenBanner] = useState<{
    readonly sourceKey: string
    readonly data: LoadedDetail
  } | null>(null)

  useEffect(() => {
    keyRef.current = null
    reportedKeyRef.current = null
    frozenLoadRef.current = null
  }, [sourceKey])

  useEffect(() => {
    if (phase !== 'banner' || detail.data === undefined) return
    setFrozenBanner((current) =>
      current?.sourceKey === sourceKey ? current : { sourceKey, data: detail.data },
    )
  }, [phase, sourceKey, detail.data])

  useEffect(() => {
    if (phase !== 'load') return
    const frozen = frozenLoadRef.current?.sourceKey === sourceKey ? frozenLoadRef.current : null

    // Once the editing session is live, background refetches must NEVER call
    // `onError` or replace the baseline seed; only surface non-destructive conflicts.
    if (frozen !== null) {
      const loaded = detail.data
      if (loaded === undefined) return
      const cand = loaded.candidate
      if (cand.adoption !== null) {
        const marker = `${sourceKey}:session-adopted:${cand.adoption.itemId}:${cand.adoption.itemState}`
        if (reportedKeyRef.current === marker) return
        reportedKeyRef.current = marker
        onSessionConflict?.({
          message:
            cand.adoption.itemState === 'deleted'
              ? m.error_alreadyAdoptedDeleted()
              : cand.adoption.itemState === 'unavailable'
                ? m.candidate_adoptedUnavailable()
                : m.error_alreadyAdopted(),
          existingItemId: cand.adoption.itemId,
          existingItemOpenable: cand.adoption.itemState === 'openable',
        })
        return
      }
      if (cand.revision !== frozen.baseRevision) {
        const marker = `${sourceKey}:session-changed:${cand.revision}`
        if (reportedKeyRef.current === marker) return
        reportedKeyRef.current = marker
        onSessionConflict?.({
          message: m.error_changed(),
          existingItemId: null,
          existingItemOpenable: false,
        })
      }
      return
    }

    if (detail.isError) {
      if (reportedKeyRef.current === `${sourceKey}:error`) return
      reportedKeyRef.current = `${sourceKey}:error`
      const err = detail.error as { _tag?: string } | null
      const message =
        err?._tag === 'ASSIST_CANDIDATE_NOT_FOUND' || err?._tag === 'ASSESSMENT_BATCH_NOT_FOUND'
          ? m.error_candidateGone()
          : formatPlatformFailure(detail.error)
      onError({ message })
      return
    }
    const loaded = detail.data
    if (loaded === undefined) return
    const cand = loaded.candidate
    if (cand.adoption !== null) {
      const marker = `${sourceKey}:adopted:${cand.adoption.itemId}:${cand.adoption.itemState}`
      if (reportedKeyRef.current === marker) return
      reportedKeyRef.current = marker
      onError({
        message:
          cand.adoption.itemState === 'deleted'
            ? m.candidate_adoptedDeleted()
            : cand.adoption.itemState === 'unavailable'
              ? m.candidate_adoptedUnavailable()
              : m.editor_alreadyAdopted(),
        existingItemId: cand.adoption.itemId,
        existingItemOpenable: cand.adoption.itemState === 'openable',
      })
      return
    }
    if (cand.blockers.length > 0) {
      const marker = `${sourceKey}:blocked`
      if (reportedKeyRef.current === marker) return
      reportedKeyRef.current = marker
      onError({ message: m.error_notAdoptable() })
      return
    }
    const readyMarker = `${sourceKey}:ready:${cand.revision}`
    if (reportedKeyRef.current === readyMarker) return
    reportedKeyRef.current = readyMarker
    const baseRevision = cand.revision
    frozenLoadRef.current = { sourceKey, candidateId: cand.id, baseRevision }

    const p = cand.proposal
    onReady({
      sourceKey,
      title: p.title,
      description: p.description,
      scoreGroupId: cand.scoreGroupId,
      channel: p.channel,
      maxEntries: p.maxEntries,
      aggregator: p.aggregator,
      fixedValue: p.scoring.kind === 'fixed' ? p.scoring.value : null,
      fields: p.fields,
      policyQuestions: cand.policyQuestions,
      saveDraft: async (payload): Promise<ExternalDraftSaveResult> => {
        keyRef.current ??= crypto.randomUUID()
        try {
          const result = await run(
            api.assist.adoptItemCandidate({
              params: { candidateId: cand.id },
              payload: {
                revision: baseRevision,
                idempotencyKey: keyRef.current,
                item: {
                  itemType: payload.itemType,
                  title: payload.title,
                  scoreGroupId: payload.scoreGroupId,
                  maxEntries: payload.maxEntries,
                  config: payload.config,
                },
                ...(payload.policyDecisions !== undefined
                  ? { policyDecisions: payload.policyDecisions }
                  : {}),
              },
            }),
          )
          keyRef.current = null
          void queryClient.invalidateQueries({ queryKey: query.assist.key() })
          if (result.itemState !== 'openable') {
            return {
              ok: false,
              kind: 'conflict',
              message:
                result.itemState === 'deleted'
                  ? m.candidate_adoptedDeleted()
                  : m.candidate_adoptedUnavailable(),
              existingItemId: result.itemId,
              existingItemOpenable: false,
            }
          }
          return { ok: true, itemId: result.itemId, item: result.item }
        } catch (error) {
          if (!isUseCaseApiFailure(error)) {
            // Keep keyRef.current across transient / platform failures so retry is idempotent
            handlePlatformFailure(error)
            return { ok: false, kind: 'error', message: formatPlatformFailure(error) }
          }
          const tagged = error as
            | {
                readonly _tag: 'ASSIST_CANDIDATE_ALREADY_ADOPTED'
                readonly itemId: string
                readonly itemState: 'openable' | 'deleted' | 'unavailable'
              }
            | { readonly _tag: 'ASSIST_CANDIDATE_CHANGED' }
            | { readonly _tag: 'ASSIST_IDEMPOTENCY_KEY_REUSED' }
            | {
                readonly _tag: 'ASSESSMENT_ITEM_CONFIG_INVALID'
                readonly issues: readonly { readonly path: string; readonly reason: string }[]
              }
            | { readonly _tag: 'ASSIST_CANDIDATE_NOT_ADOPTABLE' }
            | { readonly _tag: 'ASSIST_CANDIDATE_NOT_FOUND' }
            | { readonly _tag: 'ASSESSMENT_BATCH_NOT_FOUND' }
            | { readonly _tag: 'ASSIST_UNAVAILABLE' }
            | { readonly _tag: 'ASSESSMENT_BATCH_READ_ONLY' }
          switch (tagged._tag) {
            case 'ASSIST_CANDIDATE_ALREADY_ADOPTED':
              keyRef.current = null
              void queryClient.invalidateQueries({ queryKey: query.assist.key() })
              return {
                ok: false,
                kind: 'conflict',
                message:
                  tagged.itemState === 'deleted'
                    ? m.error_alreadyAdoptedDeleted()
                    : m.error_alreadyAdopted(),
                existingItemId: tagged.itemId,
                existingItemOpenable: tagged.itemState === 'openable',
              }
            case 'ASSIST_CANDIDATE_CHANGED':
              keyRef.current = null
              void queryClient.invalidateQueries({ queryKey: query.assist.key() })
              return {
                ok: false,
                kind: 'conflict',
                message: m.error_changed(),
                existingItemId: null,
                existingItemOpenable: false,
              }
            case 'ASSIST_IDEMPOTENCY_KEY_REUSED':
              keyRef.current = null
              return { ok: false, kind: 'error', message: m.error_idempotencyReused() }
            case 'ASSESSMENT_ITEM_CONFIG_INVALID':
              keyRef.current = null
              return { ok: false, kind: 'config-invalid', issues: tagged.issues }
            case 'ASSIST_CANDIDATE_NOT_ADOPTABLE':
              keyRef.current = null
              return { ok: false, kind: 'error', message: m.error_notAdoptable() }
            case 'ASSIST_CANDIDATE_NOT_FOUND':
            case 'ASSESSMENT_BATCH_NOT_FOUND':
              keyRef.current = null
              return { ok: false, kind: 'error', message: m.error_candidateGone() }
            case 'ASSIST_UNAVAILABLE':
              return { ok: false, kind: 'error', message: m.failure_switch() }
            case 'ASSESSMENT_BATCH_READ_ONLY':
              return { ok: false, kind: 'error', message: m.error_readOnly() }
            default:
              return { ok: false, kind: 'error', message: formatPlatformFailure(error) }
          }
        }
      },
    })
  }, [
    phase,
    sourceKey,
    detail.isError,
    detail.error,
    detail.data,
    api,
    run,
    handlePlatformFailure,
    queryClient,
    query.assist,
    onReady,
    onError,
    onSessionConflict,
  ])

  const activeBanner =
    phase === 'banner'
      ? frozenBanner?.sourceKey === sourceKey
        ? frozenBanner.data
        : (detail.data ?? null)
      : null
  if (activeBanner === null) return null

  const { run: assistRun, candidate } = activeBanner
  const p = candidate.proposal
  const hints = p.verificationHints ?? []
  const policyQuestions = candidate.policyQuestions
  const nonBlockingNotes = p.unresolved.filter((one) => !one.blocking)
  const decisionMap = new Map((policyDecisions ?? []).map((one) => [one.questionId, one]))

  const apply = (decision: ExternalPolicyDecision, patch: ExternalDraftPatch) => {
    onApplyPolicyDecision?.(decision, patch)
  }

  const entrySuggestion = (proposal: typeof p): string =>
    proposal.maxEntries === 1
      ? m.editor_policyEntrySingle()
      : proposal.aggregator === 'max'
        ? m.editor_policyEntryMultiMax()
        : m.editor_policyEntryMultiSum()

  const entryOptions: readonly {
    readonly choice: 'single-entry' | 'multi-max' | 'multi-sum' | 'multi-top-n'
    readonly label: string
    readonly patch: (draft: ExternalDraftLiveState | undefined) => ExternalDraftPatch
  }[] = [
    {
      choice: 'single-entry',
      label: m.editor_policyEntrySingle(),
      patch: () => ({ maxEntries: '1', folding: 'sum' }),
    },
    {
      choice: 'multi-max',
      label: m.editor_policyEntryMultiMax(),
      patch: () => ({ maxEntries: '', folding: 'max' }),
    },
    {
      choice: 'multi-sum',
      label: m.editor_policyEntryMultiSum(),
      patch: () => ({ maxEntries: '', folding: 'sum' }),
    },
    {
      choice: 'multi-top-n',
      label: m.editor_policyEntryMultiTopN(),
      patch: (draft) => ({
        maxEntries: '',
        folding: 'top-n',
        topN:
          draft !== undefined && Number.isInteger(Number(draft.topN)) && Number(draft.topN) >= 1
            ? draft.topN
            : '2',
      }),
    },
  ]

  const channelOptions: readonly {
    readonly key: string
    readonly label: string
    readonly channels: readonly ('participant' | 'administrative')[]
    readonly patch: ExternalDraftPatch
  }[] = [
    {
      key: 'participant',
      label: m.editor_policyChannelParticipant(),
      channels: ['participant'],
      patch: { participant: true, administrative: false },
    },
    {
      key: 'administrative',
      label: m.editor_policyChannelAdmin(),
      channels: ['administrative'],
      patch: { participant: false, administrative: true },
    },
    {
      key: 'both',
      label: m.editor_policyChannelBoth(),
      channels: ['participant', 'administrative'],
      patch: { participant: true, administrative: true },
    },
  ]

  return (
    <div {...stylex.props(styles.banner)} data-testid="assist-editor-banner">
      <div {...stylex.props(styles.head)}>
        <p {...stylex.props(styles.title)}>
          {m.editor_draftBannerTitle({ revision: candidate.revision })}
        </p>
        <PageLink
          page="assessment-assist/item-proposals"
          params={{ batchId }}
          search={{ run: assistRun.id }}
        >
          {m.editor_viewRun()}
        </PageLink>
      </div>
      {p.references.map((reference) => (
        <p key={reference.clause + reference.quote} {...stylex.props(styles.quote)}>
          {reference.clause}　{reference.quote}
        </p>
      ))}
      {hints.length > 0 && (
        <div data-testid="assist-verification-hints">
          <p {...stylex.props(styles.sectionLabel)}>{m.candidate_verificationHintsTitle()}</p>
          <ul {...stylex.props(styles.list)}>
            {hints.map((hint) => (
              <li key={hint}>{hint}</li>
            ))}
          </ul>
        </div>
      )}
      {policyQuestions.length > 0 && (
        <div {...stylex.props(styles.policyBlock)} data-testid="assist-policy-decisions">
          <p {...stylex.props(styles.sectionLabel)}>{m.editor_policyDecisionsTitle()}</p>
          {policyQuestions.map((question) => {
            const active = decisionMap.get(question.id)
            const settled = active !== undefined
            return (
              <div
                key={question.id}
                {...stylex.props(styles.policyCard)}
                data-testid={`assist-policy-question-${question.id}`}
                data-settled={settled ? 'true' : 'false'}
              >
                <div {...stylex.props(styles.policyHeader)}>
                  <p {...stylex.props(styles.policyTopic)}>{question.topic}</p>
                  <span
                    {...stylex.props(
                      !question.expressible
                        ? styles.policyStatusBlocked
                        : settled
                          ? styles.policyStatusSettled
                          : styles.policyStatusPending,
                    )}
                  >
                    {!question.expressible
                      ? m.editor_policyUnsupported()
                      : settled
                        ? m.editor_policySettled()
                        : m.editor_policyPending()}
                  </span>
                </div>
                <p {...stylex.props(styles.policyDetail)}>{question.detail}</p>
                {question.kind === 'entry-policy' && (
                  <>
                    <p {...stylex.props(styles.policyHint)}>
                      {m.editor_policySuggestion({ suggestion: entrySuggestion(p) })}
                    </p>
                    <div {...stylex.props(styles.optionRow)}>
                      {entryOptions.map((option) => {
                        const selected =
                          active?.kind === 'entry-policy' && active.choice === option.choice
                        return (
                          <Button
                            key={option.choice}
                            size="sm"
                            variant={selected ? 'default' : 'outline'}
                            aria-pressed={selected}
                            disabled={disabled}
                            data-testid={`policy-option-${question.id}-${option.choice}`}
                            onClick={() =>
                              apply(
                                {
                                  questionId: question.id,
                                  kind: 'entry-policy',
                                  choice: option.choice,
                                },
                                option.patch(liveDraft),
                              )
                            }
                          >
                            {option.label}
                          </Button>
                        )
                      })}
                    </div>
                  </>
                )}
                {question.kind === 'score-group' && groups !== undefined && groups.length > 0 && (
                  <div {...stylex.props(styles.optionRow)}>
                    {groups.map((group) => {
                      const selected =
                        active?.kind === 'score-group' && active.scoreGroupId === group.id
                      return (
                        <Button
                          key={group.id}
                          size="sm"
                          variant={selected ? 'default' : 'outline'}
                          aria-pressed={selected}
                          disabled={disabled}
                          data-testid={`policy-group-${question.id}-${group.id}`}
                          onClick={() =>
                            apply(
                              {
                                questionId: question.id,
                                kind: 'score-group',
                                scoreGroupId: group.id,
                              },
                              { scoreGroupId: group.id },
                            )
                          }
                        >
                          {group.name}
                        </Button>
                      )
                    })}
                  </div>
                )}
                {question.kind === 'entry-channel' && (
                  <div {...stylex.props(styles.optionRow)}>
                    {channelOptions.map((option) => {
                      const selected =
                        active?.kind === 'entry-channel' &&
                        [...active.channels].sort().join(',') ===
                          [...option.channels].sort().join(',')
                      return (
                        <Button
                          key={option.key}
                          size="sm"
                          variant={selected ? 'default' : 'outline'}
                          aria-pressed={selected}
                          disabled={disabled}
                          data-testid={`policy-channel-${question.id}-${option.key}`}
                          onClick={() =>
                            apply(
                              {
                                questionId: question.id,
                                kind: 'entry-channel',
                                channels: option.channels,
                              },
                              option.patch,
                            )
                          }
                        >
                          {option.label}
                        </Button>
                      )
                    })}
                  </div>
                )}
                {question.kind === 'fixed-score' && (
                  <FixedScoreDecisionRow
                    question={question}
                    initialValue={
                      liveDraft?.fixedValue ??
                      (p.scoring.kind === 'fixed' ? (p.scoring.value ?? '') : '')
                    }
                    activeValue={active?.kind === 'fixed-score' ? active.value : null}
                    disabled={disabled}
                    onApply={(value) =>
                      apply(
                        { questionId: question.id, kind: 'fixed-score', value },
                        { fixedValue: value },
                      )
                    }
                  />
                )}
              </div>
            )
          })}
        </div>
      )}
      {nonBlockingNotes.length > 0 && (
        <div data-testid="assist-unresolved-notes">
          <p {...stylex.props(styles.sectionLabel)}>{m.editor_nonBlockingNotesTitle()}</p>
          <ul {...stylex.props(styles.list)}>
            {nonBlockingNotes.map((one, index) => (
              <li key={`${one.topic}-${index}`}>
                {one.topic}：{one.detail}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
