'use client'
import { Suspense } from 'react'
import { Words } from '@qualy/ui/outline'
import type { QuestionBasisContext } from '@qualy/plugin-assessment/surfaces'
import { Changes } from './Changes.tsx'
import { Count } from './Count.tsx'
import { Document, Notes } from './setup/layers.ts'
import { Reading } from './Reading.tsx'
import { Restored } from './Restored.tsx'
import { Summary } from './Summary.tsx'

/**
 * What a question is judged by besides the rule written into it: the clauses
 * it goes by, the lists names are looked up in, and its own review points.
 */
export default function QuestionBasis({ context }: { context: QuestionBasisContext }) {
  const { shown, item } = context
  // one question's are nobody else's: nothing of one stands under another
  const key = item?.id ?? 'new'
  switch (shown.kind) {
    case 'summary':
      return <Summary key={key} context={context} none={shown.none} />
    case 'reading':
      return <Reading key={key} context={context} part={shown.part} none={shown.none} />
    case 'count':
      return <Count key={key} context={context} of={shown.of} none={shown.none} />
    case 'document':
      return (
        <Suspense fallback={null}>
          <Document context={context} desk={shown} />
        </Suspense>
      )
    case 'notes':
      return (
        <Suspense fallback={<Words w={180} />}>
          <Notes context={context} desk={shown} sortable={shown.sortable === true} />
        </Suspense>
      )
    case 'changes':
      return <Changes context={context} was={shown.was} now={shown.now} draw={shown.draw} />
    case 'restored':
      return (
        <Restored context={context} kept={shown.kept} onPart={shown.onPart} onEnd={shown.onEnd} />
      )
  }
}
