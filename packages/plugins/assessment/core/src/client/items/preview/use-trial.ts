import { useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData } from '@tanstack/react-query'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useSettled } from '@qualy/ui/use-settled'
import type { FieldDraft as ValueDraft } from '@qualy/web-value-form/model'

import { assessmentApi } from '../../api.ts'
import type { EvidencePayload } from '../../entry/evidence-spec.ts'
import { fieldsOf } from '../../entry/model.ts'
import type { EditorProblem } from '../editor/draft/problem.ts'
import { trialRead } from '../editor/reads.ts'
import { exampleOf } from './example.ts'
import type { Previewed } from './previewed.ts'
import {
  blankRecord,
  determinationsOf,
  determinedDrafts,
  isBlank,
  payloadOf,
  recognitionOf,
  recordsMost,
  scoreBlocker,
  wantingOf,
  type TrialRecord,
} from './trial.ts'

// A question tried out: a few records filled in by whoever set it up, and what
// the server makes of them.
//
// The score is never worked out here. The composition is sent as it stands,
// saved or not, a beat after the last change, and the answer comes from the
// arithmetic the round itself is scored by. What is typed lives as long as
// the page of the round is open and is written nowhere.

/** what the server says of one record */
export interface TriedRecord {
  readonly issues: readonly { readonly field: string; readonly reason: string }[]
  readonly unresolved: readonly { readonly handle: string; readonly reason: string }[]
  readonly amount: string | null
  readonly counted: string | null
  readonly refusal: string | null
  readonly failed: boolean
}

interface TrialAnswer {
  readonly issues: readonly { readonly path: string; readonly reason: string }[]
  readonly records: readonly TriedRecord[]
  readonly total: string | null
  /** which records these were, in the order they were sent */
  readonly keys: readonly number[]
}

export type TrialStanding =
  /** the question has no score to work out yet */
  | { readonly kind: 'blocked'; readonly problem: EditorProblem | null }
  /** nothing said yet of what a score waits for */
  | { readonly kind: 'incomplete' }
  | { readonly kind: 'pending' }
  | { readonly kind: 'unavailable' }
  /** `fresh` is false while a newer answer is on its way */
  | { readonly kind: 'tried'; readonly total: string | null; readonly fresh: boolean }

/** what each question was tried with, by the name its changes are kept under */
export type KeptTrials = Map<
  string,
  { readonly records: readonly TrialRecord[]; readonly open: number }
>

/** long enough to finish a word, short enough that a choice answers at once */
const SETTLE_MS = 350

