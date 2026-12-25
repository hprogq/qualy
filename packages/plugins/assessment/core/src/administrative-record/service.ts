import { makeRecordJudging } from './judging.ts'
import type { AdministrativeRecordDeps } from './model.ts'
import { makeRecordPreview, type RecordPreview } from './previewing.ts'
import { makeRecording, type Recording } from './recording.ts'
import { makeRevoking, type Revoking } from './revoking.ts'

// One administrative finding, settled on a group of people.
//
// The shape of the act, before any of it is written. Choosing is done
// against this round's own roster (§32.78), so what comes back here is
// already the population the caller may act on; what this adds is everything
// that can still refuse a particular person, and the one hash that says
// which people were confirmed.
//
// Two kinds of refusal, and they are not interchangeable. Something wrong
// with the ACT - a question that moved, a round closed, a determination the
// calculator will not take - refuses the whole thing, because no subset of
// the people fixes it. Something wrong with a PERSON - already at their
// limit for this question, the recorder themselves - leaves that person out:
// nobody like that is counted with their unit, and whoever was named is told
// of before anything is confirmed.
//
// The arithmetic is proven once. Every person here gets the same
// determination, so there is one thing to prove, and it is proven before a
// transaction rather than inside one.

export type AdministrativeRecordMethods = RecordPreview & Recording & Revoking

export const makeAdministrativeRecordMethods = (
  deps: AdministrativeRecordDeps,
): AdministrativeRecordMethods => {
  const judging = makeRecordJudging(deps)
  return {
    ...makeRecordPreview(deps),
    ...makeRecording(deps, judging),
    ...makeRevoking(deps),
  }
}
