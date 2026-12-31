import { useEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { keepPreviousData } from '@tanstack/react-query'
import { useLocale } from '@qualy/web-i18n'
import { useApi, useRunApi, useUiCollection } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useSettled } from '@qualy/ui/use-settled'
import type { AtomicSchema, ChoiceSchema } from '@qualy/value-schema'
import { type FieldDraft as ValueDraft } from '@qualy/web-value-form/model'

import { LOOKUP_REF, tableOf } from '../../../scoring/score-table.ts'
import {
  calculatorAuthoringOptions,
  type HeldPart,
  type QuestionProposal,
} from '../../../surfaces.ts'
import { assessmentApi } from '../../api.ts'
import { FIXED_REF } from '../../../scoring/configuration.ts'
import { type ItemDto } from '../../entry/model.ts'
import { settled, type Composition, type HeldParts, type Sent } from '../compositions.ts'
import { useContract } from '../use-contract.ts'
import { type ItemOptions } from '../options.ts'
import type { StageDraft } from './draft/shape.ts'
import {
  partedFromBrought,
  rejoinedWithBrought,
  withTable,
  type Brought,
} from '../table/conditions.ts'
import { blankTable } from '../table/edits.ts'
import { tableIn } from '../table/scoring.ts'
import { admittedSchemaOf, describedRefinement, parameterSchemaOf } from './draft/schema.ts'
import {
  blankField,
  type Draft,
  type FieldDraft,
  type FieldType,
  linkOf,
  type Mode,
  nextKey,
  nextOptionKey,
  type RecognitionDraft,
  type ScoringDraft,
} from './draft/shape.ts'
import {
  asAutomatic,
  asConstant,
  asDetermined,
  asDirect,
  fittedTo,
  fromAutomatic,
  type Taken,
  withFiling,
  withoutFiling,
} from './draft/handing.ts'
import { broughtBack, draftOf, draftProposed, type QuestionVersion } from './draft/reading.ts'
import { mergedProblems } from './draft/problem.ts'
import {
  partIssue,
  problemsFromIssues,
  type ServerIssue,
  type Standing,
} from './draft/server-issues.ts'
import { problemsOf } from './draft/checks.ts'
import { stated, withStageAt } from './draft/writing.ts'
import { ownSteps } from './routes.ts'
import { calculatorOf, checkRead } from './reads.ts'

// One question as it is being composed: what has been typed, what the
// server makes of it, what still stands between it and a save, and every
// act its pages offer on it.
//
// No part of it draws anything. The pages it is set up on, the rail beside
// them and whatever opens over them read the same composition, and a change
// made on one is a change all of them show.
//
// `base` is the saved question the draft was taken from, and everything that
// compares - whether something changed, which plain facts a save has to
// name, which version it is written over - compares against that and never
// against whatever the round's list happens to hold. The list is read again
// on its own time; a composition started against one version must not be
// passed off as an edit of the next.

const NO_STANDING: readonly Standing[] = []
const NOTHING_HELD: HeldParts = {}

/** a way of scoring as it was left when another was chosen, with the fields that went with it */
interface SetAside {
  readonly scoring: Exclude<ScoringDraft, { method: 'unsupported' }>
  readonly brought: readonly Brought[]
}

