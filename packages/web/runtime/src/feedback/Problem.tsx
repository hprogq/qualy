import { type ReactNode, useState } from 'react'
import { useLocation } from 'react-router'
import { DocumentRequest, useProblemNumber } from './problem-number.ts'
import { ProblemReference } from './ProblemReference.tsx'

/** says which request a document came on, until the reader goes on from where it was asked for */
export function RequestOfDocument({
  id,
  children,
}: {
  id: string | undefined
  children: ReactNode
}) {
  const { key } = useLocation()
  const [asked] = useState(key)
  return <DocumentRequest value={key === asked ? id : undefined}>{children}</DocumentRequest>
}

/** the number of a problem, as a page or a part of one shows it under what it says (problem-number.ts) */
export function ProblemOf({ error }: { error: unknown }) {
  return <ProblemReference id={useProblemNumber(error)} />
}
