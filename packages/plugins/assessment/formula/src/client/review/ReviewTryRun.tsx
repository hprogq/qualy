import { useState } from 'react'
import { toast } from '@qualy/ui/toast'
import { materializeInput, type FieldDraft } from '@qualy/web-value-form/model'
import { inputIssueWords } from '../report-words.ts'
import { TryRunPanel, type TryOutcome, type TryStatus } from '../TryRunPanel.tsx'
import { useDraftEvaluation } from '../use-draft-evaluation.ts'
import type { CandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// Keyed by proposal. A trial, including any late reply, belongs only to
// this proposal. It cannot change the draft's form, history or examples.
export function ReviewTryRun({
  functionId,
  review,
  status,
  narrow,
  headless,
  archived,
}: {
  readonly functionId: string
  readonly review: CandidateReview
  readonly status: TryStatus
  readonly narrow: boolean
  readonly headless: boolean
  readonly archived: boolean
}) {
  const { trial, proposal } = review
  const schema = 'contract' in trial ? (trial.contract?.inputSchema ?? null) : null
  const [drafts, setDrafts] = useState<Record<string, FieldDraft>>({})
  const [issues, setIssues] = useState<ReadonlyMap<string, string>>()
  const [result, setResult] = useState<{
    outcome: TryOutcome
    forCase: string
    at: number
  } | null>(null)
  const [verdict, setVerdict] = useState<{
    at: number
    kind: 'refused' | 'ran' | 'failed'
  } | null>(null)
  const evaluation = useDraftEvaluation((message) => toast.error(message))
  const run = async () => {
    if (schema === null || archived || evaluation.isPending) return
    const input = materializeInput(schema, drafts)
    if (input.value === null) {
      const words = inputIssueWords(schema, input.issues)
      setIssues(words)
      setVerdict({ at: Date.now(), kind: 'refused' })
      toast.error(m.editor_runNeedsFields({ count: words.size }))
      return
    }
    setIssues(undefined)
    try {
      const { cases } = await evaluation.mutateAsync({
        params: { functionId },
        payload: { sourceTs: proposal.source, cases: [{ clientId: 'try', input: input.value }] },
      })
      const outcome = cases[0]!
      const at = Date.now()
      setResult({ outcome, at, forCase: JSON.stringify(drafts) })
      setVerdict({ at, kind: outcome.actual === undefined ? 'failed' : 'ran' })
    } catch {
      setResult(null)
      setVerdict({ at: Date.now(), kind: 'failed' })
    }
  }

  return (
    <TryRunPanel
      title={m.editor_tryTitle()}
      narrow={narrow}
      headless={headless}
      status={status}
      schema={schema}
      pending={{
        state: trial.state,
        words:
          trial.state === 'refused'
            ? m.review_refused()
            : trial.state === 'unavailable'
              ? m.error_compileUnavailable()
              : m.editor_structureLoading(),
        working: trial.state === 'running',
        off: trial.state === 'refused' || trial.state === 'unavailable',
      }}
      drafts={drafts}
      onDraft={(name, draft) => setDrafts((previous) => ({ ...previous, [name]: draft }))}
      issues={issues}
      disabled={schema === null || archived}
      running={evaluation.isPending}
      result={
        schema === null || result === null
          ? null
          : { ...result, fresh: result.forCase === JSON.stringify(drafts) }
      }
      onRun={() => void run()}
      verdict={verdict}
    />
  )
}
