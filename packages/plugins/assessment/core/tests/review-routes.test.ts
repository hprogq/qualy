import { describe, expect, it } from 'vitest'
import type { PolicyStage, ReviewPolicy } from '../src/review/policy.ts'
import {
  ownSteps,
  routesInUse,
  usualRoute,
  type Askable,
  type ReviewedQuestion,
} from '../src/review/routes.ts'

// Which ways through review a round has, whoever asks: the form that offers
// them, and whatever sets a question up without the form.

const askable: Askable = {
  roles: [{ id: 'lead' }, { id: 'counsellor' }],
  orgTypes: [{ id: 'class' }, { id: 'college' }],
}

let made = 0
const at = (label: string, roleIds = ['lead'], nodeTypeId = 'class'): PolicyStage => ({
  id: `s${(made += 1)}`,
  label,
  selector: { kind: 'roleAt', nodeTypeId, roleIds },
  quorum: { type: 'any' },
})
const nearest = (label: string, roleId = 'counsellor'): PolicyStage => ({
  id: `s${(made += 1)}`,
  label,
  selector: { kind: 'nearestRole', roleId },
  quorum: { type: 'any' },
})
const question = (
  title: string,
  normal: readonly PolicyStage[],
  escalation: readonly PolicyStage[] = [],
  over: Partial<ReviewedQuestion> = {},
): ReviewedQuestion => ({
  id: title,
  title,
  itemType: 'evidence',
  status: 'active',
  scoreGroupId: 'conduct',
  currentRevision: {
    reviewPolicy: { normal: { stages: normal }, escalation: { stages: escalation } },
  },
  ...over,
})
const titles = (routes: ReturnType<typeof routesInUse>) =>
  routes.map(({ questions }) => questions.map(({ title }) => title))

describe('the ways through review a round has in use', () => {
  it('puts questions together by whom their steps ask, and the way most go first', () => {
    const all = { ...at('Together'), quorum: { type: 'all' as const } }
    const routes = routesInUse(
      [
        question('one step', [at('Class')]),
        question('two steps', [at('Class', ['lead', 'counsellor']), nearest('College')]),
        question('the same two', [at(' Class ', ['counsellor', 'lead']), nearest('College')]),
        question('another name', [at('Grade')]),
        question('a panel', [at('Class')], [all, nearest('College')]),
      ],
      askable,
    )
    expect(titles(routes)).toEqual([
      ['two steps', 'the same two'],
      ['one step'],
      ['another name'],
      ['a panel'],
    ])
  })

  it('passes over what says nothing about how the round reviews, and steps that ask nobody', () => {
    const routes = routesInUse(
      [
        question('withdrawn', [at('Class')], [], { status: 'voided' }),
        question('granted to all', [at('Class')], [], { itemType: 'constant' }),
        question('not reviewed', []),
        question('unnamed step', [at('')]),
        question('role gone', [at('Class', ['nobody'])]),
        question('unit gone', [at('Class', ['lead'], 'faculty')]),
        question('nearest gone', [nearest('College', 'nobody')]),
        question('one of two gone', [at('Class', ['nobody', 'lead'])]),
      ],
      askable,
    )
    expect(titles(routes)).toEqual([['one of two gone']])
    expect(routes[0]!.policy.normal[0]!.selector).toMatchObject({ roleIds: ['lead'] })
  })

  it('is usually the way of the group, or of the round where the group has none', () => {
    const items = [
      question('a', [at('Class')], [], { scoreGroupId: 'sports' }),
      question('b', [nearest('College')]),
      question('c', [nearest('College')]),
    ]
    const label = (group: string) =>
      usualRoute(items, group, askable)?.policy.normal.map((stage) => stage.label)
    expect(label('sports')).toEqual(['Class'])
    expect(label('conduct')).toEqual(['College'])
    expect(label('empty')).toEqual(['College'])
    expect(usualRoute([], 'conduct', askable)).toBeUndefined()
  })

  it('is taken over under names of its own, but for the steps that were there', () => {
    const held = at('Class')
    const had: ReviewPolicy = { normal: [held], escalation: [] }
    const taken: ReviewPolicy = {
      normal: [at('Class'), at('Class'), nearest('College')],
      escalation: [nearest('College')],
    }
    const named: string[] = []
    const own = ownSteps(taken, had, (stage, route, place) => {
      named.push(`${route} ${place} ${stage.label}`)
      return `n${named.length}`
    })
    expect(own.normal.map(({ id }) => id)).toEqual([held.id, 'n1', 'n2'])
    expect(own.escalation.map(({ id }) => id)).toEqual(['n3'])
    expect(named).toEqual(['normal 1 Class', 'normal 2 College', 'escalation 0 College'])
    // nothing but the names differs
    expect(own.normal[2]).toEqual({ ...taken.normal[2], id: 'n2' })
  })
})
