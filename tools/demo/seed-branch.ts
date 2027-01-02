// A semester, or the second college, played on a copy of the database
// (branches.ts). Started by seed.ts and by nothing else.

import { Effect } from 'effect'
import { Pool } from 'pg'
import { productRootFor } from '@qualy/assembly'
import { installProductMessages } from '@qualy/text/node'
import { manifestPath } from '../lib/manifest.ts'
import { played } from './branches.ts'
import { runOverDemo, runSeedingHooks } from './runtime.ts'
import { CALENDAR } from './calendar.ts'
import { Story } from './seed/context.ts'
import { randomStream } from './seed/random-stream.ts'
import { runSecondaryCollege } from './seed/secondary.ts'
import { runTerm, type TermOutcome } from './seed/term.ts'
import type { TermInput } from './seed/term/setting.ts'
import type { World } from './seed/world.ts'
import { rewrite, Timeline } from './timeline.ts'

/** what crosses to another process: everything but what is made of functions */
export type SentWorld = Omit<World, 'nextName'>
export type BranchInput =
  | {
      readonly kind: 'term'
      readonly term: Omit<TermInput, 'world' | 'story' | 'random'>
      readonly world: SentWorld
    }
  | { readonly kind: 'secondary'; readonly world: SentWorld }
export interface BranchAnswer {
  readonly outcome: TermOutcome | null
  readonly steps: number
  readonly moved: number
  readonly seconds: number
}

const { url, input, answered } = played<BranchInput>()
await installProductMessages(productRootFor(manifestPath()))
const began = Date.now()
const open = (max: number) => () => new Pool({ connectionString: url, max })
const timeline = new Timeline(open(1))
await timeline.begin()
const story = new Story(timeline, CALENDAR.now)
const world: World = {
  ...input.world,
  nextName: () => {
    throw new Error('nobody new joins the school in a branch of its story')
  },
}
const outcome = await runOverDemo(
  url,
  Effect.gen(function* () {
    yield* story.step(runSeedingHooks)
    if (input.kind === 'secondary') {
      yield* runSecondaryCollege(world, story)
      return null
    }
    const { term } = input
    return yield* runTerm({
      ...term,
      world,
      story,
      random: randomStream('term', term.plan.term),
      // the same person, as the copy of the world knows them
      persona: world.cast.student,
    })
  }) as Effect.Effect<TermOutcome | null, unknown, never>,
)
await timeline.rest()
const pool = open(4)()
const moved = await rewrite(pool, timeline)
await pool.end()
answered({
  outcome,
  steps: timeline.windows.length,
  moved,
  seconds: Math.round((Date.now() - began) / 1000),
} satisfies BranchAnswer)
