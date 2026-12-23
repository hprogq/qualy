import { useEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { keepPreviousData } from '@tanstack/react-query'
import { useLocale } from '@qualy/web-i18n'
import { useApi, useApiQuery, useRunApi, useUiCollection } from '@qualy/web-runtime'
import { useQueries, useQuery } from '@qualy/web-runtime/query'
import { useSettled } from '@qualy/ui/use-settled'
import { kindOf, type AtomicSchema, type ChoiceSchema } from '@qualy/value-schema'
import { type FieldDraft as ValueDraft } from '@qualy/web-value-form/model'

import { LOOKUP_REF, tableOf } from '../../../scoring/score-table.ts'
import { calculatorAuthoringOptions, type QuestionProposal } from '../../../surfaces.ts'
import { assessmentApi } from '../../api.ts'
import { type ItemDto } from '../../entry/model.ts'
import { settled, type Composition } from '../compositions.ts'
import { type ItemOptions } from '../options.ts'
import { type StageDraft } from '../StageSheet.tsx'
import {
  partedFromBrought,
  rejoinedWithBrought,
  withConditionDetermined,
  withTable,
  type Brought,
} from '../table/conditions.ts'
import { blankTable } from '../table/edits.ts'
import { tableIn } from '../table/scoring.ts'
import { coverageKeyOf, coverageRequestsOf } from './coverage.ts'
import {
  admittedSchemaOf,
  blankField,
  blankStage,
  broughtBack,
  describedRefinement,
  draftOf,
  draftProposed,
  fieldFromSchema,
  fieldTypeOf,
  freshRecognition,
  handleFor,
  linkOf,
  mergedProblems,
  nextKey,
  nextOptionKey,
  parameterSchemaOf,
  problemsFromIssues,
  problemsOf,
  recognitionRows,
  stated,
  stagesOn,
  withStageAt,
  withoutField,
  type Contract,
  type Draft,
  type FieldDraft,
  type FieldType,
  type Mode,
  type QuestionVersion,
  type RecognitionDraft,
  type ScoringDraft,
  type ServerIssue,
  type Standing,
} from './model.ts'
import { staffingProblems } from './problems.ts'
import { ownSteps } from './routes.ts'
import { asksContract, calculatorOf, checkRead, contractRead, ownContract } from './reads.ts'
import { type LinkVerdict } from './words.ts'
import * as m from '#messages'

// One question as it is being composed: what has been typed, what the
// server makes of it, what still stands between it and a save, and every
// act the form offers on it.
//
// No part of it draws anything. The form, the bar over it and the panels
// that open beside it read the same composition, and a change made in one
// is a change all of them show.
//
// `base` is the saved question the draft was taken from, and everything that
// compares - whether something changed, which plain facts a save has to
// name, which version it is written over - compares against that and never
// against whatever the round's list happens to hold. The list is read again
// on its own time; a composition started against one version must not be
// passed off as an edit of the next.

const NO_STANDING: readonly Standing[] = []

/** a way of scoring as it was left when another was chosen, with the fields that went with it */
interface SetAside {
  readonly scoring: Exclude<ScoringDraft, { language: 'unsupported' }>
  readonly brought: readonly Brought[]
}

export type ContractState =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | { kind: 'refused' }
  | { kind: 'unavailable' }
  | { kind: 'ready' }

/** a panel open over the form */
export type OpenSheet =
  | { kind: 'recognition'; handle: string }
  | { kind: 'field'; key: string }
  | { kind: 'new-field' }
  // `fresh` is a step being composed: it is not in the chain until it is
  // whole, and `at` is the place in its route it was asked for
  | { kind: 'stage'; key: string; fresh?: StageDraft; at?: number }

/** something asked before a change that takes more than itself with it */
export type Ask =
  | { kind: 'delete-field'; key: string }
  | { kind: 'disable-option'; key: string; optionId: string }
  | { kind: 'to-direct'; handles: readonly string[] }
  | { kind: 'to-automatic'; parameters: readonly string[] }
  | { kind: 'replace-route'; stages: readonly StageDraft[] }
  | { kind: 'adjust'; handle: string; fieldId: string }
  | { kind: 'mapping'; handle: string; fieldId: string }

/** what a question is besides its configuration, which the version check does not cover */
interface Plain {
  readonly title: string
  readonly scoreGroupId: string
  readonly maxEntries: number | null
}

export const plainOf = (item: ItemDto): Plain => ({
  title: item.title,
  scoreGroupId: item.scoreGroupId,
  maxEntries: item.maxEntries,
})

/**
 * The same version of the question with its plain facts moved on: a rename
 * or a move somebody made from the list. What is composed here takes each of
 * them, except where it has something of its own to say.
 */
const caughtUp = (was: Composition, base: ItemDto): Composition => {
  if (was.base === null) return was
  const before = plainOf(was.base)
  const now = plainOf(base)
  const entries = (value: number | null) => (value === null ? '' : String(value))
  const { draft } = was
  const next: Partial<Draft> = {
    ...(before.title !== now.title && draft.title === before.title ? { title: now.title } : {}),
    ...(before.scoreGroupId !== now.scoreGroupId && draft.scoreGroupId === before.scoreGroupId
      ? { scoreGroupId: now.scoreGroupId }
      : {}),
    ...(before.maxEntries !== now.maxEntries && draft.maxEntries === entries(before.maxEntries)
      ? { maxEntries: entries(now.maxEntries) }
      : {}),
  }
  return {
    ...was,
    base,
    draft: Object.keys(next).length === 0 ? draft : { ...draft, ...next },
  }
}

const versionOf = (item: ItemDto): number => item.currentRevision?.revisionNo ?? 0

export function useQuestion({
  batchId,
  batchStatus,
  item: latest,
  groups,
  options,
  held,
  blank,
}: {
  batchId: string
  batchStatus: string
  /** the question as the round's list last had it; null until it is in there */
  item: ItemDto | null
  groups: readonly { id: string; name: string }[]
  options: ItemOptions
  /** the composition as it was left, where there was one */
  held: Composition | undefined
  /** what a question never saved opens as */
  blank: Draft
}) {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const query = useApiQuery(assessmentApi)
  const locale = useLocale()

  const [work, setWork] = useState<Composition>(
    () =>
      held ??
      (latest === null
        ? { draft: blank, base: null, opening: blank }
        : { draft: draftOf(latest, groups, options), base: latest, opening: null }),
  )
  const { draft, base: item, opening, proposed } = work
  const setDraft = (next: SetStateAction<Draft>) =>
    setWork((was) => {
      const now = typeof next === 'function' ? next(was.draft) : next
      return now === was.draft ? was : { ...was, draft: now }
    })
  /** where the question stands in its own life, which moves without a new version */
  const status = latest?.status ?? item?.status ?? null

  const [sheet, setSheet] = useState<OpenSheet | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  // what a save was refused for, and the composition it was refused on
  const [refusal, setRefusal] = useState<{
    at: string
    when: number
    issues: readonly ServerIssue[]
  } | null>(null)
  const patch = (next: Partial<Draft>) => setDraft((previous) => ({ ...previous, ...next }))
  const patchScoring = (
    next: (
      scoring: Extract<ScoringDraft, { language: 'v2' }>,
    ) => Partial<Extract<ScoringDraft, { language: 'v2' }>>,
  ) =>
    setDraft((previous) =>
      previous.scoring.language === 'v2'
        ? {
            ...previous,
            scoring: { ...previous.scoring, ...next(previous.scoring), touched: true },
          }
        : previous,
    )

  // ---- the arithmetic and its contract ------------------------------------
  const offered = useUiCollection(calculatorAuthoringOptions)
  // in the order they ask for, not the one their plugins were installed in
  const calculators = useMemo(
    () => offered.toSorted((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [offered],
  )
  const chosenCalculator = calculatorOf(draft)
  const calculatorDrafts = useRef({
    itemId: item?.id ?? null,
    methods: new Map<string, SetAside>(),
  })
  const onCalculatorSelect = (ref: string) => {
    if (draft.scoring.language === 'unsupported' || ref === chosenCalculator.ref) return
    if (calculatorDrafts.current.itemId !== (item?.id ?? null)) {
      calculatorDrafts.current = { itemId: item?.id ?? null, methods: new Map() }
    }
    const remembered = calculatorDrafts.current.methods
    remembered.set(chosenCalculator.ref, {
      scoring: draft.scoring,
      brought: partedFromBrought(draft).brought,
    })
    const prior = remembered.get(ref)
    setDraft((previous) => {
      const { draft: parted } = partedFromBrought(previous)
      if (prior !== undefined) {
        const { scoring, brought } = prior
        return {
          ...rejoinedWithBrought(parted, brought),
          scoring:
            ref === 'fixed@1' &&
            scoring.language === 'v2' &&
            (scoring.calculator.config as { value?: unknown } | null)?.value !== previous.fixedValue
              ? {
                  ...scoring,
                  calculator: { ref, config: { value: previous.fixedValue } },
                  touched: true,
                }
              : scoring,
        }
      }
      const chosen: Draft = {
        ...parted,
        scoring: {
          language: 'v2',
          original: null,
          calculator: {
            ref,
            config: ref === 'fixed@1' ? { value: previous.fixedValue } : {},
          },
          recognitions: {},
          bindings: {},
          touched: true,
          configured: ref === 'fixed@1',
        },
      }
      return ref === LOOKUP_REF ? withTable(chosen, blankTable()) : chosen
    })
  }
  /**
   * The arithmetic chosen and configured in one act.
   *
   * The legacy language keeps its own amount for as long as the method is
   * the fixed one; anything else moves the question into the versioned
   * language. The method selector can restore an earlier unsaved draft;
   * a stored versioned composition always stays versioned. A different
   * reference clears facts and bindings that answered the old contract.
   */
  const onCalculatorApply = (next: { ref: string; config: unknown }) =>
    setDraft((previous) => {
      if (previous.scoring.language === 'unsupported') return previous
      if (next.ref === LOOKUP_REF) {
        // the table's conditions are determinations and fields as well, and
        // change with it; a last word from one already put away is not taken
        const table = tableIn(previous.scoring) === null ? null : tableOf(next.config)
        return table === null ? previous : withTable(previous, table)
      }
      const amount = String((next.config as { value?: unknown } | null)?.value ?? '')
      if (previous.scoring.language === 'v1') {
        if (next.ref === 'fixed@1') return { ...previous, fixedValue: amount }
        return {
          ...previous,
          scoring: {
            language: 'v2',
            original: null,
            calculator: next,
            recognitions: {},
            bindings: {},
            touched: true,
            configured: true,
          },
        }
      }
      const rebound = next.ref !== previous.scoring.calculator.ref
      return {
        ...previous,
        ...(next.ref === 'fixed@1' ? { fixedValue: amount } : {}),
        scoring: {
          ...previous.scoring,
          calculator: next,
          ...(rebound ? { recognitions: {}, bindings: {} } : {}),
          touched: true,
          configured: true,
        },
      }
    })

  // asked a beat after the typing stops: the form only decides which
  // fields may feed a parameter, and re-asking on every letter rebuilt the
  // parameter list under the hand that was typing
  const contractAsk = contractRead(batchId, draft, item, locale)
  const askedForm = useSettled(contractAsk.form, 500)
  const contractQuery = useQuery({
    queryKey: contractAsk.keyOf(askedForm),
    queryFn: () =>
      run(api.assessment.previewScoring({ params: { batchId }, payload: contractAsk.payload })),
    enabled: asksContract(draft),
    placeholderData: keepPreviousData,
  })
  const unnamed = m.items_conditionUnnamed()
  const readHere = useMemo(() => ownContract(draft.scoring, unnamed), [draft.scoring, unnamed])
  const calculatorConfigured = draft.scoring.language !== 'v2' || draft.scoring.configured
  const contract =
    readHere ??
    (calculatorConfigured ? ((contractQuery.data as Contract | undefined) ?? null) : null)
  const contractFailed = readHere === null && contractQuery.isError
  const contractState: ContractState =
    draft.scoring.language !== 'v2' || !draft.scoring.configured
      ? { kind: 'idle' }
      : readHere !== null
        ? { kind: 'ready' }
        : contractQuery.isError
          ? {
              kind:
                (contractQuery.error as { _tag?: string } | null)?._tag ===
                'ASSESSMENT_ITEM_CONFIG_INVALID'
                  ? 'refused'
                  : 'unavailable',
            }
          : contractQuery.isSuccess
            ? { kind: 'ready' }
            : { kind: 'pending' }

  const local = useMemo(
    () => problemsOf({ draft, options, contract, contractRefused: contractFailed, locale }),
    [draft, options, contract, contractFailed, locale],
  )
  // A table still being filled in is no way of scoring yet, and the server
  // would refuse the whole question for it. What is missing is said by the
  // table, so nothing is asked until there is something to read.
  const legible = calculatorConfigured && !local.some((one) => one.block === 'table')

  // The server reads the composition as it is typed, a beat after the typing
  // stops: the same reading a save would get, with nothing written. It is
  // what knows whether a narrowing can still be met, whether a linked field
  // can carry its determination, whether a fixed value fits its parameter.
  const checkAsk = checkRead(batchId, draft, item, contract, locale)
  const askedCheck = useSettled(checkAsk.saying, 600)
  const checkQuery = useQuery({
    queryKey: checkAsk.keyOf(askedCheck),
    queryFn: () =>
      run(api.assessment.checkItem({ params: { batchId }, payload: checkAsk.payload })),
    enabled:
      draft.scoreGroupId !== '' &&
      draft.scoring.language !== 'unsupported' &&
      legible &&
      contractState.kind !== 'pending',
    placeholderData: keepPreviousData,
    retry: false,
  })
  // what stands under the question does not depend on what is being typed,
  // so the last answer is good until a newer one replaces it
  const standing =
    (checkQuery.data as { standing?: readonly Standing[] } | undefined)?.standing ?? NO_STANDING
  const serverIssues = ((): readonly ServerIssue[] => {
    if (!legible) return []
    const checked = (checkQuery.data as { issues: readonly ServerIssue[] } | undefined)?.issues
    const fresh =
      checkQuery.isSuccess && !checkQuery.isPlaceholderData && askedCheck === checkAsk.saying
    if (refusal !== null && refusal.at === checkAsk.saying) {
      // nothing has changed since the save was refused, so the save's word
      // stands; a reading taken since adds the handles a save cannot name
      const since = fresh && checkQuery.dataUpdatedAt >= refusal.when ? (checked ?? []) : []
      const said = new Set(since.map((one) => `${one.path}\n${one.reason}`))
      return [...since, ...refusal.issues.filter((one) => !said.has(`${one.path}\n${one.reason}`))]
    }
    // the newest word on exactly what is on screen
    if (fresh) return checked ?? []
    // the reading cannot be had: what was said of another composition is dropped
    if (checkQuery.isError) return []
    // a newer answer is on its way; until it lands, what was last said stands
    return checked ?? refusal?.issues ?? []
  })()
  const server = useMemo(
    () => problemsFromIssues({ draft, contract, locale, issues: serverIssues }),
    // the issues are compared by what they say, not by which array holds them
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, contract, locale, JSON.stringify(serverIssues)],
  )
  const coverageRequests = coverageRequestsOf(batchId, draft.stages)
  const coverage = useQueries({
    queries: coverageRequests.map(({ input }) => ({
      ...query.assessment.reviewCoverage.queryOptions(input),
      refetchInterval: 60_000,
    })),
  })
  /** the units a level and its roles are asked in, and how many have nobody; undefined until read */
  const covered = (key: string | null): { units: number; missing: number } | undefined => {
    const nodes = coverage[coverageRequests.findIndex((one) => one.key === key)]?.data?.nodes
    return nodes === undefined
      ? undefined
      : { units: nodes.length, missing: nodes.filter((node) => node.reviewers === 0).length }
  }
  const problems = mergedProblems(
    mergedProblems(local, server.placed),
    staffingProblems(draft.stages, (key) => covered(key)?.missing ?? 0),
  )
  const wrong = problems.some((one) => one.tone === 'error')

  // ---- whether anything is unsaved, and the reason a live change needs ----
  const wasSaid = useMemo(
    () => (item === null ? null : stated(draftOf(item, groups, options), item, contract, locale)),
    [item, groups, options, contract, locale],
  )
  const said = stated(draft, item, contract, locale)
  // a question never saved is measured against how it opened, so one that was
  // opened and left alone is not something to lose
  const dirty =
    wasSaid !== null
      ? said !== wasSaid
      : opening !== null && said !== stated(opening, null, contract, locale)
  // what a proposal filled in is nobody's work here until something is
  // written into it: it can go the way it came, with nothing to ask
  const proposedSaid = useMemo(
    () => (proposed === undefined ? null : stated(proposed.draft, item, contract, locale)),
    [proposed, item, contract, locale],
  )
  const written = dirty && said !== proposedSaid
  const scoringMoved =
    item?.currentRevision !== null &&
    item?.currentRevision !== undefined &&
    JSON.stringify(checkAsk.payload.config.scoringConfig) !==
      JSON.stringify(item.currentRevision.scoringConfig)
  const needsReason =
    status === 'active' &&
    batchStatus === 'active' &&
    (scoringMoved || (item !== null && draft.scoreGroupId !== item.scoreGroupId))

  // The round's list has been read again. What it says of this question is
  // taken over at once where nothing here would be written over. An answer
  // older than the version in hand is a read that left before the save it
  // does not know about. A newer version under unsaved changes is somebody
  // else's save, and which of the two stands is the reader's to say.
  const [overtaken, setOvertaken] = useState(false)
  useEffect(() => {
    if (latest === null || item === null || latest === item) return
    const theirs = versionOf(latest)
    if (theirs < versionOf(item)) return
    if (theirs === versionOf(item)) {
      setWork((was) => caughtUp(was, latest))
      return
    }
    if (written) {
      setOvertaken(true)
      return
    }
    setWork({ draft: draftOf(latest, groups, options), base: latest, opening: null })
    proposed?.by.onEnd('stale')
    // read when the list is, and against what was in hand at that moment
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest])

  // ---- fields -------------------------------------------------------------
  const patchField = (key: string, next: FieldDraft) =>
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.map((field) => (field.key === key ? next : field)),
    }))
  /** a different type is a different field: nothing filed carries over */
  const retypeField = (key: string, type: FieldType) => {
    const minted = nextKey()
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.map((field) =>
        field.key === key
          ? {
              ...blankField(type, minted),
              label: field.label,
              description: field.description,
              required: field.required,
            }
          : field,
      ),
    }))
    setSheet((open) =>
      open?.kind === 'field' && open.key === key ? { kind: 'field', key: minted } : open,
    )
  }
  const storedOptionIds = useMemo(() => {
    const ids = new Set<string>()
    if (status !== 'active') return ids
    const fields = (item?.currentRevision?.formConfig as { fields?: unknown } | null)?.fields
    if (!Array.isArray(fields)) return ids
    for (const field of fields as { options?: { id?: string; value?: string }[] }[]) {
      for (const option of field.options ?? []) ids.add(String(option.id ?? option.value ?? ''))
    }
    return ids
  }, [item, status])

  // ---- determinations and their filing side -------------------------------
  const recognitionOf = (handle: string): RecognitionDraft | undefined =>
    draft.scoring.language === 'v2' ? draft.scoring.recognitions[handle] : undefined
  const parameterOf = (handle: string): { parameter: string; schema: AtomicSchema } | undefined => {
    if (draft.scoring.language !== 'v2') return undefined
    const parameter = Object.entries(draft.scoring.bindings).find(
      ([, binding]) => binding.kind === 'recognition' && binding.handle === handle,
    )?.[0]
    const schema = parameter === undefined ? undefined : parameterSchemaOf(contract, parameter)
    return parameter === undefined || schema === undefined ? undefined : { parameter, schema }
  }
  const patchRecognition = (handle: string, next: Partial<RecognitionDraft>) =>
    patchScoring((scoring) => {
      const current = scoring.recognitions[handle]
      if (current === undefined) return {}
      const merged = {
        ...current,
        ...next,
        // one that starts from another field has nothing to take away with it
        ...(next.fieldId === undefined || next.fieldId === current.fieldId
          ? {}
          : { brought: false }),
      }
      const seat = parameterOf(handle)
      // the words follow the narrowing wherever it lives
      const refinement =
        next.description !== undefined && seat !== undefined
          ? describedRefinement(seat.schema, merged.refinement, merged.description)
          : merged.refinement
      return { recognitions: { ...scoring.recognitions, [handle]: { ...merged, refinement } } }
    })
  const setRefinement = (handle: string, refinement: AtomicSchema | null) =>
    patchScoring((scoring) => {
      const current = scoring.recognitions[handle]
      return current === undefined
        ? {}
        : { recognitions: { ...scoring.recognitions, [handle]: { ...current, refinement } } }
    })

  /** the shape a linked field would keep if it stood alone */
  const standaloneField = (
    field: FieldDraft,
    recognition: RecognitionDraft,
    parameter: AtomicSchema,
  ): FieldDraft => {
    const admitted = admittedSchemaOf(recognition, parameter)
    // its own name and hint stay: a linked field was never called by the
    // determination's name, so there is nothing to give back
    return {
      ...fieldFromSchema(admitted, field, locale),
      label: field.label.trim() === '' ? recognition.label : field.label,
      description: field.description.trim() === '' ? recognition.description : field.description,
    }
  }
  /**
   * The form with whatever fed a determination left on it as a field of its
   * own, which is what taking the link away means wherever it is done.
   */
  const released = (fields: FieldDraft[], handle: string): FieldDraft[] => {
    const recognition = recognitionOf(handle)
    const seat = parameterOf(handle)
    if (recognition === undefined || seat === undefined || recognition.fieldId === null) {
      return fields
    }
    return fields.map((field) =>
      field.id === recognition.fieldId ? standaloneField(field, recognition, seat.schema) : field,
    )
  }
  const linkNewField = (handle: string) => {
    const recognition = recognitionOf(handle)
    const seat = parameterOf(handle)
    if (recognition === undefined || seat === undefined) return
    const admitted = admittedSchemaOf(recognition, seat.schema)
    const key = nextKey()
    const field: FieldDraft = {
      ...fieldFromSchema(admitted, blankField(fieldTypeOf(kindOf(admitted)), key), locale),
      label: recognition.label,
      description: recognition.description,
      required: true,
    }
    setDraft((previous) => ({
      ...previous,
      fields: [...released(previous.fields, handle), field],
    }))
    patchRecognition(handle, { fieldId: field.id })
  }
  const linkField = (handle: string, fieldId: string) => {
    setDraft((previous) => ({
      ...previous,
      fields: released(previous.fields, handle).map((one) =>
        one.id === fieldId && previous.mode === 'direct' ? { ...one, required: true } : one,
      ),
    }))
    patchRecognition(handle, { fieldId })
  }
  const linkExisting = (handle: string, fieldId: string, verdict: LinkVerdict) => {
    const field = draft.fields.find((one) => one.id === fieldId)
    if (field === undefined) return
    if (verdict.kind === 'fits') {
      linkField(handle, fieldId)
      return
    }
    if (field.type === 'choice') setAsk({ kind: 'mapping', handle, fieldId })
    else setAsk({ kind: 'adjust', handle, fieldId })
  }
  const applyMapping = (
    handle: string,
    fieldId: string,
    mapping: Readonly<Record<string, string>>,
  ) => {
    const recognition = recognitionOf(handle)
    const seat = parameterOf(handle)
    if (recognition === undefined || seat === undefined) return
    const admitted = admittedSchemaOf(recognition, seat.schema) as ChoiceSchema
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.map((field) => {
        if (field.id !== fieldId) return field
        // each admitted value keeps the identity of the option that stood for it
        const options = admitted.enum.map((value) => {
          const stood = Object.entries(mapping).find(([, mapped]) => mapped === value)?.[0]
          const before = field.options.find((one) => one.id === stood)
          return {
            id: before?.id ?? nextOptionKey(),
            value,
            label: admitted['x-qualy-enumLabels']?.[value] ?? value,
            enabled: true,
          }
        })
        return { ...field, options }
      }),
    }))
    linkField(handle, fieldId)
    setAsk(null)
  }
  const unlink = (handle: string) => {
    setDraft((previous) => ({ ...previous, fields: released(previous.fields, handle) }))
    patchRecognition(handle, { fieldId: null })
  }
  /** the field goes, and a determination that started from it starts from nothing */
  const removeField = (key: string) => {
    const link = linkOf(draft, contract, draft.fields.find((one) => one.key === key)?.id ?? '')
    if (link !== undefined) patchRecognition(link.handle, { fieldId: null })
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.filter((one) => one.key !== key),
      summaryFieldIds: previous.summaryFieldIds.filter((id) =>
        previous.fields.some((one) => one.key !== key && one.id === id),
      ),
    }))
    setSheet((open) => (open?.kind === 'field' && open.key === key ? null : open))
  }
  const disableOption = (key: string, optionId: string) =>
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.map((field) =>
        field.key === key
          ? {
              ...field,
              options: field.options.map((one) =>
                one.id === optionId ? { ...one, enabled: false } : one,
              ),
            }
          : field,
      ),
    }))

  /** what feeds a parameter, chosen in its row */
  const onSource = (parameter: string, source: 'recognition' | 'constant' | 'filed') => {
    if (draft.scoring.language !== 'v2') return
    const binding = draft.scoring.bindings[parameter]
    if (source === 'constant') {
      if (binding?.kind === 'constant') return
      const handle = binding?.kind === 'recognition' ? binding.handle : null
      if (handle !== null) {
        const recognition = recognitionOf(handle)
        setDraft((previous) =>
          recognition?.brought === true && recognition.fieldId !== null
            ? withoutField(previous, recognition.fieldId)
            : { ...previous, fields: released(previous.fields, handle) },
        )
      }
      patchScoring((scoring) => {
        const recognitions = { ...scoring.recognitions }
        if (handle !== null) delete recognitions[handle]
        return {
          recognitions,
          bindings: { ...scoring.bindings, [parameter]: { kind: 'constant', value: undefined } },
        }
      })
      return
    }
    if (binding?.kind === 'recognition') return
    // a condition of a table starts over the way it was first put there
    if (tableIn(draft.scoring) !== null) {
      setDraft((previous) => withConditionDetermined(previous, parameter))
      return
    }
    const handle = handleFor(parameter)
    patchScoring((scoring) => ({
      recognitions: {
        ...scoring.recognitions,
        [handle]: freshRecognition(contract, parameter, locale),
      },
      bindings: { ...scoring.bindings, [parameter]: { kind: 'recognition', handle } },
    }))
    if (source === 'filed') {
      // under direct handling the form IS the determination's source, so
      // the field is minted with it; the state update above has not landed
      // yet, so the field is shaped from the same contract directly
      const schema = parameterSchemaOf(contract, parameter)
      if (schema === undefined) return
      const key = nextKey()
      const fresh = freshRecognition(contract, parameter, locale)
      const field: FieldDraft = {
        ...fieldFromSchema(schema, blankField(fieldTypeOf(kindOf(schema)), key), locale),
        label: fresh.label,
        description: fresh.description,
        required: true,
      }
      setDraft((previous) => ({ ...previous, fields: [...previous.fields, field] }))
      patchScoring((scoring) => {
        const current = scoring.recognitions[handle]
        return current === undefined
          ? {}
          : {
              recognitions: {
                ...scoring.recognitions,
                [handle]: { ...current, fieldId: field.id },
              },
            }
      })
    }
  }
  const onConstant = (parameter: string, value: ValueDraft) =>
    patchScoring((scoring) => {
      const binding = scoring.bindings[parameter]
      return binding?.kind === 'constant'
        ? { bindings: { ...scoring.bindings, [parameter]: { ...binding, draft: value } } }
        : {}
    })

  // ---- the handling, and the migrations a change of it asks first ---------
  const setMode = (next: Mode) => {
    if (next === draft.mode) return
    if (next === 'automatic') {
      const determined = recognitionRows(draft, contract).map((row) => row.parameter)
      if (determined.length > 0) {
        setAsk({ kind: 'to-automatic', parameters: determined })
        return
      }
      patch({ mode: 'automatic' })
      return
    }
    const doors = draft.participant || draft.administrative ? {} : { participant: true }
    if (next === 'direct') {
      const unlinked = recognitionRows(draft, contract).filter(
        (row) => row.recognition.fieldId === null,
      )
      if (unlinked.length > 0) {
        setAsk({ kind: 'to-direct', handles: unlinked.map((row) => row.handle) })
        return
      }
      const linkedIds = new Set(
        recognitionRows(draft, contract).map((row) => row.recognition.fieldId),
      )
      setDraft((previous) => ({
        ...previous,
        ...doors,
        mode: 'direct',
        fields: previous.fields.map((field) =>
          linkedIds.has(field.id) ? { ...field, required: true } : field,
        ),
      }))
      return
    }
    patch({ ...doors, mode: next })
  }

  /** taking effect on submission, once every determination has a field of its own to start from */
  const toDirect = (handles: readonly string[]) => {
    for (const handle of handles) linkNewField(handle)
    const linked = new Set(recognitionRows(draft, contract).map((row) => row.recognition.fieldId))
    setDraft((previous) => ({
      ...previous,
      mode: 'direct',
      ...(previous.participant || previous.administrative ? {} : { participant: true }),
      fields: previous.fields.map((field) =>
        linked.has(field.id) ? { ...field, required: true } : field,
      ),
    }))
  }

  // ---- review steps -------------------------------------------------------
  /** a new step is composed in its panel; the chain does not hold it yet */
  const addStage = (chain: 'normal' | 'escalation', at?: number) => {
    const stage = blankStage(options, chain)
    setSheet({
      kind: 'stage',
      key: stage.key,
      fresh: stage,
      at: at ?? stagesOn(draft, chain).length,
    })
  }
  /** a whole step, put at the place chosen for it in its own route */
  const applyStage = (next: StageDraft, at: number) =>
    setDraft((previous) => ({ ...previous, stages: withStageAt(previous.stages, next, at) }))
  const removeStage = (key: string) =>
    setDraft((previous) => ({
      ...previous,
      stages: previous.stages.filter((one) => one.key !== key),
    }))
  /** both routes of another question, instead of what stood here */
  const takeRoute = (stages: readonly StageDraft[]) =>
    setDraft((previous) => ({ ...previous, stages: ownSteps(stages, previous.stages, options) }))

  // ---- what the server has said since -------------------------------------
  /** the question as it was saved, taken as the version composed against from here on */
  const settle = (saved: ItemDto, sent: Draft) => {
    // A saved method may remove old determination identities. Only restore
    // alternatives composed since that save, never a stale stored identity.
    calculatorDrafts.current = { itemId: saved.id, methods: new Map() }
    setRefusal(null)
    setOvertaken(false)
    setSheet(null)
    setWork((was) => settled(was, saved, sent, { groups, options }))
  }
  /** the question as anything here last had it from the server */
  const newest = latest !== null && versionOf(latest) >= versionOf(item ?? latest) ? latest : item
  /** what was composed here is let go for what the server holds */
  const restart = (saved: ItemDto) => {
    calculatorDrafts.current = { itemId: saved.id, methods: new Map() }
    setRefusal(null)
    setOvertaken(false)
    setSheet(null)
    setWork({ draft: draftOf(saved, groups, options), base: saved, opening: null })
  }
  /** an earlier version put back into the form, to be read over and saved like any other edit */
  const putBack = (version: QuestionVersion) => {
    if (item === null) return
    calculatorDrafts.current = { itemId: item.id, methods: new Map() }
    setSheet(null)
    setDraft((was) => broughtBack(was, item, version, groups, options))
  }
  /** what is unsaved is let go */
  const discard = () => {
    if (newest === null) return
    restart(newest)
    proposed?.by.onEnd('declined')
  }
  /** a change somebody proposes to the saved question, to be read over and saved like any other edit */
  const take = (by: QuestionProposal, saved: ItemDto) => {
    restart(saved)
    const filled = draftProposed(saved, by.question, groups, options)
    setWork({ draft: filled, base: saved, opening: null, proposed: { by, draft: filled } })
  }
  /** it is not proposed any more: it goes, and what was written into it stays as their own */
  const release = (by: QuestionProposal) => {
    if (item === null || proposed?.by !== by) return
    if (written) setWork((was) => ({ ...was, proposed: undefined }))
    else restart(item)
  }
  /** a save was refused for these; answers which of them the form has no place for */
  const refuse = (issues: readonly ServerIssue[]) => {
    const read = problemsFromIssues({ draft, contract, locale, issues })
    if (read.placed.length > 0) {
      setRefusal({ at: checkAsk.saying, when: Date.now(), issues })
      // the live reading names a new determination by the handle this
      // screen holds it under; a save names it by an id nobody here has
      void checkQuery.refetch()
    }
    return read
  }

  return {
    batchId,
    batchStatus,
    options,
    groups,
    locale,
    work,
    draft,
    /** the saved version this is composed against */
    item,
    newest,
    status,
    /** somebody else saved a newer version under what is unsaved here */
    overtaken,
    dirty,
    /** something was written here that would be lost */
    written,
    /** a change somebody proposes that the form was filled in from */
    proposed: proposed?.by,
    needsReason,
    calculators,
    chosenCalculator,
    contract,
    contractState,
    /** the composition as a save would send it */
    config: checkAsk.payload.config,
    itemType: checkAsk.payload.itemType,
    problems,
    wrong,
    standing,
    storedOptionIds,
    coverageOf: (stage: StageDraft) => covered(coverageKeyOf(stage)),
    sheet,
    ask,
    setSheet,
    setAsk,
    setDraft,
    patch,
    onCalculatorSelect,
    onCalculatorApply,
    recognitionOf,
    parameterOf,
    patchRecognition,
    setRefinement,
    patchField,
    retypeField,
    removeField,
    disableOption,
    linkNewField,
    linkField,
    linkExisting,
    applyMapping,
    unlink,
    onSource,
    onConstant,
    setMode,
    toDirect,
    addStage,
    applyStage,
    removeStage,
    takeRoute,
    settle,
    restart,
    putBack,
    discard,
    take,
    release,
    refuse,
  }
}

/** a question being composed, with everything that can be done to it */
export type Question = ReturnType<typeof useQuestion>
