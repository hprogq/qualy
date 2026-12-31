import { useCallback, useEffect, useRef } from 'react'
import type { FieldType } from '../../editor/draft/shape.ts'
import type { Question } from '../../editor/use-question.ts'
import { startedField } from './started-field.ts'

/** a field that was just added, which goes again where nothing is written in it */
export const useStarted = (question: Question) => {
  const started = useRef<{ readonly key: string; readonly as: string } | null>(null)
  const latest = useRef(question)
  latest.current = question
  const tidy = useCallback(() => {
    const fresh = started.current
    started.current = null
    if (fresh === null) return
    const field = latest.current.draft.fields.find(({ key }) => key === fresh.key)
    if (field !== undefined && JSON.stringify(field) === fresh.as) {
      latest.current.removeField(fresh.key)
    }
  }, [])
  useEffect(() => tidy, [tidy])
  return {
    /** adds one of that kind, and answers by which name it is known */
    start: (type: FieldType): string => {
      const field = startedField(type)
      question.setDraft((was) => ({ ...was, fields: [...was.fields, field] }))
      started.current = { key: field.key, as: JSON.stringify(field) }
      return field.key
    },
    tidy,
  }
}
