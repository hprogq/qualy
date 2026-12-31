'use client'
import type { AssistantMaterialContext } from '@qualy/ui-contract'
import { ChooseClauses } from '@qualy/plugin-assessment-basis/client/choose-clauses'

/** the window of the regulations, for clauses that go along with a message */
export default function MaterialClauses({ context }: { context: AssistantMaterialContext }) {
  return <ChooseClauses {...context} />
}
