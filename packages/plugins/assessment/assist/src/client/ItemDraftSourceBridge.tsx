'use client'

import { useEffect, useRef } from 'react'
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
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type {
  ExternalDraftSaveResult,
  ItemDraftSourceContext,
} from '@qualy/plugin-assessment/surfaces'
import { assistApi } from './api.ts'
import * as m from '#messages'

// Bridges an AI-drafted question candidate into the assessment item editor.
//
// In `load` phase this renders nothing and hands the editor a plain draft seed
// plus a single atomic save callback backed by `adoptItemCandidate`. In
// `banner` phase it reads the same cached candidate and displays the read-only
// rule citations, per-filing verification hints, and open policy notes right
// above the editor tabs.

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
    gap: 8,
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
})

export default function ItemDraftSourceBridge({ context }: { context: ItemDraftSourceContext }) {
  const { batchId, sourceKey, phase, onReady, onError } = context
  const parsed = parseSourceKey(sourceKey)
  if (parsed === null) return null
  return (
    <AssistDraftLoader
      batchId={batchId}
      sourceKey={sourceKey}
      candidateId={parsed.candidateId}
      phase={phase}
      onReady={onReady}
      onError={onError}
    />
  )
}

function AssistDraftLoader({
  batchId,
  sourceKey,
  candidateId,
  phase,
  onReady,
  onError,
}: {
  batchId: string
  sourceKey: string
  candidateId: string
  phase: 'load' | 'banner'
  onReady: ItemDraftSourceContext['onReady']
  onError: ItemDraftSourceContext['onError']
}) {
  const query = useApiQuery(assistApi)
  const api = useApi(assistApi)
  const run = useRunApi()
  const handlePlatformFailure = useHandlePlatformFailure()
  const queryClient = useQueryClient()

  // One idempotency key per adoption attempt; retained across transient retries
  // and rotated on key-reuse / conflict / validation failures without auto-resubmitting.
  const keyRef = useRef<string | null>(null)
  const reportedKeyRef = useRef<string | null>(null)

  const detail = useQuery({
    ...query.assist.getItemCandidate.queryOptions({ params: { candidateId } }),
    retry: false,
  })

  useEffect(() => {
    keyRef.current = null
    reportedKeyRef.current = null
  }, [sourceKey])

  useEffect(() => {
    if (phase !== 'load') return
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
      saveDraft: async (payload): Promise<ExternalDraftSaveResult> => {
        keyRef.current ??= crypto.randomUUID()
        try {
          const result = await run(
            api.assist.adoptItemCandidate({
              params: { candidateId: cand.id },
              payload: {
                revision: cand.revision,
                idempotencyKey: keyRef.current,
                item: {
                  itemType: payload.itemType,
                  title: payload.title,
                  scoreGroupId: payload.scoreGroupId,
                  maxEntries: payload.maxEntries,
                  config: payload.config,
                },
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
              return { ok: false, kind: 'error', message: m.error_changed() }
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
  ])

  if (phase !== 'banner' || detail.data === undefined) return null
  const { run: assistRun, candidate } = detail.data
  const p = candidate.proposal
  const hints = p.verificationHints ?? []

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
      {p.unresolved.length > 0 && (
        <div data-testid="assist-unresolved-notes">
          <p {...stylex.props(styles.sectionLabel)}>{m.editor_unresolvedTitle()}</p>
          <ul {...stylex.props(styles.list)}>
            {p.unresolved.map((one) => (
              <li key={one.topic}>
                {one.topic}：{one.detail}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
