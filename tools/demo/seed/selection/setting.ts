import { Effect } from 'effect'
import { sql } from 'kysely'
import { Assessment } from '@qualy/plugin-assessment/testkit'
import { runSql } from '@qualy/plugin-database/testkit'
import type { SeedOptions } from '../../options.ts'
import type { Ask } from '../asks.ts'
import { principalOf, type Random, type Story } from '../context.ts'
import type { Versions } from '../items.ts'
import type { Library } from '../library.ts'
import { EventQueue } from '../queue.ts'
import type { SelectionHistory } from '../selection-scenes.ts'
import type { Student, World } from '../world.ts'
import { appointReviewers } from './appointing.ts'
import { setUpBatch } from './batch.ts'
import { castSelection } from './cast.ts'
import { policiesOf } from './policies.ts'

// The selection set up: its batch, who applies, and everything the rest of
// its story is told with.

export interface SelectionInput {
  readonly world: World
  readonly versions: Versions
  readonly library: Library
  readonly story: Story
  readonly random: Random
  /** Explicit source batches, including the current term's provisional results. */
  readonly history: readonly SelectionHistory[]
  readonly options: SeedOptions
  /** the real moment the story treats as now */
  readonly now: Date
  /** who the demonstration signs in as, by account */
  readonly personas: Readonly<Record<'student' | 'class-lead' | 'counsellor' | 'lead', string>>
  /** the students away on leave or gone, by id */
  readonly away: ReadonlySet<string>
}

export interface Filed {
  entryId: string
  student: Student
  item: string
  payload: Record<string, unknown>
  proof: string
  instanceId: string | null
  /** judged by the scene that filed it, never by chance */
  scripted: boolean
  /** the last ask made on the claim, which the student answers with its picture */
  asked: Ask | null
  /** the uploads the claim cites now */
  attachments: readonly string[]
  /** Chance belongs to this filing, independent of other applicants' events. */
  random: Random
}

export const DAY = 86_400_000

/** what every part of setting it up works with */
const baseOf = (input: SelectionInput) =>
  Effect.gen(function* () {
    const { world, now } = input
    const assessment = yield* Assessment
    const t = world.tenantId
    const lead = principalOf(t, world.staff.manager.id)
    const counsellors = world.staff.counsellors.map((one) => principalOf(t, one.id))
    const ago = (days: number, time: string) => {
      const day = new Date(now.getTime() - days * DAY + 8 * 3_600_000).toISOString().slice(0, 10)
      return new Date(`${day}T${time}:00+08:00`)
    }
    return { ...input, assessment, t, lead, counsellors, ago }
  })

export type SelectionBase = Effect.Success<ReturnType<typeof baseOf>>

export const setUpSelection = (input: SelectionInput) =>
  Effect.gen(function* () {
    if (input.history.length === 0)
      return yield* Effect.die(new Error('Selection requires at least one explicit source term'))
    const base = yield* baseOf(input)
    const { story, assessment, t, lead, ago, options, now } = base
    const { majorReviewer, teachers } = yield* appointReviewers(base)
    const policies = policiesOf(input.world, majorReviewer)
    const { batch, items, phases } = yield* setUpBatch(base, policies)
    const people = yield* castSelection(base)

    // the lead enters the sign-up list the day before material opens
    story.set(ago(17, '16:00'))
    yield* story.step(
      assessment.addParticipants(
        t,
        batch.id,
        { userIds: people.applicants.map((one) => one.id) },
        lead,
      ),
      60,
    )
    const participants = new Map<string, string>()
    for (const row of (
      (yield* runSql(
        sql`select id, user_id from batch_participants where batch_id = ${batch.id}`,
      )) as {
        rows: { id: string; user_id: string }[]
      }
    ).rows) {
      participants.set(row.user_id, row.id)
    }

    const queue = new EventQueue(story)
    queue.at(ago(16, '09:00'), 'phase', () =>
      Effect.asVoid(
        assessment.advancePhase(
          t,
          batch.id,
          { to: phases[0]!.id, force: true, reason: '按学院通知开始推免材料提交' },
          lead,
        ),
      ),
    )
    const entryEnds = options.stage === 'entry' ? now : ago(6, '00:00')
    if (options.stage !== 'entry') {
      queue.at(entryEnds, 'phase', () =>
        Effect.asVoid(assessment.advancePhase(t, batch.id, { to: phases[1]!.id }, lead)),
      )
    }
    if (options.stage === 'appeal') {
      queue.at(ago(1, '09:00'), 'phase', () =>
        Effect.asVoid(assessment.advancePhase(t, batch.id, { to: phases[2]!.id }, lead)),
      )
    }

    /** every claim of the selection, in the order they were filed */
    const filed: Filed[] = []

    return {
      ...base,
      ...people,
      teachers,
      policies,
      batch,
      items,
      phases,
      participants,
      queue,
      entryEnds,
      filed,
    }
  })

export type SelectionSetting = Effect.Success<ReturnType<typeof setUpSelection>>
