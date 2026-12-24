import { Effect } from 'effect'
import { fileClaims } from './term/claiming.ts'
import { appealResults, closeTerm } from './term/closing.ts'
import { makeDeciding } from './term/deciding.ts'
import { makeFiling } from './term/filing.ts'
import { makeJudging } from './term/judging.ts'
import { playLateCertificate, playLiveScenes } from './term/live.ts'
import { recordOffices } from './term/offices.ts'
import { playEpisodes } from './term/playing.ts'
import { makeRecording } from './term/recording.ts'
import { makeRerouting } from './term/rerouting.ts'
import { makeReviewing } from './term/reviewing.ts'
import { setUpTerm, type TermInput } from './term/setting.ts'
import { stageTerm } from './term/staging.ts'

// A term from setup to archive, or to its unfinished live demonstration window.
//
//   D-3  the assessment lead sets the batch up: stages, score tree, questions
//   D    filing opens
//   D+1  a counsellor imports what the offices send: grades, youth study,
//        dormitory inspections, student posts
//   D+2  the other counsellor records the rest: study-hall absences,
//        reprimands and the odd commendation
//   D..D+4  students file in the evenings; class leads review as they come,
//        send some back, pass doubts up to the major leads
//   D+5  filing closes; review goes on
//   D+9  first results: appeals open for two and a half days
//   D+11 appeals close; the ones filed are settled
//   D+13 the term is archived
//
// Each term stages these moments its own way (stages.ts): review split in
// two, appeals open longer, rules published before filing, or filing
// reopened for one question while review goes on.
//
// Everything happens through the queue, in story order.

export interface TermOutcome {
  readonly batchId: string
  readonly participants: ReadonlyMap<string, string>
  readonly counts: ReadonlyMap<string, number>
}

export const runTerm = (input: TermInput) =>
  Effect.gen(function* () {
    const term = yield* setUpTerm(input)
    const judgeOf = makeJudging(term)
    const filing = makeFiling(term, (entry, when) => {
      reviewing.review(entry, when)
    })
    const reviewing = makeReviewing(term, judgeOf, filing)
    const recording = makeRecording(term)
    const deciding = makeDeciding(term, judgeOf)
    const rerouteCompetition = makeRerouting(term, reviewing, deciding)

    // Things that fall on one moment happen in the order they were put down,
    // so the order of these lines is part of the story.
    stageTerm(term)
    fileClaims(term, filing)
    recordOffices(term, recording)
    playEpisodes(term, { judgeOf, filing, recording, deciding, rerouteCompetition })
    playLiveScenes(term, { judgeOf, filing, deciding })
    playLateCertificate(term, judgeOf, filing, deciding)
    appealResults(term, reviewing)
    closeTerm(term, judgeOf, filing, reviewing)

    yield* term.queue.drain()
    return {
      batchId: term.batch.id,
      participants: term.participants,
      counts: term.queue.counts,
    } satisfies TermOutcome
  })
