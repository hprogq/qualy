import { Effect } from 'effect'
import { sql } from 'kysely'
import { Assessment } from '@qualy/plugin-assessment/testkit'
import { runSql } from '@qualy/plugin-database/testkit'
import type { Ask } from '../asks.ts'
import type { Claim } from '../claims.ts'
import { principalOf, type Random, type Story } from '../context.ts'
import { type Episode, TRIAL_ITEM } from '../episodes.ts'
import { buildTermItems, reviewPolicyOf, scoringConfigOf, type Versions } from '../items.ts'
import { openingDescription, STAGING } from '../stages.ts'
import { LIVE_TERM_STOP, liveStagingOf, liveTermScenes, TermQueue } from '../term-scenes.ts'
import type { Student, World } from '../world.ts'
import { type Library, noteRoundPoints } from '../library.ts'
import { dayAt, specOf, type TermPlan } from './plan.ts'

// A term set up: its batch, its questions, the people in it, and everything
// the rest of its story is told with.

export interface Filed {
  readonly entryId: string
  readonly student: Student
  readonly claim: Claim
  instanceId: string | null
  status: 'draft' | 'in_review' | 'approved' | 'rejected' | 'needs_revision'
  revised: boolean
  appealed: boolean
  /** an episode's claim, which the random appeals and reviews leave alone */
  readonly scripted: boolean
  /** the last ask made on the claim, which the student answers with its picture */
  asked: Ask | null
  /** what the claim says now, and the pictures it cites, uploaded as `attachments` */
  payload: Readonly<Record<string, unknown>>
  pictures: readonly string[]
  attachments: readonly string[]
}

/** a picture a student uploads, under the name they give it */
export interface Picture {
  readonly asset: string
  readonly filename: string
}

export interface TermInput {
  readonly world: World
  readonly plan: TermPlan
  /** what the student a visitor signs in as goes through this term (episodes.ts `episodesOf`) */
  readonly episodes: readonly Episode[]
  readonly versions: Versions
  /** the regulations and lists in force as the round is set up */
  readonly library: Library
  readonly story: Story
  readonly random: Random
  /** people who go on leave during this term, chosen before it starts */
  readonly onLeave: readonly Student[]
  /** the student a visitor signs in as, whose term is written out (episodes.ts) */
  readonly persona: Student
  /** Stop with real unfinished work and keep filing, review and appeals open. */
  readonly active?: boolean
}

export const setUpTerm = (input: TermInput) =>
  Effect.gen(function* () {
    const { world, plan, episodes, versions, story, random, persona, onLeave, active } = input
    const staging = active ? liveStagingOf(STAGING[plan.term]) : STAGING[plan.term]
    // what the batch says of itself, as the lead changes it over the term
    const announcement = { text: openingDescription(staging, episodes) }
    const scoped = staging.scoped
    const assessment = yield* Assessment
    const t = world.tenantId
    const lead = principalOf(t, world.staff.manager.id)
    const counsellors = world.staff.counsellors.map((one) => principalOf(t, one.id))
    const at = (days: number, time: string) => dayAt(plan.day, days, time)
    const deadline = at(5, '00:00')

    // --- setting the batch up ---------------------------------------------

    story.set(at(-3, '14:20'))
    const batch = yield* story.step(
      assessment.createBatch(
        t,
        {
          name: plan.name,
          descriptionMd: announcement.text,
          materialRange: plan.material,
          import: {
            orgNodeIds: [world.grade],
            userTypeIds: [world.userTypes.student, world.userTypes.demoStudent],
          },
        },
        lead,
      ),
      120,
    )
    // A term happens on dates of its own, long past by the time anybody opens
    // the demonstration: with deadlines, everything its scenes leave waiting
    // would have run out before it was looked at.
    yield* story.step(assessment.updateBatch(t, batch.id, { responseTerms: null }, lead), 60)
    yield* story.step(
      assessment.replacePlan(t, batch.id, { specs: staging.stages.map(specOf) }, lead),
      300,
    )
    const built = yield* buildTermItems(
      world,
      plan.term,
      batch.id,
      versions,
      story,
      lead,
      input.library,
    )
    yield* story.step(noteRoundPoints(lead, batch.id), 120)
    const items = new Map(built.items)
    if (episodes.some((episode) => episode.kind === 'item-void')) {
      // a question tried for this term, and voided a day into filing
      const trial = yield* story.step(
        assessment.createItem(
          t,
          batch.id,
          {
            itemType: 'evidence',
            title: TRIAL_ITEM.title,
            scoreGroupId: built.groups.get(TRIAL_ITEM.group)!,
            maxEntries: TRIAL_ITEM.maxEntries,
            sortOrder: items.size,
            config: {
              entryChannels: ['participant'],
              formConfig: { fields: TRIAL_ITEM.fields },
              scoringConfig: scoringConfigOf(TRIAL_ITEM, versions),
              reviewPolicy: reviewPolicyOf(world),
            },
          },
          lead,
        ),
        40,
      )
      yield* story.step(assessment.setItemStatus(t, trial.id, { status: 'active' }, lead), 20)
      items.set(TRIAL_ITEM.key, { id: trial.id, spec: TRIAL_ITEM })
    }
    const participants = new Map<string, string>()
    for (const row of (
      (yield* runSql(
        sql`select id, user_id from batch_participants where batch_id = ${batch.id}`,
      )) as { rows: { id: string; user_id: string }[] }
    ).rows) {
      participants.set(row.user_id, row.id)
    }
    const present = world.students.filter((student) => participants.has(student.id))

    const queue = new TermQueue(story, active ? at(...LIVE_TERM_STOP) : undefined)
    const personaClaims = [
      ...episodes.flatMap((episode) =>
        [episode.first, episode.claim, episode.refiled].filter((claim) => claim !== undefined),
      ),
      ...(scoped === undefined ? [] : [scoped.persona.claim]),
    ]
    const liveScenes = active
      ? liveTermScenes(
          present.filter((student) => !onLeave.some((away) => away.id === student.id)),
          persona,
          world.cast.classLead,
          new Map([[persona.id, personaClaims]]),
        )
      : []
    const itemOf = (key: string) => items.get(key)!
    const asStudent = (student: Student) => principalOf(t, student.id)
    /** the round a claim stands on now, whoever opened it */
    const currentRoundOf = (entryId: string) =>
      Effect.map(
        runSql(sql`select current_review_instance_id as id from entries where id = ${entryId}`),
        (found) => (found as { rows: { id: string | null }[] }).rows[0]?.id ?? null,
      )
    /** every claim of the term, in the order they were filed */
    const filed: Filed[] = []

    return {
      world,
      plan,
      episodes,
      story,
      random,
      persona,
      onLeave,
      staging,
      scoped,
      announcement,
      assessment,
      t,
      lead,
      counsellors,
      at,
      deadline,
      batch,
      items,
      participants,
      present,
      queue,
      personaClaims,
      liveScenes,
      itemOf,
      asStudent,
      currentRoundOf,
      filed,
    }
  })

export type TermSetting = Effect.Success<ReturnType<typeof setUpTerm>>
