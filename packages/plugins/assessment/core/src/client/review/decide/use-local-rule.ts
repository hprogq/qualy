import { useMemo } from 'react'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import { type LocalAnswer, localCalculator } from '../../calculators.ts'
import type { ReviewRule, spelledAmount, toldBy } from '../../../scoring/portable.ts'

// The rule a claim is scored by, brought to the page once and asked there.
//
// Two reads: what is asked of the values, which every claim has its own of,
// and the arithmetic, which all claims of a question share and is kept by
// its identity for as long as the page is open.

export type LocalPreview =
  | LocalAnswer
  | {
      readonly kind: 'issues'
      readonly issues: readonly { readonly recognitionId: string; readonly reason: string }[]
    }

/** what these values come to; null where only the server can say */
export type AskLocally = (values: Record<string, unknown>) => Promise<LocalPreview | null>

const HALF_AN_HOUR = 30 * 60_000

const askBy =
  (
    rule: ReviewRule,
    calculate: (input: Record<string, unknown>) => Promise<LocalAnswer | null>,
    steps: { toldBy: typeof toldBy; spelledAmount: typeof spelledAmount },
  ): AskLocally =>
  async (values) => {
    const told = steps.toldBy(rule, values)
    if (told.kind === 'issues') return told
    if (told.kind === 'unclear') return null
    const answer = await calculate(told.input)
    if (answer?.kind !== 'amount') return answer
    const amount = steps.spelledAmount(answer.amount)
    return amount === null ? null : { kind: 'amount', amount }
  }

/** undefined while it is on its way, null where this page cannot do it */
export const useLocalRule = (
  instanceId: string,
  wanted: boolean,
): AskLocally | null | undefined => {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const read = useQuery({
    ...query.assessment.getReviewRule.queryOptions({ params: { instanceId } }),
    enabled: wanted,
    staleTime: 60_000,
    retry: false,
  })
  const rule = read.data as ReviewRule | undefined
  const entry = rule === undefined ? undefined : localCalculator(rule.calculator.ref)
  const calculator = useQuery({
    queryKey: ['assessment', 'localCalculator', rule?.calculator.key],
    queryFn: async () => {
      const [{ key, portable }, make, steps] = await Promise.all([
        run(api.assessment.getReviewCalculator({ params: { instanceId } })),
        entry!.load(),
        import('../../../scoring/portable.ts'),
      ])
      // the question was changed between the two: the rule is read again and says so
      if (portable === null || key !== rule!.calculator.key) return { calculate: null, steps }
      return { calculate: make(portable, rule!.inputSchema), steps }
    },
    enabled: wanted && entry !== undefined,
    staleTime: Infinity,
    gcTime: HALF_AN_HOUR,
    retry: false,
  })
  const failed = read.isError || calculator.isError || (rule !== undefined && entry === undefined)
  const brought = calculator.data
  return useMemo(() => {
    if (!wanted || failed) return null
    if (rule === undefined || brought === undefined) return undefined
    return brought.calculate === null ? null : askBy(rule, brought.calculate, brought.steps)
  }, [wanted, failed, rule, brought])
}
