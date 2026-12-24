import { Effect } from 'effect'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import { randomStream } from '../random-stream.ts'
import { COUNSELLOR_PAPER_STORIES } from '../selection-scenes.ts'
import type { SelectionBase } from './setting.ts'

// Who applies, and whose applications the demonstration follows.

export const castSelection = (base: SelectionBase) =>
  Effect.gen(function* () {
    const { world, history, personas, away, t } = base
    // the applicants: the strongest students of the grade as it stands now,
    // as far as grades go, with the cohort's major shares
    const sourceParticipants: Map<string, string>[] = []
    for (const { batchId } of history) {
      const source = (yield* runSql(
        sql`select id, user_id from batch_participants where batch_id = ${batchId} and tenant_id = ${t}`,
      )) as { rows: { id: string; user_id: string }[] }
      sourceParticipants.push(new Map(source.rows.map((row) => [row.user_id, row.id])))
    }
    const cohort = world.students.filter(
      (student) =>
        student.classKey.startsWith('2023-') &&
        !away.has(student.id) &&
        sourceParticipants.every((participants) => participants.has(student.id)),
    )
    for (const account of ['student', 'class-lead'] as const) {
      if (!cohort.some((student) => student.id === personas[account]))
        return yield* Effect.die(
          new Error(`Selection persona ${account} must have every supplied source term`),
        )
    }
    const persona = cohort.find((student) => student.id === personas.student)
    const leading = new Set([...world.classLeads.values()].flat().concat(world.majorLeads))
    // the student a visitor signs in as always applies, and so do five of
    // their classmates, whose conduct forms their class leads sit on
    const classmates =
      persona === undefined
        ? []
        : cohort
            .filter(
              (student) =>
                student.classKey === persona.classKey &&
                student.id !== persona.id &&
                !leading.has(student.id) &&
                !world.personas.has(student.id),
            )
            .sort((a, b) => b.standing - a.standing)
            .slice(0, 5)
    // and one big data student, whose award the route change leaves with
    // nobody appointed to review it
    const bigData = cohort
      .filter(
        (student) =>
          student.major === 'bd' && !leading.has(student.id) && !world.personas.has(student.id),
      )
      .sort((a, b) => b.standing - a.standing)[0]
    // and the class lead a visitor signs in as, who applies like any other
    // student and whose own conduct form the other lead of the class judges
    const classLead = cohort.find((student) => student.id === personas['class-lead'])
    const first = new Set([
      ...(persona === undefined ? [] : [persona.id]),
      ...classmates.map((one) => one.id),
      ...(bigData === undefined ? [] : [bigData.id]),
      ...(classLead === undefined ? [] : [classLead.id]),
    ])
    const byStanding = [...cohort].sort(
      (a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || b.standing - a.standing,
    )
    const applicants = byStanding.slice(0, 72)
    // the applicants the working group's desk is made of, from other classes;
    // none from big data, whose awards stall at the step nobody holds
    const others =
      persona === undefined
        ? []
        : applicants
            .filter(
              (student) =>
                student.classKey !== persona.classKey &&
                student.major !== 'bd' &&
                !leading.has(student.id) &&
                !world.personas.has(student.id),
            )
            .slice(0, 6)
    const cast = new Set([...first, ...others.map((one) => one.id)])
    const deskStudents = applicants
      .filter((student) => !cast.has(student.id) && !leading.has(student.id))
      .map((student) => ({
        student,
        order: randomStream('selection', 'counsellor-cast', student.number).next(),
      }))
      .sort((a, b) => a.order - b.order)
      .slice(0, COUNSELLOR_PAPER_STORIES.length)
    const deskStories = COUNSELLOR_PAPER_STORIES.flatMap((scene, index) => {
      const student = deskStudents[index]?.student
      return student === undefined ? [] : [{ ...scene, student }]
    })
    for (const scene of deskStories) cast.add(scene.student.id)
    return {
      cohort,
      sourceParticipants,
      persona,
      classmates,
      bigData,
      classLead,
      applicants,
      others,
      cast,
      deskStories,
      leading,
    }
  })
