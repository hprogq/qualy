import { useEffect, useMemo, useRef, useState } from 'react'
import { applyAssignment, type AtomicSchema, displayTitle } from '@qualy/value-schema'
import { formatPlatformFailure as formatError, useLocale } from '@qualy/web-i18n'
import { useApi, useApiMutation, useApiQuery, useRunApi } from '@qualy/web-runtime'
import type { ApiError } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { draftsFromFields, type FieldDraft, materializeFields } from '@qualy/web-value-form/model'
import { toast } from '@qualy/ui/toast'
import { assessmentApi } from '../api.ts'
import { points } from '../claims/words.ts'
import type { EvidencePayload } from '../entry/evidence-spec.ts'
import { answerOf, fieldsOf, type ItemDto } from '../entry/model.ts'
import { recognitionProblemText } from '../review/recognition.ts'
import type { Targets } from './use-targets.ts'
import * as m from '#messages'

// What is determined about everybody chosen: the question's own form filled
// in once, why, and what each of them gets by it.
//
// A field the determination starts out from is asked once. Where it is
// carried over as it is, the determination is what is asked, and the server
// writes the field from it; where it is converted on the way, the field is
// asked, and the determination follows from it.

/** how long the typing has to rest before the arithmetic is asked */
const SETTLE_MS = 400

/** the same value a moment after it stopped changing */
const useSettled = (value: string | null): string | null => {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [value])
  return settled === value ? settled : null
}

type Failure =
  | ApiError<typeof assessmentApi, 'assessment', 'previewRecordTargets'>
  | ApiError<typeof assessmentApi, 'assessment', 'recordForPeople'>

/** as many as were recorded for; null where those are no longer the ones somebody was shown */
type Done = number | null

const sayFailure = (error: Failure): string => {
  switch (error._tag) {
    case 'ASSESSMENT_ADMINISTRATIVE_RECORD_FILES_NOT_SHAREABLE':
      return m.error_administrativeRecordFilesNotShareable()
    case 'ASSESSMENT_ADMINISTRATIVE_RECORD_REFUSED':
      return m.office_tooMany()
    case 'ASSESSMENT_ADMINISTRATIVE_RECORD_TARGETS_CHANGED':
      return m.office_targetsMoved()
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return m.error_batchNotFound()
    case 'ASSESSMENT_BATCH_READ_ONLY':
      return m.error_batchReadOnly()
    case 'ASSESSMENT_DETERMINATION_REFUSED':
      return m.error_determinationRefused({ reason: error.reason })
    case 'ASSESSMENT_ENTRY_PAYLOAD_INVALID':
      return m.error_entryPayloadInvalid()
    case 'ASSESSMENT_ITEM_NOT_FOUND':
      return m.error_itemNotFound()
    case 'ASSESSMENT_ITEM_REVISION_CONFLICT':
      return m.error_itemRevisionConflict()
    case 'ASSESSMENT_SCORING_UNAVAILABLE':
      return m.error_scoringUnavailable()
    default:
      return formatError(error)
  }
}

