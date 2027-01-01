import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { Regulations } from '@qualy/plugin-assessment-basis/plugin'
import type { DeclaredMaterial } from '@qualy/plugin-assistant/plugin'
import { CharterNotFound } from '@qualy/plugin-assessment-basis/errors'
import { clauses } from '../src/server/clauses.ts'

// Clauses that go along with a message: who may read them, and in which
// round, is asked of the regulations again when it is sent.

const CLAUSE = '0199a0b0-0000-7000-8000-000000000001'
const BATCH = '0199a0b0-0000-7000-8000-0000000000b1'
const reader = {
  principal: { tenantId: 't', userId: 'u', sessionId: 's' },
  locale: 'zh-CN' as const,
}

describe('clauses that go along with a message', () => {
  it('are asked for by the round they were chosen in, and lead to their charter', async () => {
    const asked: unknown[] = []
    const regulations = Regulations.of({
      list: () => Effect.succeed({ items: [], total: 0, pages: 1 }),
      units: () => Effect.succeed([]),
      bringIn: () => Effect.fail(new CharterNotFound()),
      find: () => Effect.succeed([]),
      read: () => Effect.fail(new CharterNotFound()),
      toGoBy: () => Effect.succeed(null),
      ofQuestion: () => Effect.succeed([]),
      chosen: (as, ids, locale) =>
        Effect.sync(() => {
          asked.push([as.userId, ids, locale])
          return [
            {
              cite: '《培训管理办法》第一条',
              name: '第一条 计分',
              clauseId: CLAUSE,
              charterId: 'c-1',
              charter: '培训管理办法',
              topic: '计分',
              text: '每学时一分。',
              under: [],
            },
          ]
        }),
    })
    const { material } = (clauses as unknown as { readonly value: DeclaredMaterial<Regulations> })
      .value
    const read = await Effect.runPromise(
      material.read.pipe(Effect.provideService(Regulations, regulations)),
    )
    const texts = await Effect.runPromise(
      read(
        [
          { id: CLAUSE, within: { type: 'assessment-batch', id: BATCH } },
          { id: CLAUSE, within: { type: 'office', id: 'o' } },
          { id: 'not one of ours' },
        ],
        reader,
      ),
    )
    // a round is what it was chosen in, and nothing else counts as one
    expect(asked).toEqual([
      [
        'u',
        [
          { id: CLAUSE, batchId: BATCH },
          { id: CLAUSE, batchId: undefined },
        ],
        'zh-CN',
      ],
    ])
    expect(texts).toEqual([
      {
        name: '第一条 计分',
        cite: '《培训管理办法》第一条',
        text: '每学时一分。',
        object: { type: 'assessment-charter', id: 'c-1', name: '培训管理办法' },
      },
    ])
  })
})