/** a field and a determination that become one, once it is said which option is which */
export interface Matching {
  readonly handle: string
  readonly fieldId: string
}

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
  item: latest,
  groups,
  options,
  held,
  blank,
}: {
  batchId: string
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
  const locale = useLocale()

  const [work, setWork] = useState<Composition>(
    () =>
      held ??
      (latest === null
        ? { draft: blank, base: null, opening: blank }
        : { draft: draftOf(latest, groups, options), base: latest, opening: null }),
  )
  const { draft, base: item, opening, proposed, parts = NOTHING_HELD } = work
  const setDraft = (next: SetStateAction<Draft>) =>
    setWork((was) => {
      const now = typeof next === 'function' ? next(was.draft) : next
      return now === was.draft ? was : { ...was, draft: now }
    })
  /** what another plugin keeps of it as it was changed here, or nothing of it any more */
  const onPart = (key: string, held: HeldPart | null) =>
    setWork((was) => {
      const { [key]: before, ...others } = was.parts ?? NOTHING_HELD
      if (held === null && before === undefined) return was
      const now = held === null ? others : { ...others, [key]: held }
      return { ...was, parts: Object.keys(now).length === 0 ? undefined : now }
    })
  /** the same as it comes along with what somebody proposes */
  const onProposedPart = (key: string, held: HeldPart | null) =>
    setWork((was) => {
      if (held === null || was.proposed === undefined) return was
      const { proposed } = was
      return {
        ...was,
        parts: { ...was.parts, [key]: held },
        proposed: { ...proposed, parts: { ...proposed.parts, [key]: held } },
      }
    })
  /** where the question stands in its own life, which moves without a new version */
  const status = latest?.status ?? item?.status ?? null

  const [matching, setMatching] = useState<Matching | null>(null)
  // what a save was refused for, and the composition it was refused on
  const [refusal, setRefusal] = useState<{
    at: string
    when: number
    issues: readonly ServerIssue[]
    /** what others kept of it then */
    parts: Readonly<Record<string, HeldPart>>
  } | null>(null)
  const patch = (next: Partial<Draft>) => setDraft((previous) => ({ ...previous, ...next }))
  const patchScoring = (
    next: (
      scoring: Extract<ScoringDraft, { method: 'calculated' }>,
    ) => Partial<Extract<ScoringDraft, { method: 'calculated' }>>,
  ) =>
    setDraft((previous) =>
      previous.scoring.method === 'calculated'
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
    if (draft.scoring.method === 'unsupported' || ref === chosenCalculator.ref) return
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
        return { ...rejoinedWithBrought(parted, prior.brought), scoring: prior.scoring }
      }
      if (ref === FIXED_REF) return { ...parted, scoring: { method: 'fixed' } }
      const chosen: Draft = {
        ...parted,
        scoring: {
          method: 'calculated',
          original: null,
          calculator: { ref, config: {} },
          recognitions: {},
          bindings: {},
          touched: true,
          configured: false,
        },
      }
      return ref === LOOKUP_REF ? withTable(chosen, blankTable()) : chosen
    })
  }
  /**
   * The arithmetic chosen and configured in one act.
   *
   * A different reference clears the facts and bindings that answered the
   * old contract. The method selector can restore an earlier unsaved draft.
   */
  const onCalculatorApply = (next: { ref: string; config: unknown }) =>
    setDraft((previous) => {
      const { scoring } = previous
      if (scoring.method === 'unsupported') return previous
      if (next.ref === FIXED_REF) {
        const { value } = (next.config ?? {}) as { value?: unknown }
        return { ...previous, fixedValue: String(value ?? ''), scoring: { method: 'fixed' } }
      }
      if (next.ref === LOOKUP_REF) {
        // the table's conditions are determinations and fields as well, and
        // change with it; a last word from one already put away is not taken
        const table = tableIn(scoring) === null ? null : tableOf(next.config)
        return table === null ? previous : withTable(previous, table)
      }
      const kept = scoring.method === 'calculated' && scoring.calculator.ref === next.ref
      return {
        ...previous,
        scoring: {
          ...(kept
            ? scoring
            : {
                method: 'calculated',
                original: scoring.method === 'calculated' ? scoring.original : null,
                recognitions: {},
                bindings: {},
              }),
          calculator: next,
          touched: true,
          configured: true,
        },
      }
    })

  const {
    contract,
    state: contractState,
    failed: contractFailed,
    configured: calculatorConfigured,
    exact: contractExact,
  } = useContract(batchId, draft, item)
  const taken: Taken = { contract, locale }
  // another version of a formula may take other things: what it asks for no
  // more goes, and what is new to it waits for a value
  const { touched } = draft.scoring.method === 'calculated' ? draft.scoring : { touched: false }
  useEffect(() => {
    if (!touched || contract === null || !contractExact) return
    setDraft((previous) => fittedTo(previous, { contract, locale }))
    // once for each contract: what is typed in the meantime changes none of it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touched, contract, contractExact])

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
      draft.scoring.method !== 'unsupported' &&
      legible &&
      contractState.kind !== 'pending',
    placeholderData: keepPreviousData,
    retry: false,
  })
  // what stands under the question does not depend on what is being typed,
  // so the last answer is good until a newer one replaces it
  const standing =
    (checkQuery.data as { standing?: readonly Standing[] } | undefined)?.standing ?? NO_STANDING
  // What a save was refused for is of the composition, or of what somebody else
  // keeps of the question. Nobody reads that before a save, so the save's word
  // on it stands until it is changed.
  const refusedIn = ({ path }: ServerIssue) =>
    partIssue(path, Object.keys(refusal?.parts ?? NOTHING_HELD))?.part
  const ofParts = (refusal?.issues ?? []).filter((one) => {
    const part = refusedIn(one)
    return part !== undefined && refusal?.parts[part] === parts[part]
  })
  const ofComposition = (): readonly ServerIssue[] => {
    if (!legible) return []
    const checked = (checkQuery.data as { issues: readonly ServerIssue[] } | undefined)?.issues
    const fresh =
      checkQuery.isSuccess && !checkQuery.isPlaceholderData && askedCheck === checkAsk.saying
    if (refusal !== null && refusal.at === checkAsk.saying) {
      // nothing has changed since the save was refused, so the save's word
      // stands; a reading taken since adds the handles a save cannot name
      const since = fresh && checkQuery.dataUpdatedAt >= refusal.when ? (checked ?? []) : []
      const said = new Set(since.map((one) => `${one.path}\n${one.reason}`))
      return [
        ...since,
        ...refusal.issues.filter(
          (one) => refusedIn(one) === undefined && !said.has(`${one.path}\n${one.reason}`),
        ),
      ]
    }
    // the newest word on exactly what is on screen
    if (fresh) return checked ?? []
    // the reading cannot be had: what was said of another composition is dropped
    if (checkQuery.isError) return []
    // a newer answer is on its way; until it lands, what was last said stands
    return checked ?? refusal?.issues.filter((one) => refusedIn(one) === undefined) ?? []
  }
  const serverIssues = [...ofComposition(), ...ofParts]
  const keepers = Object.keys(parts)
  const server = useMemo(
    () => problemsFromIssues({ draft, contract, locale, parts: keepers, issues: serverIssues }),
    // the issues are compared by what they say, not by which array holds them
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, contract, locale, keepers.join(' '), JSON.stringify(serverIssues)],
  )
  const problems = mergedProblems(local, server.placed)

  // ---- whether anything is unsaved -----------------------------------------
  const wasSaid = useMemo(
    () => (item === null ? null : stated(draftOf(item, groups, options), item, contract, locale)),
    [item, groups, options, contract, locale],
  )
  const said = stated(draft, item, contract, locale)
  // a question never saved is measured against how it opened, so one that was
  // opened and left alone is not something to lose
  const besides = Object.entries(parts).some(([key, held]) => proposed?.parts?.[key] !== held)
  const dirty =
    Object.keys(parts).length > 0 ||
    (wasSaid !== null
      ? said !== wasSaid
      : opening !== null && said !== stated(opening, null, contract, locale))
  // what a proposal filled in is nobody's work here until something is
  // written into it: it can go the way it came, with nothing to ask
  const proposedSaid = useMemo(
    () => (proposed === undefined ? null : stated(proposed.draft, item, contract, locale)),
    [proposed, item, contract, locale],
  )
  const written = dirty && (besides || said !== proposedSaid)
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
    setDraft((previous) => {
      const was = previous.fields.find((field) => field.key === key)
      const own = (one: FieldDraft | undefined) =>
        one === undefined ? '' : JSON.stringify({ ...one, required: false })
      const fields = previous.fields.map((field) => (field.key === key ? next : field))
      const { scoring } = previous
      const linked =
        scoring.method === 'calculated' && own(was) !== own(next)
          ? Object.entries(scoring.recognitions).find(([, one]) => one.fieldId === was?.id)
          : undefined
      // what somebody has written into stays when the two are parted
      return scoring.method !== 'calculated' || linked?.[1].brought !== true
        ? { ...previous, fields }
        : {
            ...previous,
            fields,
            scoring: {
              ...scoring,
              recognitions: {
                ...scoring.recognitions,
                [linked[0]]: { ...linked[1], brought: false },
              },
            },
          }
    })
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
    draft.scoring.method === 'calculated' ? draft.scoring.recognitions[handle] : undefined
  const parameterOf = (handle: string): { parameter: string; schema: AtomicSchema } | undefined => {
    if (draft.scoring.method !== 'calculated') return undefined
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

  /** it is asked on the form as well, by a field of its own */
  const linkNewField = (handle: string) =>
    setDraft((previous) => withFiling(previous, handle, taken))
  /** and by one that is there already */
  const linkField = (handle: string, fieldId: string) => {
    setDraft((previous) => {
      const left = withoutFiling(previous, handle, taken)
      return {
        ...left,
        fields: left.fields.map((one) =>
          one.id === fieldId && previous.mode === 'direct' ? { ...one, required: true } : one,
        ),
      }
    })
    patchRecognition(handle, { fieldId })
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
    setMatching(null)
  }
  const unlink = (handle: string) => setDraft((previous) => withoutFiling(previous, handle, taken))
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
  }
  /** what feeds a parameter, chosen in its row */
  const onSource = (parameter: string, source: 'recognition' | 'constant' | 'filed') =>
    setDraft((previous) =>
      (source === 'constant' ? asConstant : asDetermined)(previous, parameter, taken),
    )
  /** the same for several of them at once */
  const onSources = (parameters: readonly string[], source: 'recognition' | 'constant') =>
    setDraft((previous) =>
      parameters.reduce(
        (so, parameter) =>
          (source === 'constant' ? asConstant : asDetermined)(so, parameter, taken),
        previous,
      ),
    )
  /** determinations asked on the form as well, or not any more */
  const onFilings = (handles: readonly string[], linked: boolean) =>
    setDraft((previous) =>
      handles.reduce(
        (so, handle) => (linked ? withFiling : withoutFiling)(so, handle, taken),
        previous,
      ),
    )
  const onConstant = (parameter: string, value: ValueDraft) =>
    patchScoring((scoring) => {
      const binding = scoring.bindings[parameter]
      return binding?.kind === 'constant'
        ? { bindings: { ...scoring.bindings, [parameter]: { ...binding, draft: value } } }
        : {}
    })

  // ---- the handling ---------------------------------------------------------
  // What another way of handling has no use for goes, and is there as it was
  // when it comes back to this one.
  const setMode = (next: Mode) =>
    setDraft((previous) => {
      if (next === previous.mode) return previous
      if (next === 'automatic') return asAutomatic(previous, taken)
      const open =
        previous.participant || previous.administrative
          ? previous
          : { ...previous, participant: true }
      if (previous.mode === 'automatic') return fromAutomatic(open, next, taken)
      return next === 'direct' ? asDirect(open, taken) : { ...open, mode: next }
    })

  // ---- review steps -------------------------------------------------------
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
  const settle = (saved: ItemDto, sent: Sent) => {
    // A saved method may remove old determination identities. Only restore
    // alternatives composed since that save, never a stale stored identity.
    calculatorDrafts.current = { itemId: saved.id, methods: new Map() }
    setRefusal(null)
    setOvertaken(false)
    setWork((was) => settled(was, saved, sent, { groups, options }))
  }
  /** the question as anything here last had it from the server */
  const newest = latest !== null && versionOf(latest) >= versionOf(item ?? latest) ? latest : item
  /** what was composed here is let go for what the server holds */
  const restart = (saved: ItemDto) => {
    calculatorDrafts.current = { itemId: saved.id, methods: new Map() }
    setRefusal(null)
    setOvertaken(false)
    setWork({ draft: draftOf(saved, groups, options), base: saved, opening: null })
  }
  /** an earlier version put back into the form, to be read over and saved like any other edit */
  const putBack = (version: QuestionVersion) => {
    if (item === null) return
    calculatorDrafts.current = { itemId: item.id, methods: new Map() }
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
    const read = problemsFromIssues({ draft, contract, locale, parts: keepers, issues })
    if (read.placed.length > 0) {
      setRefusal({ at: checkAsk.saying, when: Date.now(), issues, parts })
      // the live reading names a new determination by the handle this
      // screen holds it under; a save names it by an id nobody here has
      void checkQuery.refetch()
    }
    return read
  }

  return {
    batchId,
    options,
    groups,
    locale,
    work,
    draft,
    /** the saved version this is composed against */
    item,
    /** and the one the round has now, which may be a later one */
    newest,
    status,
    /** somebody else saved a newer version under what is unsaved here */
    overtaken,
    dirty,
    /** something was written here that would be lost */
    written,
    /** a change somebody proposes that the form was filled in from */
    proposed: proposed?.by,
    calculators,
    chosenCalculator,
    contract,
    contractState,
    /** what other plugins keep of it that was changed here, by the name of each */
    parts,
    onPart,
    onProposedPart,
    /** the composition as a save would send it, short of what others keep of it */
    config: checkAsk.payload.config,
    itemType: checkAsk.payload.itemType,
    problems,
    standing,
    storedOptionIds,
    matching,
    setMatching,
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
    linkNewField,
    linkField,
    applyMapping,
    unlink,
    onSource,
    onSources,
    onFilings,
    onConstant,
    setMode,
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
