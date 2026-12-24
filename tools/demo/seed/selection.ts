import { Effect } from 'effect'
import { makeActs } from './selection/acts.ts'
import { fileApplications, fileLastAward } from './selection/applications.ts'
import { changeRoute, moveSomebody } from './selection/changing.ts'
import { makeFiling } from './selection/filing.ts'
import { playWorkingGroup } from './selection/group-scenes.ts'
import { importRecords } from './selection/importing.ts'
import { makeJudging } from './selection/judging.ts'
import { playPapers } from './selection/paper-scenes.ts'
import { playClassLeads, playPersona } from './selection/persona-scenes.ts'
import { type SelectionInput, setUpSelection } from './selection/setting.ts'

// The selection for postgraduate recommendation, running now.
//
// Its own rules, simpler than the school's and computable per person:
//
//   推免综合  100
//   ├ 学业成绩   80   the grade point average times 0.8, imported
//   ├ 素质拓展   20
//   │ ├ 竞赛与科研 10   filed by the applicant, judged by a counsellor
//   │ └ 品德与文体 10   the six terms' averages, taken from the six batches
//   │                   this system holds at import time, times 0.4, imported
//   └ 资格材料    0   the application form and the rest, required, unscored
//
// Everything is dated against the moment the seeder runs, so the batch is
// really in the stage it says. What it holds is chosen for a demonstration:
// a review queue with work in it, claims sent back and waiting, an ask for
// more material, one applicant whose class changed since the roster was
// taken - and, unless the change is left for a live demonstration, the day
// the lead added a first review step for majors and moved everything under
// review onto the new route, which left the one major with nobody appointed
// to that step blocked.

export const runSelection = (input: SelectionInput) =>
  Effect.gen(function* () {
    const setting = yield* setUpSelection(input)
    const judgeFor = makeJudging(setting)
    const filing = makeFiling(setting, judgeFor)
    const acts = makeActs(setting, judgeFor, filing)

    // Things that fall on one moment happen in the order they were put down,
    // so the order of these lines is part of the story.
    fileApplications(setting, filing)
    fileLastAward(setting, judgeFor, filing)
    playPapers(setting, judgeFor, acts)
    playPersona(setting, acts)
    playClassLeads(setting, acts)
    playWorkingGroup(setting, acts)
    importRecords(setting, acts)
    changeRoute(setting, filing)
    moveSomebody(setting)

    yield* setting.queue.drain()
    return {
      batchId: setting.batch.id,
      applicants: setting.applicants,
      counts: setting.queue.counts,
      teachers: setting.teachers.map((one) => one.id),
    }
  })
