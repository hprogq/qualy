import { Effect } from 'effect'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import { publishInThePast, type Audience } from '@qualy/plugin-assessment-publication/testkit'

// What was published of each round, as its lead would have done it.
//
// Every round whose results were opened to appeals had them published for
// that stage, everybody seeing their own. One that was closed had a last
// publication just before it was, with the class's results side by side and
// places within the class. The selection has a draft waiting for its stage.
//
// Written once the story has its times: a publication is a copy of the round
// as of a moment, and the moment has to be the story's.

const MINUTE = 60_000
const DAY = 86_400_000

const NOTES = {
  first:
    '现将本次测评审核结果予以公示。对审核结果有异议的，请在公示期内在相应申报中提出申诉，逾期不再受理。',
  last: '申诉已处理完毕，现将最终结果予以公示。\n\n- 名次按总分在班级内排列，总分相同的名次并列\n- 对结果有疑问的，请联系辅导员',
  running:
    '现将本学期综合素质考核的阶段性结果予以公示，尚在审核和申诉中的项目暂未计入。对结果有疑问的，请在公示期内提出申诉或联系辅导员。',
  selection:
    '现将推荐免试研究生综合评价结果予以公示。对结果有异议的，请在公示期内提出申诉，并写明理由。',
} as const

interface Stage {
  readonly id: string
  readonly name: string
  readonly entered: Date | null
}

/** a whole minute, which is what somebody would write down */
const minuteOf = (at: number) => new Date(Math.floor(at / MINUTE) * MINUTE)

export const publishStory = ({
  tenantId,
  lead,
  now,
}: {
  tenantId: string
  /** whoever runs the rounds */
  lead: string
  now: Date
}) =>
  Effect.gen(function* () {
    const { rows } = yield* runSql<{
      batch: string
      status: string
      id: string
      name: string
      entered: string | null
    }>(sql`
      select b.id as batch, b.status, p.id, p.display_name as name,
             to_char(p.actual_entry_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as entered
        from assessment_batches b join batch_phases p on p.batch_id = b.id
       order by b.created_at, p.ordinal`)
    const rounds = new Map<string, { status: string; stages: Stage[] }>()
    for (const { batch, status, id, name, entered } of rows) {
      const round = rounds.get(batch) ?? { status, stages: [] }
      round.stages.push({ id, name, entered: entered === null ? null : new Date(entered) })
      rounds.set(batch, round)
    }
    let made = 0
    const publish = (batchId: string, past: Parameters<typeof publishInThePast>[2]) =>
      Effect.tap(publishInThePast(tenantId, batchId, past), () => Effect.sync(() => (made += 1)))

    for (const [batchId, { status, stages }] of rounds) {
      const appeals = stages.find(({ name }) => /申诉$|^结果核对$/.test(name))
      if (appeals?.entered != null) {
        const opened = appeals.entered.getTime()
        yield* publish(batchId, {
          name: '第一次公示',
          notes: NOTES.first,
          // half an hour before the stage, when the last review was in
          asOf: minuteOf(opened - 30 * MINUTE),
          madeAt: new Date(opened - 24 * MINUTE),
          confirmedAt: new Date(opened - 11 * MINUTE),
          by: lead,
          timing: { kind: 'stage', stageId: appeals.id },
          audience: (_round, start) => start,
        })
      } else if (appeals !== undefined && /公示/.test(appeals.name)) {
        const evening = now.getTime() - DAY
        yield* publish(batchId, {
          name: '第一次公示',
          notes: NOTES.selection,
          asOf: minuteOf(evening),
          madeAt: new Date(evening + 6 * MINUTE),
          confirmedAt: null,
          by: lead,
          timing: { kind: 'stage', stageId: appeals.id },
          audience: (round, start) => sideBySide(round.unitTypes, start, '学院'),
        })
      }
      // the semester that is running: how it stands, for everybody to look over
      // before the last of it is settled
      if (status === 'active' && stages.some(({ name }) => name === '材料补报与异议复核')) {
        const made = now.getTime() - 20 * 60 * MINUTE
        yield* publish(batchId, {
          name: '阶段性公示',
          notes: NOTES.running,
          asOf: minuteOf(made - 30 * MINUTE),
          madeAt: new Date(made - 22 * MINUTE),
          confirmedAt: new Date(made - 9 * MINUTE),
          by: lead,
          timing: {
            kind: 'times',
            opensAt: minuteOf(made).getTime(),
            closesAt: minuteOf(made + 6 * DAY).getTime(),
          },
          audience: (round, start) =>
            sideBySide(round.unitTypes, start, '年级', ['班级', '专业', '年级']),
        })
      }
      const closing = stages.at(-1)
      if (status === 'archived' && closing?.name === '归档' && closing.entered !== null) {
        const closed = closing.entered.getTime()
        yield* publish(batchId, {
          name: '最终公示',
          notes: NOTES.last,
          asOf: minuteOf(closed - 60 * MINUTE),
          madeAt: new Date(closed - 52 * MINUTE),
          confirmedAt: new Date(closed - 34 * MINUTE),
          by: lead,
          timing: {
            kind: 'times',
            opensAt: minuteOf(closed - 30 * MINUTE).getTime(),
            closesAt: minuteOf(closed + 7 * DAY).getTime(),
          },
          audience: (round, start) =>
            sideBySide(round.unitTypes, start, '年级', ['班级', '专业', '年级']),
        })
      }
    }
    return made
  })

/** everybody's totals and groups, with everybody's place in each of their units of these kinds */
const sideBySide = (
  kinds: readonly { readonly id: string; readonly name: string }[],
  start: Audience,
  within: string,
  ranks: readonly string[] = [within],
): Audience => {
  const idOf = (name: string) => kinds.find((kind) => kind.name === name)?.id
  const told = ranks.flatMap((name) => idOf(name) ?? [])
  return {
    ...start,
    others: 'groups',
    within: idOf(within) ?? null,
    ranks: told,
    order: told.length === 0 ? 'name' : 'rank',
  }
}
