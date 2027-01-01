import { Effect, Schema as S } from 'effect'
import { literal } from '@qualy/text'
import { Assistant } from '../../src/capability.ts'

// A second ability, next to the rooms and with nothing to do with them: it
// only reads. What one of them may be used for says nothing about the other.

export const people = Assistant.capability({
  code: 'people.directory',
  name: literal('Staff directory'),
  permission: 'llm.tenant.manage',
  purpose: { id: 'people.directory.search', label: literal('Look somebody up') },
  data: [{ id: 'people.names', label: literal('Names of colleagues'), class: 'synthetic' }],
  objects: ['person'],
  operations: {},
  guide: 'Look a colleague up by name. Several can have the same one.',
  offers: literal('look a colleague up'),
})

const find = people.read({
  name: 'find_person',
  description: 'Find colleagues by name.',
  parameters: { name: S.String },
  result: S.Struct({ people: S.Array(S.Struct({ id: S.String, name: S.String })) }),
  object: 'person',
  say: () => ({ doing: literal('Looking somebody up'), label: literal('Look somebody up') }),
  // nothing to see of nobody
  card: ({ people }) =>
    people.length === 0
      ? undefined
      : {
          title: literal('同事'),
          blocks: [
            {
              kind: 'things',
              items: people.map(({ id, name }) => ({
                name,
                end: literal('在岗'),
                object: { type: 'person', id },
              })),
            },
          ],
          page: { id: 'rooms/list' },
        },
})

export const peopleTools = Assistant.tools(
  people,
  { find },
  Effect.succeed({
    find: ({ name }) => Effect.succeed({ people: [{ id: 'p-1', name: `${name} of the archive` }] }),
  }),
)
