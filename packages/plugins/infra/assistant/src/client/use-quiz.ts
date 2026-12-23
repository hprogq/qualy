import { useState } from 'react'
import type { Answer } from '../input.ts'
import type { Waiting } from '../view.ts'

type Pending = Extract<Waiting, { kind: 'questions' }>['questions']
type Reply = Answer['answers'][number]
// How the reader answers one question: an option or their own words under
// Other, and a note beside either, written in the input below.
type Pick = { readonly option?: number; readonly other?: string; readonly note?: string }
const answerOf = (callId: string, pick: Pick | undefined): Reply => {
  const own = pick?.option === undefined
  const text = [own ? pick?.other?.trim() : '', pick?.note?.trim()].filter(Boolean).join('\n')
  return { callId, ...(own ? {} : { option: pick.option }), ...(text ? { text } : {}) }
}
const answered = (pick: Pick | undefined) =>
  pick?.option !== undefined ||
  !!(pick?.other?.trim() || (pick?.other === undefined && pick?.note?.trim()))

/** what the reader has answered so far, and the question in front of them */
export function useQuiz(pending: Pending) {
  const [index, move] = useState(0)
  const [answers, reply] = useState<Record<string, Pick>>({})
  const position = Math.min(index, pending.length - 1)
  const question = pending[position]
  const selected = question && answers[question.callId]
  // An option or Other, with whatever note was written beside it; the same
  // one again takes it back. An option moves on to the next open question.
  const pick = (change: (was: Pick) => Pick) => {
    if (!question) return
    reply((old) => ({ ...old, [question.callId]: change(old[question.callId] ?? {}) }))
  }
  const choose = (option: number) => {
    if (!question) return
    const taken = selected?.option === option
    pick(({ note }) => ({ ...(taken ? {} : { option }), ...(note ? { note } : {}) }))
    if (taken) return
    const next = pending.findIndex((p, i) => i > position && !answers[p.callId])
    if (next >= 0) move(next)
  }
  const other = selected?.other !== undefined
  const chooseOther = () =>
    pick(({ note, other: was }) => ({
      ...(was === undefined ? { other: '' } : {}),
      ...(note ? { note } : {}),
    }))
  const note = (words: string) =>
    pick(({ note: _, ...rest }) => ({ ...rest, ...(words ? { note: words } : {}) }))
  return {
    position,
    count: pending.length,
    question,
    selected,
    other,
    last: position === pending.length - 1,
    move,
    pick,
    choose,
    chooseOther,
    note,
    /** something has been answered already, which leaving would lose */
    touched: Object.keys(answers).length > 0,
    /** what has been written, to tell whether it has been touched since */
    content: JSON.stringify(answers),
    canAdvance: !!question && answered(selected),
    valid: pending.every((p) => answered(answers[p.callId])),
    replies: () => pending.map((p) => answerOf(p.callId, answers[p.callId])),
    reset: () => {
      reply({})
      move(0)
    },
  }
}
export type Quiz = ReturnType<typeof useQuiz>
