import { type AttentionMethods, makeAttentionMethods } from './attention.ts'
import { type CourseMethods, makeCourseMethods } from './course.ts'
import type { EntryDeps } from './deps.ts'
import { type FilingMethods, makeFilingMethods } from './filing.ts'
import { type InterventionMethods, makeInterventionMethods } from './intervention.ts'
import { makeEntryPresenting } from './presenting.ts'
import { makeEntryQuestion } from './question.ts'
import { type EntryReading, makeEntryReading } from './reading.ts'
import { makeStatusMethods, type StatusMethods } from './status.ts'

// One person's claim on one question: created, revised, submitted, withdrawn.
//
// Everything here answers to one rule: the server decides who is speaking.
// The client never submits a source, an actor or a subject - the route, the
// item's entry source and the caller's own standing derive all three - and
// the resource policy below is the third authorization layer, asked after
// authority (is this person anyone here) and the phase gate (is this act
// open now).
//
// Attachments cross into storage inside the same transaction that writes the
// revision: a payload that cites a file and the row that binds the file are
// one fact, or neither is.

export interface EntryMethods
  extends
    FilingMethods,
    StatusMethods,
    EntryReading,
    CourseMethods,
    InterventionMethods,
    AttentionMethods {}

export const makeEntryMethods = (deps: EntryDeps): EntryMethods => {
  const presenting = makeEntryPresenting(deps)
  const question = makeEntryQuestion(deps)
  return {
    ...makeFilingMethods(deps, presenting, question),
    ...makeStatusMethods(deps, presenting, question),
    ...makeEntryReading(deps, presenting),
    ...makeInterventionMethods(deps, presenting),
    ...makeAttentionMethods(deps),
    ...makeCourseMethods(deps),
  }
}