export const useRecording = ({
  batchId,
  item,
  targets,
  onDone,
}: {
  batchId: string
  item: ItemDto
  targets: Targets
  onDone: () => void
}) => {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const query = useApiQuery(assessmentApi)
  const locale = useLocale()
  const itemId = item.id
  const contract = useQuery({
    ...query.assessment.getRecognitionContract.queryOptions({ params: { itemId } }),
    staleTime: 60_000,
  })
  const wire = contract.data?.contract ?? null
  const fields = useMemo(
    () => (wire?.fields ?? []).map(({ id, schema }) => ({ id, schema: schema as AtomicSchema })),
    [wire],
  )
  const form = useMemo(() => fieldsOf(item.currentRevision?.formConfig), [item])
  /** which determination a field of the form starts, and how it is carried there */
  const starts = useMemo(
    () => new Map((wire?.defaults ?? []).map((one) => [one.payloadKey, one] as const)),
    [wire],
  )
  const [payload, setPayload] = useState<EvidencePayload>({})
  const [typed, setTyped] = useState<Readonly<Record<string, FieldDraft>>>({})
  const [basis, setBasis] = useState('')
  const [valid, setValid] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  // what a converted field comes to is worked out from it, and never typed
  const carried = useMemo(() => {
    const said: Record<string, unknown> = Object.create(null)
    for (const { recognitionId, payloadKey, assignment } of starts.values()) {
      if (assignment.kind === 'direct') continue
      const raw = answerOf(payload, payloadKey)
      const value = raw === undefined ? undefined : applyAssignment(assignment, raw)
      if (value !== undefined && value !== null) said[recognitionId] = value
    }
    return draftsFromFields(fields, said)
  }, [starts, payload, fields])
  const converted = useMemo(
    () =>
      new Set(
        [...starts.values()].flatMap((one) =>
          one.assignment.kind === 'direct' ? [] : [one.recognitionId],
        ),
      ),
    [starts],
  )
  const drafts = useMemo(() => {
    const next: Record<string, FieldDraft> = Object.create(null)
    for (const { id } of fields) {
      const draft = answerOf(converted.has(id) ? carried : typed, id)
      if (draft !== undefined) next[id] = draft
    }
    return next
  }, [fields, converted, carried, typed])
  const determined = useMemo(() => materializeFields(fields, drafts), [fields, drafts])

  // The formula's own refusal is met here, where what was determined can
  // still be changed, and not on the press that records it for everybody.
  const settled = useSettled(determined.value === null ? null : JSON.stringify(determined.value))
  const scored = useQuery({
    ...query.assessment.previewRecordDetermination.queryOptions({
      params: { batchId },
      payload: { itemId, values: settled === null ? {} : JSON.parse(settled) },
    }),
    enabled: settled !== null && fields.length > 0,
    staleTime: 60_000,
    retry: false,
  })
  const answer = settled !== null && !scored.isError ? scored.data : undefined
  const problems = new Map<string, string>()
  for (const { recognitionId, reason } of answer?.issues ?? [])
    if (!problems.has(recognitionId))
      problems.set(
        recognitionId,
        recognitionProblemText(fields.find(({ id }) => id === recognitionId)?.schema, reason),
      )

  const many = targets.choosing.many
  const nameOf = (id: string) => {
    const schema = fields.find((one) => one.id === id)?.schema
    return schema === undefined ? id : displayTitle(schema, id, locale)
  }
  /** what stands in the way of a determination, if anything */
  const wantOf = (id: string, name = nameOf(id)): string | null => {
    const issue = determined.issues.get(id)
    if (issue !== undefined)
      return (issue === 'required' ? m.office_wantsField : m.office_wantsFix)({ name })
    return problems.has(id) ? m.office_wantsFix({ name }) : null
  }
  const files = form.filter((field) => field.type === 'attachment')
  // said in the order the window is read: whom, then each field, then why
  const wants = ((): string | null => {
    if (many === 0) return m.office_wantsPeople()
    if (uploading) return m.office_wantsUpload()
    if (many > 1 && files.some((field) => field.required === true)) return m.office_wantsOne()
    for (const field of form) {
      const start = starts.get(field.key)
      if (start?.assignment.kind === 'direct') {
        const want = wantOf(start.recognitionId, field.label)
        if (want !== null) return want
        continue
      }
      const said = answerOf(payload, field.key)
      const blank =
        said === undefined ||
        (typeof said === 'string' && said.trim() === '') ||
        (Array.isArray(said) && said.length === 0)
      if (blank && field.required === true) return m.office_wantsField({ name: field.label })
    }
    if (!valid) return m.office_wantsFixes()
    for (const { id } of fields) {
      const want = wantOf(id)
      if (want !== null) return want
    }
    if (basis.trim() === '') return m.office_wantsBasis()
    return answer?.refusal != null ? m.office_wantsFormula({ reason: answer.refusal }) : null
  })()

  /** one press, however often its answer is lost: the same words sent again are the same act */
  const press = useRef<{ readonly of: string; readonly key: string } | null>(null)
  const moved = () => {
    setProblem(m.office_targetsMoved())
    void targets.targets.refetch()
  }
  const act = useApiMutation<Done, Failure>({
    mutationFn: async (): Promise<Done> => {
      const { target } = targets
      const seen = await run(
        api.assessment.previewRecordTargets({ params: { batchId }, payload: { itemId, target } }),
      )
      if (seen.people !== many || seen.refused.length > 0) return null
      const filed = Object.fromEntries(
        Object.entries(payload).filter(
          ([key]) => many === 1 || files.every((field) => field.key !== key),
        ),
      )
      const said = {
        itemId,
        expectedItemRevisionId: item.currentRevision?.id ?? '',
        target,
        stamp: seen.stamp,
        payload: filed,
        ...(determined.value === null || fields.length === 0
          ? {}
          : { recognition: { values: determined.value } }),
        basis: basis.trim(),
      }
      const of = JSON.stringify(said)
      if (press.current?.of !== of) press.current = { of, key: crypto.randomUUID() }
      const done = await run(
        api.assessment.recordForPeople({
          params: { batchId },
          payload: { ...said, idempotencyKey: press.current.key },
        }),
      )
      return done.recordedCount
    },
    onSuccess: (count) => {
      if (count === null) return moved()
      toast.success(m.office_doneMany({ count }))
      onDone()
    },
    onError: (error) => {
      if (error._tag === 'ASSESSMENT_ADMINISTRATIVE_RECORD_TARGETS_CHANGED') moved()
      else setProblem(sayFailure(error))
    },
  })
  const worth =
    settled === null || fields.length === 0 || answer?.amount == null ? null : points(answer.amount)
  return {
    contract,
    form,
    fields,
    starts,
    /** the determinations no field of the form is asked for */
    beside: fields.filter(
      ({ id }) => ![...starts.values()].some((one) => one.recognitionId === id),
    ),
    payload,
    setPayload,
    drafts,
    setDraft: (id: string, draft: FieldDraft) => setTyped((now) => ({ ...now, [id]: draft })),
    problems,
    basis,
    setBasis,
    setValid,
    setUploading,
    /** what each of them gets; null until it can be worked out */
    worth,
    less: worth !== null && Number(answer?.amount) < 0,
    working: settled !== null && scored.isPending && fields.length > 0,
    wants,
    problem,
    busy: act.isPending,
    record: () => {
      setProblem(null)
      act.mutate()
    },
  }
}

export type Recording = ReturnType<typeof useRecording>
