import { type ComponentType, type ReactNode, useMemo } from 'react'
import { UiSlot } from '@qualy/web-runtime'
import { calculatorEditorSlot } from '../../../../surfaces.ts'
import { problemWords } from '../../editor/words.ts'
import { calculatorOf } from '../../paper/words.ts'
import { isBlank } from '../../table/edits.ts'
import { tableIn } from '../../table/scoring.ts'
import type { Setup } from '../setup.ts'
import { SetupSection } from '../SetupSection.tsx'

/** the seat of whichever way of scoring is chosen, with all it is told of the page */
export function useCalculatorSeat(
  { question, work, saving, readOnly, to }: Setup,
  /** what a part of the page is drawn in, which is another thing in the hand */
  Part: ComponentType<{
    name: string
    owes?: string | undefined
    aside?: ReactNode
    children: ReactNode
  }> = SetupSection,
) {
  const { draft, item, chosenCalculator, problems, onCalculatorApply } = question
  const table = tableIn(draft.scoring)
  // what is only missing is said once a save was tried without it, or once
  // somebody has begun to fill it in
  const begun = table !== null && !isBlank(table)
  const about = problems.filter(({ block }) => block === 'method' || block === 'table')
  const owed =
    about.find(({ tone }) => tone === 'error') ?? (saving.attempted || begun ? about[0] : undefined)
  const others = useMemo(
    () =>
      work.items.flatMap((one) => {
        const calculator = calculatorOf(one)
        return one.id === item?.id || calculator === null ? [] : [{ title: one.title, calculator }]
      }),
    [work.items, item?.id],
  )
  // the values claims were determined as already, by the parameter each feeds
  const { standing } = question
  const held = useMemo((): Readonly<Record<string, readonly string[]>> => {
    const { scoring } = draft
    if (scoring.method !== 'calculated') return {}
    const byId = new Map(
      standing.map(({ recognitionId, determined }) => [recognitionId, determined]),
    )
    return Object.fromEntries(
      Object.entries(scoring.bindings).flatMap(([parameter, binding]) => {
        const values = binding.kind === 'recognition' ? byId.get(binding.handle) : undefined
        return values === undefined ? [] : [[parameter, values] as const]
      }),
    )
  }, [draft, standing])
  return (
    <UiSlot
      token={calculatorEditorSlot}
      context={{
        batchId: work.batchId,
        itemId: item?.id ?? null,
        calculator: chosenCalculator,
        amountPer: draft.mode === 'automatic' ? 'item' : 'entry',
        standing: held,
        disabled: readOnly,
        owes: owed && problemWords(owed),
        others,
        onChange: onCalculatorApply,
        onParameters: () => to('fields'),
        part: ({ name, owes, aside, children }) => (
          <Part name={name} owes={owes} aside={aside}>
            {children}
          </Part>
        ),
      }}
    />
  )
}
