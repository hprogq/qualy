// The last part of the story again, over a database in which the rest of it
// was told: for working on it without the semesters.
//
//   QUALY_DEMO_KEEP=data/keep.bin …/seed.ts        once; leaves <database>_kept
//   node tools/demo/seed-today.ts data/keep.bin    over a copy of that

import fs from 'node:fs'
import { deserialize } from 'node:v8'
import { Effect } from 'effect'
import { Pool } from 'pg'
import { productRootFor } from '@qualy/assembly'
import { installProductMessages } from '@qualy/text/node'
import { manifestPath } from '../lib/manifest.ts'
import { demoAccountsFrom } from './accounts.ts'
import { CALENDAR } from './calendar.ts'
import { runOverDemo, runSeedingHooks } from './runtime.ts'
import { Story } from './seed/context.ts'
import { makeNames } from './seed/names.ts'
import { randomStream } from './seed/random-stream.ts'
import { personaPassword } from './seed/personas.ts'
import { fillToday, type TodayInput } from './seed/today.ts'
import { demoUrl } from './target.ts'
import { Timeline } from './timeline.ts'

const [kept] = process.argv.slice(2)
if (kept === undefined) throw new Error('say which file a run kept (QUALY_DEMO_KEEP)')
const found = deserialize(fs.readFileSync(kept)) as Pick<
  TodayInput,
  'world' | 'library' | 'versions'
> & { readonly history: readonly { readonly batchId: string; readonly status: string }[] }
const url = demoUrl()
await installProductMessages(productRootFor(manifestPath()))
const timeline = new Timeline(() => new Pool({ connectionString: url, max: 1 }))
await timeline.begin()
const story = new Story(timeline, CALENDAR.now)
await runOverDemo(
  url,
  Effect.gen(function* () {
    yield* story.step(runSeedingHooks)
    yield* fillToday({
      ...found,
      world: { ...found.world, nextName: makeNames(randomStream('names', 'today')) },
      story,
      accounts: demoAccountsFrom(process.env),
      running: found.history.find(({ status }) => status === 'active')!.batchId,
      password: personaPassword()!,
    })
  }) as Effect.Effect<void, unknown, never>,
)
await timeline.rest()
console.log(`${timeline.windows.length} steps`)
