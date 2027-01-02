// Who of the others lets a model look over their claims. Most do; one in six
// does not, and a reviewer sees what that comes to. Started by served.ts, once
// the institution has opened it.
//
//   node tools/demo/agree.ts <batch>...

import { Effect } from 'effect'
import { sql } from 'kysely'
import { productRootFor } from '@qualy/assembly'
import { OwnAgreements } from '@qualy/plugin-agreements/testkit'
import { runSql } from '@qualy/plugin-database/testkit'
import { installProductMessages } from '@qualy/text/node'
import { manifestPath } from '../lib/manifest.ts'
import { runOverDemo, runSeedingHooks } from './runtime.ts'
import { principalOf } from './seed/context.ts'
import { demoUrl } from './target.ts'

const batches = process.argv.slice(2)
/** as many as there are to look at in front of somebody, and no more to pay for */
const MOST = 60
await installProductMessages(productRootFor(manifestPath()))
await runOverDemo(
  demoUrl(),
  Effect.gen(function* () {
    yield* runSeedingHooks
    const agreements = yield* OwnAgreements
    const { rows } = yield* runSql<{ tenant: string; id: string }>(sql`
      select p.tenant_id as tenant, p.user_id as id
        from batch_participants p
        join entries e on e.participant_id = p.id
        join review_instances ri on ri.id = e.current_review_instance_id
       where p.batch_id = any(${batches}::uuid[]) and e.source = 'self' and ri.state = 'active'
         and not exists (select 1 from agreement_answers a where a.user_id = p.user_id)
       group by 1, 2
       order by max(ri.created_at) desc, 2
       limit ${MOST}`)
    let agreed = 0
    for (const [index, { tenant, id }] of rows.entries()) {
      const as = principalOf(tenant, id)
      for (const { code, told } of yield* agreements.of(as, 'zh-CN')) {
        if (told === null) continue
        const answer = index % 6 === 5 ? 'declined' : 'agreed'
        yield* agreements.answer(as, code, { answer, digest: told.digest }, 'zh-CN')
        if (answer === 'agreed') agreed += 1
      }
    }
    console.log(`${String(agreed)} of ${String(rows.length)} others agreed`)
  }) as Effect.Effect<void, unknown, never>,
)