export function useTrial(
  question: Previewed,
  active: boolean,
  /** what was filled in before, where the sheet was put away and is there again */
  { kept, under }: { readonly kept: KeptTrials; readonly under: string },
) {
  const { draft, contract, contractState, item, batchId, config, itemType, problems } = question
  const api = useApi(assessmentApi)
  const run = useRunApi()

  const [records, setRecords] = useState<readonly TrialRecord[]>(
    () => kept.get(under)?.records ?? [blankRecord(0)],
  )
  const [open, setOpen] = useState(() => kept.get(under)?.open ?? 0)
  useEffect(() => {
    kept.set(under, { records, open })
  }, [kept, under, records, open])
  /** counts what was cleared, so a form starts over with its half-typed numbers gone */
  const [wiped, setWiped] = useState(0)
  const minted = useRef(Math.max(0, ...records.map(({ key }) => key)))

  const fields = useMemo(() => fieldsOf(config.formConfig), [config.formConfig])
  const determinations = useMemo(() => determinationsOf(draft, contract), [draft, contract])
  const most = recordsMost(draft)
  // a question that now takes fewer records is tried with fewer; the rest
  // are there again if it takes them again
  const held = records.slice(0, most)

  // where nobody reviews, the form is all there is to fill in, so what is
  // missing goes by the name it has there
  const nameOf =
    draft.mode === 'review'
      ? null
      : (key: string) => fields.find((field) => field.key === key)?.label
  const read = held.map((record) => {
    const payload = payloadOf(fields, record.payload)
    const drafts = determinedDrafts(determinations, record, payload)
    return { record, payload, drafts, ...wantingOf(determinations, drafts, nameOf) }
  })

  const granted = draft.mode === 'automatic'
  const blocker = scoreBlocker(problems)
  const reading = draft.scoring.method === 'calculated' && contractState.kind === 'pending'
  const askable = draft.scoring.method !== 'unsupported' && blocker === null && !reading
  /** some record has all a score is worked out from */
  const scorable = granted || read.some((one) => one.whole)
  // a record half filled in is asked about as well: what is wrong with the
  // fields it has is worth knowing before the last of them is reached
  const begun = scorable || held.some((one) => !isBlank(one))

  const ask = trialRead(
    batchId,
    item,
    { itemType, config },
    granted
      ? []
      : read.map(({ record, payload }) => ({
          payload,
          recognition: recognitionOf(determinations, record),
        })),
  )
  const asked = useSettled(ask.saying, SETTLE_MS)
  const answer = useQuery({
    queryKey: ask.keyOf(asked),
    queryFn: async (): Promise<TrialAnswer> => ({
      ...(await run(api.assessment.tryItem({ params: { batchId }, payload: ask.payload }))),
      keys: held.map((one) => one.key),
    }),
    enabled: active && askable && begun && asked === ask.saying,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
  })
  const answered = answer.data
  const fresh = asked === ask.saying && !answer.isPlaceholderData
  // an answer on its way out is still about the records it was asked for,
  // whichever place they have moved to since
  const triedOf = (key: number, index: number): TriedRecord | undefined =>
    askable && answered !== undefined && answered.issues.length === 0
      ? answered.records[fresh ? index : answered.keys.indexOf(key)]
      : undefined

  const standing = ((): TrialStanding => {
    if (draft.scoring.method === 'unsupported') return { kind: 'unavailable' }
    if (blocker !== null) return { kind: 'blocked', problem: blocker }
    if (reading) return { kind: 'pending' }
    if (!scorable) return { kind: 'incomplete' }
    if (answer.isError) return { kind: 'unavailable' }
    if (answered === undefined || (!fresh && answered.total === null)) return { kind: 'pending' }
    // the server found what this screen did not
    if (answered.issues.length > 0) return { kind: 'blocked', problem: null }
    return { kind: 'tried', total: answered.total, fresh }
  })()

  const write = (key: number, next: (record: TrialRecord) => TrialRecord) =>
    setRecords((was) => was.map((one) => (one.key === key ? next(one) : one)))

  return {
    /** the form as the question composes it, a file field among them */
    fields,
    determinations,
    records: read.map(({ record, payload, drafts, whole, missing }, index) => ({
      key: record.key,
      record,
      payload,
      drafts,
      whole,
      missing,
      blank: isBlank(record),
      /** what the server said of it, when it was last asked */
      tried: triedOf(record.key, index),
    })),
    open: held.some((one) => one.key === open) ? open : (held.at(-1)?.key ?? 0),
    setOpen,
    /** whose form this is: a cleared one is a new one */
    session: `${open}:${wiped}`,
    standing,
    retry: () => void answer.refetch(),
    /** whether another record can be tried beside these */
    more: !granted && held.length < most,
    file: (key: number, payload: EvidencePayload) => write(key, (one) => ({ ...one, payload })),
    determine: (key: number, parameter: string, value: ValueDraft) =>
      write(key, (one) => ({
        ...one,
        determined: { ...one.determined, [parameter]: value },
      })),
    /** back to what the filing says */
    followFiling: (key: number, parameter: string) =>
      write(key, (one) => {
        const { [parameter]: _gone, ...determinedStill } = one.determined
        return { ...one, determined: determinedStill }
      }),
    clear: (key: number) => {
      write(key, () => blankRecord(key))
      setWiped((was) => was + 1)
    },
    /** something in every field that takes it, for whoever only wants to see it scored */
    fill: (key: number, materialRange: { readonly start: string; readonly end: string }) => {
      write(key, () => exampleOf(key, fields, determinations, materialRange))
      setWiped((was) => was + 1)
    },
    add: () => {
      minted.current += 1
      const key = minted.current
      setRecords((was) => [...was.slice(0, most), blankRecord(key)])
      setOpen(key)
    },
    remove: (key: number) => {
      const at = held.findIndex((one) => one.key === key)
      const left = records.filter((one) => one.key !== key)
      setRecords(left)
      if (open === key) setOpen(left[Math.max(0, at - 1)]?.key ?? 0)
    },
  }
}

export type TrialDesk = ReturnType<typeof useTrial>
