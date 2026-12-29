import { Clock, Effect } from 'effect'
import { adviceChanged } from '@qualy/plugin-assessment/plugin'
import { Ai } from '@qualy/plugin-llm/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { setAside } from './server/db.ts'

// Holding a claim against its material, as an institution is told of it
// before it opens it: what is read, on what it rests, how long it is kept.

const m = messageRefs<typeof M>(import.meta.url)

export const CHECK = 'assessment.check'

const MATERIAL = 'check.material'
const PEOPLE = 'check.people'
const OPINIONS = 'check.opinions'
const RULES = 'check.rules'
export const HISTORY = 'check.history'

/** its questions, each to the model a deployment names for it */
export const STEPS = [
  /** copies a page, told nothing of what was filed */
  { id: 'read', kind: 'chat', data: [MATERIAL] },
  /** says where on a crowded page each line stands, and reads a name again from close up */
  { id: 'locate', kind: 'chat', data: [MATERIAL], optional: true },
  /** finds whose it is, and what the material says in each field */
  { id: 'values', kind: 'chat', data: [MATERIAL, PEOPLE, RULES] },
  /** holds the material against each condition */
  { id: 'conditions', kind: 'chat', data: [MATERIAL, PEOPLE, RULES] },
  /** answers what was asked or doubted before */
  { id: 'answers', kind: 'chat', data: [MATERIAL, PEOPLE, OPINIONS, RULES] },
  /** finds, among somebody's other claims, those that mean something near this one */
  { id: 'place', kind: 'embedding', data: [HISTORY], optional: true },
  /** says of each of those whether it is the same thing */
  { id: 'repeats', kind: 'chat', data: [MATERIAL, HISTORY], optional: true },
] as const
export type StepId = (typeof STEPS)[number]['id']

export const checking = Ai.capability({
  code: CHECK,
  name: text(m.ability_name),
  icon: 'scan-search',
  purpose: { id: 'check.purpose', label: text(m.ability_purpose) },
  data: [
    { id: MATERIAL, label: text(m.ability_material), class: 'personal' },
    { id: PEOPLE, label: text(m.ability_people), class: 'personal' },
    { id: HISTORY, label: text(m.ability_history), class: 'personal' },
    { id: OPINIONS, label: text(m.ability_opinions), class: 'personal' },
    { id: RULES, label: text(m.ability_rules), class: 'tenant_content' },
  ],
  retention: [{ id: 'check.kept', label: text(m.ability_kept), duration: 'P3Y' }],
  basis: { id: 'check.consent', label: text(m.ability_basis) },
  steps: STEPS,
  // what was found is shown no more, and what waits finds nothing to do
  onClose: (tenantId) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const gone = yield* setAside({ tenantId }, new Date(now))
      yield* Effect.forEach(
        new Set(gone.map(({ batchId }) => batchId)),
        (batchId) => adviceChanged(tenantId, batchId),
        { discard: true },
      )
    }).pipe(Effect.orDie),
})
