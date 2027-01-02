import { CALENDAR } from '../../calendar.ts'
import { Effect } from 'effect'
import type { ItemSpec } from '../../rules.ts'
import { scoringConfigOf } from '../items.ts'
import { noteRoundPoints, partsOf } from '../library.ts'
import type { SelectionPolicies } from './policies.ts'
import {
  GROUPS,
  SELECTION_DESCRIPTION,
  SELECTION_NAME,
  SELECTION_ITEMS,
  SELECTION_PHASES,
} from './rules.ts'
import type { SelectionBase } from './setting.ts'

// The selection's batch: its plan, its score tree and its questions.

export const setUpBatch = (base: SelectionBase, { policy, conductPolicy }: SelectionPolicies) =>
  Effect.gen(function* () {
    const { world, versions, story, history, assessment, t, lead, ago } = base
    // The selection is applied for: the roster is the students who signed
    // up with their class, not the grade. The batch is run from the grade,
    // which is where its staff come from, and holds nobody until the lead
    // enters the sign-up list.
    story.set(ago(20, '14:30'))
    const batch = yield* story.step(
      assessment.createBatch(
        t,
        {
          name: SELECTION_NAME,
          descriptionMd: SELECTION_DESCRIPTION,
          materialRange: {
            start: CALENDAR.first.material.start,
            end: CALENDAR.last.material.end,
          },
          import: { orgNodeIds: [world.grade], userTypeIds: [] },
        },
        lead,
      ),
      300,
    )
    // The one round told by how long ago it was, and so the one that shows
    // deadlines: long enough that what its scenes leave waiting, two weeks
    // back at the most, is still waiting for a week after it was seeded.
    yield* story.step(
      assessment.updateBatch(t, batch.id, { responseTerms: { min: 3, max: 21, preset: 7 } }, lead),
      60,
    )
    yield* story.step(
      assessment.replacePlan(
        t,
        batch.id,
        { specs: SELECTION_PHASES.map((phase) => ({ ...phase })) },
        lead,
      ),
      300,
    )

    // the score tree, a level at a time
    const groupIds = new Map<string, string>()
    for (const depth of [0, 1, 2]) {
      const current = yield* assessment.listScoreGroups(t, batch.id, lead)
      const kept = current.groups.map((group) => ({
        id: group.id,
        name: group.name,
        parentGroupId: group.parentGroupId,
        cap: group.cap,
        floor: group.floor,
      }))
      const depthOf = (key: string): number => {
        const group = GROUPS.find((one) => one.key === key)!
        return group.parent === null ? 0 : 1 + depthOf(group.parent)
      }
      const adding = GROUPS.filter((group) => depthOf(group.key) === depth).map((group) => ({
        name: group.name,
        parentGroupId: group.parent === null ? null : groupIds.get(group.parent)!,
        cap: group.cap,
        floor: group.floor,
      }))
      const saved = yield* story.step(
        assessment.replaceScoreGroups(
          t,
          batch.id,
          { groups: [...kept, ...adding], expectedVersion: current.version },
          lead,
        ),
      )
      for (const row of saved.groups) {
        const group = GROUPS.find((one) => one.name === row.name)
        if (group !== undefined) groupIds.set(group.key, row.id)
      }
    }

    const items = new Map<string, { id: string; spec: ItemSpec }>()
    for (const [order, original] of SELECTION_ITEMS.entries()) {
      const spec = {
        ...original,
        fields: original.fields.map((field) => ({
          ...field,
          label: field.label.replace('六学期', `${history.length} 学期`),
        })),
      }
      const created = yield* story.step(
        assessment.createItem(
          t,
          batch.id,
          {
            itemType: 'evidence',
            title: spec.title,
            scoreGroupId: groupIds.get(spec.group)!,
            maxEntries: spec.maxEntries,
            sortOrder: order,
            config: {
              entryChannels: [spec.channel as 'participant' | 'administrative'],
              formConfig: { fields: spec.fields },
              scoringConfig: scoringConfigOf(spec, versions),
              reviewPolicy: spec.key === 'conduct' ? conductPolicy : policy(false),
              ...partsOf(spec.key, base.library, 'selection'),
            },
          },
          lead,
        ),
        40,
      )
      yield* story.step(assessment.setItemStatus(t, created.id, { status: 'active' }, lead), 20)
      items.set(spec.key, { id: created.id, spec })
    }
    yield* story.step(noteRoundPoints(lead, batch.id), 120)
    const phases = yield* assessment.getPlan(t, batch.id, lead)
    return { batch, items, phases }
  })
