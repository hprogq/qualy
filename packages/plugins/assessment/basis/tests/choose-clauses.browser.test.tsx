import { Effect } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { ChooseClauses } from '../src/client/choosing/ChooseClauses.tsx'
import { BATCH, CHARTERS, found, questionServer } from './support/question.tsx'
import { apiError, emptyManifest, fakeClient, renderScreen } from './support/screen.tsx'

// Clauses chosen to be handed on: out of the charters of the round on the
// page, or where there is none, out of those that come to the reader.

const [HANDBOOK, FILING] = CHARTERS
const HOURS = found(1, '第三条', { topic: '时长', body: '每次记录不少于 2 小时。' })
const YEARLY = found(2, '第四条', { topic: '上限', body: '全年不超过 90 小时。' })
const STAMP = found(3, '第二条', { topic: '盖章', body: '归档材料须盖章。' }, FILING)

const chooser = page.getByTestId('choose-clauses')
const lines = () => chooser.getByTestId('pick-clause')
const pages = [
  {
    id: 'assessment/batch-items',
    path: '/assessment/batches/:batchId/items',
    layout: 'app-shell/v1',
    ...{ within: { type: 'assessment-batch', param: 'batchId' } },
  },
  { id: 'assessment-basis/charters', path: '/library/charters', layout: 'app-shell/v1' },
]
const open = async (
  given: { act?: string; held?: readonly { id: string; name: string }[] },
  route: string,
  library: Record<string, unknown> = {},
) => {
  const onTake = vi.fn()
  const onClose = vi.fn()
  await renderScreen({
    client: fakeClient({
      app: { getManifest: { ...emptyManifest(), pages } },
      assessmentBasis: {
        ...Object.fromEntries(
          ['listCharters', 'searchCharters', 'getCharter', 'getCharterContent'].map((name) => [
            name,
            () => Effect.die(new Error(`nobody asks for ${name} here`)),
          ]),
        ),
        ...questionServer({ library: [HOURS, YEARLY, STAMP] }).answers,
        ...library,
      },
    }),
    route,
    path: '*',
    children: (
      <ChooseClauses
        open
        held={given.held ?? []}
        act={given.act ?? null}
        onTake={onTake}
        onClose={onClose}
      />
    ),
  })
  return { onTake, onClose }
}

beforeEach(() => page.viewport(1280, 860))

describe('clauses that are handed on', () => {
  it('are chosen out of the charters of the round, and known by the round they come from', async () => {
    const { onTake, onClose } = await open(
      { act: '起草项目' },
      `/assessment/batches/${BATCH}/items`,
    )
    await expect.element(lines().first()).toMatchTextContent('每次记录不少于 2 小时。')
    const go = chooser.getByRole('button', { name: '起草项目' })
    await expect.element(go).toBeDisabled()
    await lines().first().getByRole('checkbox').click()
    await chooser.getByText(FILING.title).click()
    await expect.element(lines().first()).toMatchTextContent('归档材料须盖章。')
    await lines().first().getByRole('checkbox').click()
    await expect.element(chooser).toMatchTextContent('已选择 2 条')
    await go.click()
    const within = { type: 'assessment-batch', id: BATCH }
    expect(onTake).toHaveBeenCalledExactlyOnceWith([
      { id: HOURS.id, name: '第三条 时长', within },
      { id: STAMP.id, name: '第二条 盖章', within },
    ])
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('are found by what they say, and begin with those that go along already', async () => {
    const { onTake } = await open(
      { held: [{ id: YEARLY.id, name: '第四条 上限' }] },
      `/assessment/batches/${BATCH}/items`,
    )
    await expect.element(chooser).toMatchTextContent('已选择 1 条')
    await chooser.getByRole('searchbox').fill('盖章')
    await expect.element(lines().first()).toMatchTextContent('归档材料须盖章。')
    await lines().first().getByRole('checkbox').click()
    await chooser.getByRole('searchbox').fill('')
    await lines().nth(1).getByRole('checkbox').click()
    await chooser.getByRole('button', { name: '添加', exact: true }).click()
    expect(onTake.mock.calls[0]![0].map(({ name }: { name: string }) => name)).toEqual([
      '第二条 盖章',
    ])
  })

  it('are those of the library away from any round, and none for whoever does not keep it', async () => {
    const library = {
      listCharters: () =>
        Effect.succeed({
          items: [
            {
              id: HANDBOOK.id,
              title: HANDBOOK.title,
              code: null,
              unit: { id: 'u', name: '记录委员会' },
              withdrawn: false,
            },
            {
              id: FILING.id,
              title: FILING.title,
              code: null,
              unit: { id: 'u', name: '记录委员会' },
              withdrawn: true,
            },
          ],
          total: 2,
          page: 1,
          pageSize: 100,
        }),
      getCharter: () => Effect.succeed({ current: { id: 'edition' } }),
      getCharterContent: () =>
        Effect.succeed({
          clauses: [{ ...HOURS, kind: 'clause', depth: 0, topicDrafted: false }],
        }),
    }
    const { onTake } = await open({}, '/library/charters', library)
    // one that was withdrawn is nothing to draft from
    await expect.element(chooser).not.toMatchTextContent(FILING.title)
    await lines().first().getByRole('checkbox').click()
    await chooser.getByRole('button', { name: '添加', exact: true }).click()
    expect(onTake).toHaveBeenCalledWith([{ id: HOURS.id, name: '第三条 时长' }])
  })

  it('says that there are none where the library is not theirs', async () => {
    await open({}, '/library/charters', {
      listCharters: () => Effect.fail(apiError('ACCESS_DENIED', { reason: 'permission' })),
    })
    await expect.element(chooser.getByText('没有可以引用的章程').first()).toBeVisible()
  })
})
