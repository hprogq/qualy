import path from 'node:path'
import { Effect } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable } from '@qualy/plugin-database/testkit'
import { FormulaLibrary } from '@qualy/plugin-assessment-formula/testkit'
import { scriptedProvider } from '@qualy/plugin-llm/testkit'
import { installProductMessages } from '@qualy/text/node'
import { parametersFrom } from '../src/formula/parameters.ts'
import { formulaTools } from '../src/server/formula-ability.ts'
import { example, language, PARAMETERS, sourceOf } from './support/formulas.ts'
import { seed } from './support/stack.ts'
import { LOCALE, call, decisions, says, talk, talkLayer } from './support/talk.ts'

// The ability in a real conversation, from a request to a saved draft: with
// the real library, compiler, permissions and terms, and only the model made
// up. That a card is decided on once, that a grant ends and so on is proved
// for every ability by the platform's own suites.

const examplesAt = (rate: number) => [
  example('一次', 1, String(rate)),
  example('三次', 3, String(rate * 3)),
]

describe.runIf(postgresAvailable)('the assistant and the formula library', () => {
  beforeAll(() => installProductMessages(path.resolve(import.meta.dirname, '../../../../..')))

  it('tells of an example that was changed to pass, and saves it as the card had it', async () => {
    const database = await createTestContext('formula-altered')
    const create = (twice: string) =>
      call('create_formula_draft', {
        name: '志愿服务',
        language,
        source: sourceOf(2),
        parameters: PARAMETERS,
        examples: [example('一次', 1, '2'), example('两次', 2, twice)],
        note: '每次 2 分',
      })
    const provider = scriptedProvider([
      call('open_ability', { code: 'assessment.formula' }),
      create('5'),
      create('4'),
      says('请确认。'),
    ])
    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const { admin } = yield* seed('altered', { empty: true })
          const library = yield* FormulaLibrary
          const { id, service, settled, say, press, cards } = yield* talk(admin, '计分公式', [
            'assessment.formula',
          ])
          const { waiting } = yield* say('志愿服务每次 2 分，帮我写一个公式')
          if (waiting?.kind !== 'permission') throw new Error('it did not ask')
          yield* service.permit(
            admin,
            id,
            { messageId: waiting.messageId, decision: 'allow' },
            LOCALE,
          )
          const [card, ...more] = cards(yield* settled)
          expect(more).toEqual([])
          expect(card).toMatchObject({
            status: 'pending',
            card: {
              examples: [
                { name: '两次', was: '5', expected: '4' },
                { name: '一次', expected: '2' },
              ],
            },
          })
          expect(cards(yield* press(card!.change, 'once'))[0]).toMatchObject({ status: 'done' })
          expect((yield* library.listFunctions({}, admin)).total).toBe(1)
        }).pipe(Effect.provide(talkLayer(database.url, provider, [formulaTools]))),
      )
    } finally {
      await database.dispose()
    }
  }, 60_000)

  it('writes a formula, goes on changing it as allowed, and leaves a change to the editor', async () => {
    const database = await createTestContext('formula-conversation')
    // the ids are only known once something has been made
    const known = { functionId: '' }
    const change = (rate: number, baseRevision: number, more: Record<string, unknown> = {}) =>
      call('change_formula_draft', {
        get functionId() {
          return known.functionId
        },
        baseRevision,
        source: sourceOf(rate),
        examples: examplesAt(rate),
        note: `改为每次 ${rate} 分`,
        ...more,
      })
    const provider = scriptedProvider([
      call('open_ability', { code: 'assessment.formula' }),
      call('search_formulas', { query: '志愿' }),
      call('create_formula_draft', {
        name: '志愿服务',
        language,
        source: sourceOf(2),
        parameters: PARAMETERS,
        examples: examplesAt(2),
        note: '每次 2 分，最多 9 次',
      }),
      says('每次 2 分，最多 9 次。'),
      // the second message: a change its card is asked about
      change(3, 1),
      says('会改为每次 3 分。'),
      // the third: one that may go on by itself
      change(4, 2),
      says('也改好了。'),
      // the fourth: decided on in the editor
      change(5, 3),
      says('会改为每次 5 分。'),
      // the fifth asks what holds now
      says('每次 5 分，示例以你保存的为准。'),
    ])
    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const { admin, t } = yield* seed('conversation', { empty: true })
          const library = yield* FormulaLibrary
          const { id, service, settled, say, press, cards, steps } = yield* talk(
            admin,
            '计分公式',
            ['assessment.formula'],
          )
          const drafts = library.listFunctions({}, admin)

          const asked = yield* say('志愿服务每次 2 分，帮我写一个公式')
          // asked for the ability first, then everything goes on by itself
          expect(asked.waiting).toMatchObject({
            kind: 'permission',
            ability: {
              name: '公式编写',
              operations: [
                { label: '新建公式草稿', always: false },
                { label: '修改公式草稿', always: false },
                { label: '发布公式', always: true },
              ],
            },
          })
          if (asked.waiting?.kind !== 'permission') throw new Error('it did not ask')
          const { messageId } = asked.waiting
          yield* service.permit(admin, id, { messageId, decision: 'allow' }, LOCALE)
          const offered = yield* settled
          expect(steps(offered)).toEqual([['查找公式', '志愿', '未找到']])
          const [first] = cards(offered)
          expect(first).toMatchObject({
            status: 'pending',
            operation: '新建公式草稿',
            object: { type: 'formula', label: '公式', id: null, name: '志愿服务', version: null },
            note: '每次 2 分，最多 9 次',
            undo: '可归档该草稿',
            affects: null,
            choices: ['operation'],
            component: 'assessment-assist/formula-card',
            card: { kind: 'create', inputs: ['次数', '奖项'], passed: 2 },
            detail: false,
          })
          expect((yield* drafts).total).toBe(0)

          const made = yield* press(first!.change, 'once')
          const { items } = yield* drafts
          known.functionId = items[0]!.id
          expect(cards(made)[0]).toMatchObject({
            status: 'done',
            by: 'card',
            object: { id: known.functionId, version: '修订 1' },
          })

          const second = cards(yield* say('改成每次 3 分'))[1]!
          expect(second).toMatchObject({
            status: 'pending',
            operation: '修改公式草稿',
            object: { id: known.functionId, name: '志愿服务', version: '修订 1' },
            choices: ['object', 'operation'],
            card: { kind: 'change', lines: { added: 10, removed: 10 }, examples: { changed: 2 } },
            detail: true,
          })
          expect(cards(yield* press(second.change, 'object'))[1]).toMatchObject({
            status: 'done',
            grant: 'object',
            object: { version: '修订 2' },
          })

          // nobody is asked about the next one
          expect(cards(yield* say('改成每次 4 分'))[2]).toMatchObject({
            status: 'done',
            by: 'grant',
            object: { version: '修订 3' },
          })
          yield* service.revokeGrant(admin, id, second.change)

          const fourth = cards(yield* say('改成每次 5 分'))[3]!
          expect(fourth).toMatchObject({ status: 'pending' })
          const { detail } = yield* service.detail(admin, id, fourth.change)
          expect(detail).toMatchObject({
            baseRevision: 3,
            base: { source: sourceOf(4) },
            formula: { source: sourceOf(5) },
          })
          yield* library.updateDraft(
            known.functionId,
            {
              expectedDraftRevision: 3,
              draft: {
                source: sourceOf(5),
                parameters: parametersFrom(PARAMETERS).parameters,
                examples: examplesAt(5).slice(0, 1),
              },
            },
            admin,
          )
          yield* service.check(admin, id, fourth.change, LOCALE)
          expect(cards(yield* settled)[3]).toMatchObject({
            status: 'done',
            by: 'page',
            object: { version: '修订 4' },
          })
          // it is told that the examples are not the ones it had sent
          yield* say('现在是怎么算的？')
          const last = JSON.stringify(provider.requests.at(-1)!.body['messages'])
          expect(last).toContain('\\"examples\\":\\"settled\\"')

          expect(yield* decisions(t)).toEqual([
            [null, 'card', 'allowed', null],
            ['assessment.formula.create', 'card', 'done', '1'],
            ['assessment.formula.change', 'card', 'done', '2'],
            ['assessment.formula.change', 'card', 'granted', '1'],
            ['assessment.formula.change', 'grant', 'done', '3'],
            ['assessment.formula.change', 'card', 'revoked', '2'],
            ['assessment.formula.change', 'page', 'done', '4'],
          ])
        }).pipe(Effect.provide(talkLayer(database.url, provider, [formulaTools]))),
      )
    } finally {
      await database.dispose()
    }
  }, 120_000)
})
